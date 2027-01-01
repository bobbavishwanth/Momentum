"""Execution modules. Every write is scoped to the authenticated owner."""
import json
from datetime import date, datetime, time, timedelta, UTC
from zoneinfo import ZoneInfo
from uuid import uuid4
from fastapi import HTTPException
from app.db import Database
from app.modules.settings.router import get_timezone, valid_timezone
from app.modules.execution.schemas import FocusPreferences


def clock():
    return datetime.now(UTC).replace(microsecond=0)


def stamp(value):
    return value.isoformat(timespec="seconds")


def _dt(value):
    return datetime.fromisoformat(value)


def _today(db, user_id, timezone):
    return clock().astimezone(ZoneInfo(valid_timezone(get_timezone(db, user_id) or timezone))).date()


def elapsed(session, now):
    seconds = session["elapsed_seconds"]
    if session["status"] == "running":
        seconds += max(0, int((now - _dt(session["active_started_at"])).total_seconds()))
    return min(session["target_seconds"], seconds)


class Execution:
    def __init__(self, db: Database):
        self.db = db

    def lock(self, conn, user_id):
        # Serialize related mutations on both database engines. The unique
        # active-session index is a second line of defense.
        if self.db.postgres:
            self.db.execute(conn, "SELECT id FROM users WHERE id=? FOR UPDATE", (user_id,))
        else:
            conn.execute("BEGIN IMMEDIATE")

    def owned(self, conn, table, user_id, entity_id):
        row = self.db.execute(conn, f"SELECT * FROM {table} WHERE id=? AND user_id=?", (entity_id, user_id)).fetchone()
        if not row:
            raise HTTPException(404, "Item not found")
        return dict(row)

    def insert(self, conn, table, fields):
        self.db.execute(conn, f"INSERT INTO {table}("+",".join(fields)+") VALUES ("+",".join("?" for _ in fields)+")", tuple(fields.values()))

    def update(self, conn, table, user_id, entity_id, fields):
        self.db.execute(conn, f"UPDATE {table} SET "+",".join(f"{k}=?" for k in fields)+" WHERE id=? AND user_id=?", (*fields.values(), entity_id, user_id))

    def delete(self, table, user_id, entity_id):
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            self.owned(conn, table, user_id, entity_id)
            self.db.execute(conn, f"DELETE FROM {table} WHERE id=? AND user_id=?", (entity_id, user_id))

    def archive(self, table, user_id, entity_id, archived):
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            old = self.owned(conn, table, user_id, entity_id)
            self.update(conn, table, user_id, entity_id, {"archived_at": (old["archived_at"] or stamp(clock())) if archived else None, "updated_at": stamp(clock())})

    # Focus
    def preferences(self, conn, user_id):
        row = self.db.execute(conn, "SELECT focus_seconds,break_minutes FROM focus_preferences WHERE user_id=?", (user_id,)).fetchone()
        prefs = dict(row) if row else {"focus_seconds": 1500, "break_minutes": 5}
        prefs["focus_minutes"] = prefs["focus_seconds"] / 60
        return prefs

    def save_preferences(self, user_id, payload):
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            self.db.execute(conn, "INSERT INTO focus_preferences(user_id,focus_seconds,break_minutes) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET focus_seconds=excluded.focus_seconds,break_minutes=excluded.break_minutes", (user_id, payload.duration, payload.break_minutes))
            return self.preferences(conn, user_id)

    def _record_segment(self, conn, session, seconds):
        """Persist the just-finished running interval atomically with its session.
        Already accumulated seconds (including Phase 4 history) are never fabricated.
        """
        delta = seconds - session["elapsed_seconds"]
        if session["status"] != "running" or delta <= 0:
            return
        start = _dt(session["active_started_at"])
        end = start + timedelta(seconds=delta)
        self.insert(conn, "focus_segments", {
            "id": str(uuid4()), "session_id": session["id"],
            "start_at": stamp(start), "end_at": stamp(end), "elapsed_seconds": delta,
        })

    def _active(self, conn, user_id, now):
        row = self.db.execute(conn, "SELECT * FROM focus_sessions WHERE user_id=? AND status IN ('running','paused')", (user_id,)).fetchone()
        if not row:
            return None
        session = dict(row)
        if session["status"] == "running" and elapsed(session, now) >= session["target_seconds"]:
            # Record the real planned end, not the time the next request arrived.
            end = _dt(session["active_started_at"]) + timedelta(seconds=session["target_seconds"] - session["elapsed_seconds"])
            self._record_segment(conn, session, session["target_seconds"])
            self.update(conn, "focus_sessions", user_id, session["id"], {"status": "completed", "elapsed_seconds": session["target_seconds"], "active_started_at": None, "ended_at": stamp(end)})
            return None
        return session

    @staticmethod
    def public_session(session, now):
        result = dict(session)
        result.pop("user_id", None)
        result["elapsed_seconds"] = elapsed(session, now)
        return result

    def focus_state(self, user_id, timezone="UTC", *, summary=False):
        zone = ZoneInfo(valid_timezone(get_timezone(self.db, user_id) or timezone))
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            now = clock()
            active = self._active(conn, user_id, now)
            history = [] if summary else self.db.execute(conn, "SELECT * FROM focus_sessions WHERE user_id=? AND status IN ('completed','stopped') ORDER BY ended_at DESC,id DESC LIMIT 100", (user_id,)).fetchall()
            # Count all completed/stopped focus sessions ended on this local day,
            # not just the 100 rows returned in the recent history.
            today = now.astimezone(zone).date()
            start = datetime.combine(today, time.min, zone).astimezone(UTC)
            end = datetime.combine(today+timedelta(days=1), time.min, zone).astimezone(UTC)
            totals = self.db.execute(conn, "SELECT COALESCE(SUM(elapsed_seconds),0) AS seconds,COUNT(*) AS sessions FROM focus_sessions WHERE user_id=? AND kind='focus' AND status IN ('completed','stopped') AND ended_at>=? AND ended_at<?", (user_id, stamp(start), stamp(end))).fetchone()
            return {"server_now": stamp(now), "active": self.public_session(active, now) if active else None,
                    "today_focus_seconds": totals["seconds"], "today_focus_sessions": totals["sessions"],
                    "history": [self.public_session(dict(row), now) for row in history], "preferences": self.preferences(conn, user_id)}

    def start_focus(self, user_id, payload, timezone="UTC"):
        valid_timezone(get_timezone(self.db, user_id) or timezone)
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            now = clock()
            if self._active(conn, user_id, now):
                raise HTTPException(409, "Finish or stop your active session first")
            preferences = self.preferences(conn, user_id)
            default = preferences["focus_seconds"] if payload.kind == "focus" else preferences["break_minutes"] * 60
            target = payload.seconds or (payload.minutes * 60 if payload.minutes else default)
            task = project = None
            project_id = payload.project_id
            if payload.task_id:
                task = self.owned(conn, "tasks", user_id, payload.task_id)
                if task["archived_at"]:
                    raise HTTPException(409, "Choose an unarchived task")
                if project_id and project_id != task["project_id"]:
                    raise HTTPException(422, "Task and project do not match")
                project_id = task["project_id"]
            if project_id:
                project = self.owned(conn, "projects", user_id, project_id)
                if project["archived_at"]:
                    raise HTTPException(409, "Choose an active project")
            self.insert(conn, "focus_sessions", {"id": str(uuid4()), "user_id": user_id, "task_id": payload.task_id,
                "project_id": project_id, "task_title": task["title"] if task else None, "project_name": project["name"] if project else None,
                "kind": payload.kind, "status": "running", "target_seconds": target, "elapsed_seconds": 0,
                "started_at": stamp(now), "active_started_at": stamp(now)})
        return self.focus_state(user_id, timezone)

    def focus_action(self, user_id, session_id, action, timezone="UTC"):
        valid_timezone(get_timezone(self.db, user_id) or timezone)
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            now = clock()
            self.owned(conn, "focus_sessions", user_id, session_id)
            session = self._active(conn, user_id, now)
            if session and session["id"] == session_id:
                seconds = elapsed(session, now)
                if action == "pause" and session["status"] == "running":
                    fields = {"status": "paused", "elapsed_seconds": seconds, "active_started_at": None}
                elif action == "resume" and session["status"] == "paused":
                    fields = {"status": "running", "active_started_at": stamp(now)}
                elif action == "stop":
                    fields = {"status": "stopped", "elapsed_seconds": seconds, "active_started_at": None, "ended_at": stamp(now)}
                else:
                    fields = {}
                if fields:
                    if action in {"pause", "stop"}:
                        self._record_segment(conn, session, seconds)
                    self.update(conn, "focus_sessions", user_id, session_id, fields)
        return self.focus_state(user_id, timezone)

    # Goals
    def _goal(self, conn, row):
        item = dict(row)
        item["milestones"] = json.loads(item["milestones"])
        item["task_ids"] = [r["task_id"] for r in self.db.execute(conn, "SELECT task_id FROM goal_tasks WHERE goal_id=? AND user_id=? ORDER BY task_id", (item["id"], item["user_id"]))]
        item.pop("user_id", None)
        return item

    def goals(self, user_id):
        with self.db.connection() as conn:
            return [self._goal(conn, r) for r in self.db.execute(conn, "SELECT * FROM goals WHERE user_id=? ORDER BY created_at DESC,id", (user_id,)).fetchall()]

    def save_goal(self, user_id, payload, goal_id=None):
        fields = payload.model_dump(mode="json")
        task_ids = fields.pop("task_ids")
        fields["milestones"] = json.dumps(fields["milestones"])
        fields["updated_at"] = stamp(clock())
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            if goal_id:
                if self.owned(conn, "goals", user_id, goal_id)["archived_at"]:
                    raise HTTPException(409, "Restore the goal first")
            for task_id in task_ids:
                self.owned(conn, "tasks", user_id, task_id)
            if goal_id:
                self.update(conn, "goals", user_id, goal_id, fields)
                self.db.execute(conn, "DELETE FROM goal_tasks WHERE goal_id=? AND user_id=?", (goal_id, user_id))
            else:
                goal_id = str(uuid4())
                self.insert(conn, "goals", {**fields, "id": goal_id, "user_id": user_id, "created_at": fields["updated_at"]})
            for task_id in task_ids:
                self.insert(conn, "goal_tasks", {"goal_id": goal_id, "task_id": task_id, "user_id": user_id})
            return self._goal(conn, self.owned(conn, "goals", user_id, goal_id))

    def goal_progress(self, user_id, goal_id, value):
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            goal = self.owned(conn, "goals", user_id, goal_id)
            if goal["archived_at"]:
                raise HTTPException(409, "Restore the goal first")
            self.update(conn, "goals", user_id, goal_id, {"current_value": value, "updated_at": stamp(clock())})
            return self._goal(conn, self.owned(conn, "goals", user_id, goal_id))

    # Habits
    @staticmethod
    def scheduled(habit, day):
        return day >= date.fromisoformat(habit["start_date"]) and (habit["frequency"] == "daily" or day.weekday() in json.loads(habit["weekdays"]))

    def _habit(self, conn, row, today, checkins=None):
        habit = dict(row)
        if checkins is None:
            checkins = {r["local_date"] for r in self.db.execute(conn, "SELECT local_date FROM habit_checkins WHERE habit_id=? AND user_id=?", (habit["id"], habit["user_id"]))}
        scheduled = self.scheduled(habit, today)
        streak = 0
        day = today
        if today.isoformat() not in checkins:
            day -= timedelta(days=1)
        start = date.fromisoformat(habit["start_date"])
        while day >= start:
            if self.scheduled(habit, day):
                if day.isoformat() not in checkins:
                    break
                streak += 1
            if day == start:
                break
            day -= timedelta(days=1)
        history = []
        for i in reversed(range(14)):
            d = today-timedelta(days=i)
            history.append({"date": d.isoformat(), "scheduled": self.scheduled(habit, d), "completed": d.isoformat() in checkins})
        habit.update(weekdays=json.loads(habit["weekdays"]), scheduled_today=scheduled, checked_today=today.isoformat() in checkins,
                     streak=streak, total_checkins=len(checkins), history=history)
        habit.pop("user_id", None)
        return habit

    def habits(self, user_id, timezone, *, summary=False):
        today = _today(self.db, user_id, timezone)
        with self.db.connection() as conn:
            if summary:
                rows = self.db.execute(conn, """
                    SELECT h.id,h.title,h.frequency,h.start_date,h.weekdays,c.local_date
                    FROM habits h LEFT JOIN habit_checkins c
                      ON c.habit_id=h.id AND c.user_id=h.user_id AND c.local_date=?
                    WHERE h.user_id=? AND h.archived_at IS NULL
                    ORDER BY h.created_at DESC,h.id
                """, (today.isoformat(), user_id))
                return {"today": today.isoformat(), "habits": [
                    {"id": r["id"], "title": r["title"], "checked_today": r["local_date"] is not None}
                    for r in rows if r["local_date"] is not None or self.scheduled(r, today)
                ]}
            rows = self.db.execute(conn, "SELECT * FROM habits WHERE user_id=? ORDER BY created_at DESC,id", (user_id,)).fetchall()
            by_habit = {}
            if rows:
                for item in self.db.execute(conn, "SELECT habit_id,local_date FROM habit_checkins WHERE user_id=?", (user_id,)):
                    by_habit.setdefault(item["habit_id"], set()).add(item["local_date"])
            return {"today": today.isoformat(), "habits": [
                self._habit(conn, r, today, by_habit.get(r["id"], set())) for r in rows
            ]}

    def save_habit(self, user_id, payload, habit_id=None):
        fields = payload.model_dump(mode="json")
        fields["weekdays"] = json.dumps(fields["weekdays"])
        fields["updated_at"] = stamp(clock())
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            if habit_id:
                if self.owned(conn, "habits", user_id, habit_id)["archived_at"]:
                    raise HTTPException(409, "Restore the habit first")
                self.update(conn, "habits", user_id, habit_id, fields)
            else:
                habit_id = str(uuid4())
                self.insert(conn, "habits", {**fields, "id": habit_id, "user_id": user_id, "created_at": fields["updated_at"]})
        return {"id": habit_id}

    def checkin(self, user_id, habit_id, payload):
        today = _today(self.db, user_id, payload.timezone)
        if payload.date != today:
            raise HTTPException(409, "The local date changed. Refresh before checking in.")
        with self.db.connection() as conn:
            self.lock(conn, user_id)
            habit = self.owned(conn, "habits", user_id, habit_id)
            if habit["archived_at"]:
                raise HTTPException(409, "Restore the habit first")
            if payload.completed:
                if not self.scheduled(habit, today):
                    raise HTTPException(409, "Habit is not scheduled today")
                self.db.execute(conn, "INSERT INTO habit_checkins(habit_id,user_id,local_date,created_at) VALUES (?,?,?,?) ON CONFLICT(habit_id,local_date) DO NOTHING", (habit_id, user_id, today.isoformat(), stamp(clock())))
            else:
                self.db.execute(conn, "DELETE FROM habit_checkins WHERE habit_id=? AND user_id=? AND local_date=?", (habit_id, user_id, today.isoformat()))
            return self._habit(conn, habit, today)
