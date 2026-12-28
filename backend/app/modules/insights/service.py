"""Timezone-aware reports from persisted records, with explicit metric semantics."""
from collections import defaultdict
from datetime import date, datetime, time, timedelta, UTC
import json
from zoneinfo import ZoneInfo
from fastapi import HTTPException
from app.db import Database
from app.modules.execution import service as execution
from app.modules.settings.router import get_timezone, valid_timezone


def local_midnight(day: date, zone: ZoneInfo) -> datetime:
    """First UTC instant of the local date, including skipped midnight/dates."""
    wall = datetime.combine(day, time.min)
    candidates = [wall.replace(tzinfo=zone, fold=fold).astimezone(UTC) for fold in (0, 1)]
    valid = [d for d in candidates if d.astimezone(zone).replace(tzinfo=None) == wall]
    if valid:
        return min(valid)
    # A midnight transition can skip part or all of a local date. Search
    # between the two offsets rather than inventing a nonexistent wall time.
    low = int((wall.replace(tzinfo=UTC) - timedelta(days=2)).timestamp())
    high = int((wall.replace(tzinfo=UTC) + timedelta(days=2)).timestamp())
    while high - low > 1:
        mid = (low + high) // 2
        if datetime.fromtimestamp(mid, UTC).astimezone(zone).date() < day:
            low = mid
        else:
            high = mid
    return datetime.fromtimestamp(high, UTC)


def period_bounds(anchor: date, period: str) -> tuple[date, date]:
    if not date(1900, 1, 1) <= anchor <= date(2100, 12, 31):
        raise HTTPException(422, "Choose a date between 1900 and 2100")
    if period == "week":
        start = anchor - timedelta(days=anchor.weekday())
        return start, start + timedelta(days=7)
    start = anchor.replace(day=1)
    return start, (start.replace(day=28) + timedelta(days=4)).replace(day=1)


def local_day(value: str, zone: ZoneInfo) -> str:
    return datetime.fromisoformat(value).astimezone(zone).date().isoformat()


def split_interval(start: datetime, end: datetime, boundaries: list[tuple[str, datetime, datetime]]):
    """Yield clipped whole seconds in each local calendar date."""
    for key, low, high in boundaries:
        seconds = int((min(end, high) - max(start, low)).total_seconds())
        if seconds > 0:
            yield key, seconds


METRICS = ("planned_seconds", "focus_seconds", "legacy_focus_seconds", "sessions_ended",
           "tasks_created", "tasks_completed", "tasks_planned", "habits_scheduled", "habits_checked")


class InsightsService:
    def __init__(self, db: Database):
        self.db = db

    def report(self, user_id: str, period: str, anchor: date | None, timezone: str):
        zone_name = valid_timezone(get_timezone(self.db, user_id) or timezone)
        zone = ZoneInfo(zone_name)
        now = execution.clock()
        today = now.astimezone(zone).date()
        begin, finish = period_bounds(anchor or today, period)
        dates = [begin + timedelta(days=i) for i in range((finish - begin).days)]
        midnights = [local_midnight(d, zone) for d in [*dates, finish]]
        boundaries = [(d.isoformat(), midnights[i], midnights[i+1]) for i,d in enumerate(dates)]
        start_stamp, end_stamp = map(execution.stamp, (midnights[0], midnights[-1]))
        first, after = begin.isoformat(), finish.isoformat()
        daily = {d.isoformat(): {"date": d.isoformat(), **dict.fromkeys(METRICS, 0)} for d in dates}
        project_totals = {}
        habit_totals = []
        goal_snapshot = []
        service = execution.Execution(self.db)
        with self.db.connection() as conn:
            # Same lock used by Focus; an expired timer is finalized before
            # reporting and concurrent pause/resume cannot partially record it.
            service.lock(conn, user_id)
            service._active(conn, user_id, now)
            projects = {r["id"]: dict(r) for r in self.db.execute(conn,
                "SELECT id,name,color FROM projects WHERE user_id=?", (user_id,))}
            blocks = self.db.execute(conn,
                "SELECT start_at,end_at FROM time_blocks WHERE user_id=? AND end_at>? AND start_at<?",
                (user_id,start_stamp,end_stamp)).fetchall()
            for block in blocks:
                for key,seconds in split_interval(datetime.fromisoformat(block["start_at"]),datetime.fromisoformat(block["end_at"]),boundaries):
                    daily[key]["planned_seconds"] += seconds

            # Include archived root tasks, but not deleted records or subtasks.
            # Planned count reflects the current planned date, not past edits.
            tasks = self.db.execute(conn, """SELECT created_at,completed_at,status,planned_date FROM tasks
                WHERE user_id=? AND parent_task_id IS NULL AND (
                (created_at>=? AND created_at<?) OR
                (completed_at>=? AND completed_at<?) OR
                (planned_date>=? AND planned_date<?))""",
                (user_id,start_stamp,end_stamp,start_stamp,end_stamp,first,after)).fetchall()
            for task in tasks:
                created = local_day(task["created_at"],zone)
                if created in daily:
                    daily[created]["tasks_created"] += 1
                if task["status"] == "completed" and task["completed_at"]:
                    completed = local_day(task["completed_at"],zone)
                    if completed in daily:
                        daily[completed]["tasks_completed"] += 1
                if task["planned_date"] in daily:
                    daily[task["planned_date"]]["tasks_planned"] += 1

            # Only finalized focus sessions count; breaks and unfinished sessions
            # are excluded. Fetch all recorded intervals for candidate sessions,
            # even outside the report, to reconcile any legacy untracked seconds.
            sessions = self.db.execute(conn, """SELECT id,project_id,project_name,started_at,ended_at,elapsed_seconds FROM focus_sessions
                WHERE user_id=? AND kind='focus' AND status IN ('completed','stopped')
                AND started_at<? AND ended_at>=?""", (user_id,end_stamp,start_stamp)).fetchall()
            segments = defaultdict(list)
            for row in self.db.execute(conn, """SELECT s.session_id,s.start_at,s.end_at,s.elapsed_seconds FROM focus_segments s
                JOIN focus_sessions f ON f.id=s.session_id
                WHERE f.user_id=? AND f.kind='focus' AND f.status IN ('completed','stopped')
                AND f.started_at<? AND f.ended_at>=? ORDER BY s.start_at,s.id""", (user_id,end_stamp,start_stamp)):
                segments[row["session_id"]].append(row)
            for session in sessions:
                ended = local_day(session["ended_at"],zone)
                if ended in daily:
                    daily[ended]["sessions_ended"] += 1
                total, attributed = session["elapsed_seconds"], 0
                entries = segments[session["id"]]
                recorded = sum(r["elapsed_seconds"] for r in entries)
                # Continuous legacy session: interval is knowable from matching
                # wall-clock and accumulated seconds. Paused legacy time isn't.
                if not entries and total > 0:
                    start, end = map(datetime.fromisoformat, (session["started_at"],session["ended_at"]))
                    if (end-start).total_seconds() == total:
                        entries = [{"start_at":session["started_at"],"end_at":session["ended_at"],"elapsed_seconds":total}]
                        recorded = total
                for entry in entries:
                    for key,seconds in split_interval(datetime.fromisoformat(entry["start_at"]),datetime.fromisoformat(entry["end_at"]),boundaries):
                        daily[key]["focus_seconds"] += seconds
                        attributed += seconds
                unknown = max(0,total-recorded)
                # No guessing of missing pause intervals: assign only their
                # known total to the end date, explicitly label the attribution.
                if unknown and ended in daily:
                    daily[ended]["focus_seconds"] += unknown
                    daily[ended]["legacy_focus_seconds"] += unknown
                    attributed += unknown
                if attributed:
                    project = projects.get(session["project_id"])
                    if project:
                        key, label, color = "project:"+project["id"],project["name"],project["color"]
                    elif session["project_name"]:
                        key, label, color = "deleted:"+session["project_name"],session["project_name"]+" (deleted)","#94a3b8"
                    else:
                        key, label, color = "unassigned","Unassigned","#94a3b8"
                    item = project_totals.setdefault(key, {"key":key,"name":label,"color":color,"focus_seconds":0})
                    item["focus_seconds"] += attributed

            # Current active habits only. The denominator begins no earlier
            # than creation/start and stops at today: future days are not missed.
            checkins = defaultdict(set)
            for row in self.db.execute(conn, """SELECT habit_id,local_date FROM habit_checkins
                WHERE user_id=? AND local_date>=? AND local_date<?""", (user_id,first,after)):
                checkins[row["habit_id"]].add(row["local_date"])
            habits = self.db.execute(conn, "SELECT * FROM habits WHERE user_id=? AND archived_at IS NULL ORDER BY title,id", (user_id,)).fetchall()
            for habit in habits:
                start = max(date.fromisoformat(habit["start_date"]),date.fromisoformat(local_day(habit["created_at"],zone)))
                weekdays = set(json.loads(habit["weekdays"]))
                expected = checked = 0
                for d in dates:
                    if d < start or d > today or (habit["frequency"] != "daily" and d.weekday() not in weekdays):
                        continue
                    key = d.isoformat()
                    expected += 1
                    daily[key]["habits_scheduled"] += 1
                    if key in checkins[habit["id"]]:
                        checked += 1
                        daily[key]["habits_checked"] += 1
                habit_totals.append({"id":habit["id"],"title":habit["title"],"scheduled":expected,"checked":checked})

            for row in self.db.execute(conn, """SELECT id,title,unit,baseline,current_value,target,target_date,milestones FROM goals
                WHERE user_id=? AND archived_at IS NULL ORDER BY updated_at DESC,id""", (user_id,)):
                milestones = json.loads(row["milestones"])
                item = dict(row)
                item.pop("milestones")
                item.update(milestones_total=len(milestones),milestones_completed=sum(bool(x["completed"]) for x in milestones))
                goal_snapshot.append(item)

        summary = {key:sum(day[key] for day in daily.values()) for key in METRICS}
        return {"period":period,"start_date":first,"end_date":(finish-timedelta(days=1)).isoformat(),
                "today":today.isoformat(),"timezone":zone_name,"generated_at":execution.stamp(now),
                "days":list(daily.values()),"summary":summary,
                "projects":sorted(project_totals.values(),key=lambda p:(-p["focus_seconds"],p["name"],p["key"])),
                "habits":habit_totals,"goals":goal_snapshot}
