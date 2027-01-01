import json
from datetime import date, datetime, timedelta
from itertools import chain, islice
from zoneinfo import ZoneInfo
from uuid import uuid4
from fastapi import HTTPException
from app.db import Database
from app.modules.auth.service import now_iso
from app.modules.recurrence.schemas import RuleInput
from app.modules.settings.router import get_timezone,valid_timezone

COLS="id,title,description,priority,project_id,estimated_minutes,frequency,weekdays,start_date,end_date,due_on_occurrence,active,created_at,updated_at"

def decode(row):
    result=dict(row)
    result["weekdays"]=json.loads(result["weekdays"])
    result["due_on_occurrence"]=bool(result["due_on_occurrence"])
    result["active"]=bool(result["active"])
    return result

def encode(payload):
    fields=payload.model_dump(mode="json")
    fields["weekdays"]=json.dumps(fields["weekdays"])
    fields["due_on_occurrence"]=int(fields["due_on_occurrence"])
    fields["active"]=int(fields["active"])
    return fields

def local_today(timezone):
    return datetime.now(ZoneInfo(timezone)).date()

def matches_day(rule,day):
    start=date.fromisoformat(rule["start_date"])
    if day<start or (rule["end_date"] and day>date.fromisoformat(rule["end_date"])):
        return False
    if rule["frequency"]=="daily": return True
    if rule["frequency"]=="weekly": return day.weekday()==start.weekday()
    return day.weekday() in rule["weekdays"]

class RecurrenceService:
    def __init__(self,db:Database): self.db=db
    def _get(self,conn,user_id,rule_id):
        row=self.db.execute(conn,f"SELECT {COLS} FROM recurrence_rules WHERE id=? AND user_id=?",(rule_id,user_id)).fetchone()
        if row is None: raise HTTPException(404,"Recurring rule not found")
        return decode(row)
    def _check_project(self,conn,user_id,project_id):
        if project_id is None: return
        row=self.db.execute(conn,"SELECT archived_at FROM projects WHERE id=? AND user_id=?",(project_id,user_id)).fetchone()
        if not row: raise HTTPException(404,"Project not found")
        if row["archived_at"]: raise HTTPException(409,"Restore the project before assigning a recurring rule")
    def list(self,user_id):
        with self.db.connection() as conn:
            return [decode(r) for r in self.db.execute(conn,f"SELECT {COLS} FROM recurrence_rules WHERE user_id=? ORDER BY created_at DESC",(user_id,))]
    def create(self,user_id,payload:RuleInput):
        fields=encode(payload);rule_id,now=str(uuid4()),now_iso()
        with self.db.connection() as conn:
            self._check_project(conn,user_id,fields["project_id"])
            fields.update(id=rule_id,user_id=user_id,created_at=now,updated_at=now)
            self.db.execute(conn,"INSERT INTO recurrence_rules("+",".join(fields)+") VALUES ("+",".join("?" for _ in fields)+")",tuple(fields.values()))
            return self._get(conn,user_id,rule_id)
    def update(self,user_id,rule_id,payload:RuleInput):
        with self.db.connection() as conn:
            old=self._get(conn,user_id,rule_id)
            fields=encode(payload)
            if fields["project_id"]!=old["project_id"]: self._check_project(conn,user_id,fields["project_id"])
            fields["updated_at"]=now_iso()
            self.db.execute(conn,"UPDATE recurrence_rules SET "+",".join(f"{k}=?" for k in fields)+" WHERE id=? AND user_id=?",(*fields.values(),rule_id,user_id))
            return self._get(conn,user_id,rule_id)
    def set_active(self,user_id,rule_id,active):
        with self.db.connection() as conn:
            self._get(conn,user_id,rule_id)
            self.db.execute(conn,"UPDATE recurrence_rules SET active=?,updated_at=? WHERE id=? AND user_id=?",(int(active),now_iso(),rule_id,user_id))
            return self._get(conn,user_id,rule_id)
    def delete(self,user_id,rule_id):
        with self.db.connection() as conn:
            self._get(conn,user_id,rule_id)
            self.db.execute(conn,"DELETE FROM recurrence_rules WHERE id=? AND user_id=?",(rule_id,user_id))
    def generate(self,user_id,timezone):
        # The saved preference is authoritative; browser zone is the fallback.
        zone=valid_timezone(get_timezone(self.db,user_id) or timezone)
        return self.generate_for_day(user_id, local_today(zone))

    def generate_for_day(self, user_id, today: date):
        days = [today + timedelta(days=i) for i in range(7)]
        start, end = today.isoformat(), days[-1].isoformat()
        count = 0
        with self.db.connection() as conn:
            # Read only this week's ledger entries, including those for deleted tasks.
            # The stable rule order also keeps concurrent writers claiming keys in order.
            aggregate = "string_agg" if self.db.postgres else "group_concat"
            rules = self.db.execute(conn, f"""
                SELECT r.id, r.frequency, r.weekdays, r.start_date, r.end_date,
                       (SELECT {aggregate}(o.occurrence_date, ',')
                          FROM recurrence_occurrences o
                         WHERE o.rule_id = r.id AND o.occurrence_date BETWEEN ? AND ?
                       ) AS existing_dates
                  FROM recurrence_rules r
                 WHERE r.user_id = ? AND r.active = 1
                   AND r.start_date <= ? AND (r.end_date IS NULL OR r.end_date >= ?)
                   AND (r.project_id IS NULL OR EXISTS (
                       SELECT 1 FROM projects p
                        WHERE p.id = r.project_id AND p.user_id = r.user_id AND p.archived_at IS NULL
                   ))
                 ORDER BY r.id
                """, (start, end, user_id, end, start)).fetchall()
            # Four parameters per task, below SQLite's historical limit of 999.
            missing = self._missing_dates(rules, days)
            while batch := tuple(islice(missing, 240)):
                count += self._generate_batch(conn, user_id, batch)
        return {"generated": count, "from_date": start, "through_date": end}

    @staticmethod
    def _missing_dates(rules, days):
        window = [(day, day.isoformat()) for day in days]
        for row in rules:
            existing = set(row["existing_dates"].split(",")) if row["existing_dates"] else set()
            if len(existing) == len(window):
                continue
            rule = dict(row)
            rule["weekdays"] = json.loads(rule["weekdays"])
            for day, key in window:
                if key not in existing and matches_day(rule, day):
                    yield rule["id"], key

    def _generate_batch(self, conn, user_id, batch):
        # Another generator may have won since the read. Only materialize keys
        # returned by this insert, in the same transaction as the ledger write.
        placeholders = ",".join(["(?,?)"] * len(batch))
        claimed = self.db.execute(conn, f"""
            INSERT INTO recurrence_occurrences(rule_id, occurrence_date) VALUES {placeholders}
            ON CONFLICT(rule_id, occurrence_date) DO NOTHING
            RETURNING rule_id, occurrence_date
            """, tuple(chain.from_iterable(batch))).fetchall()
        if not claimed:
            return 0

        # Copy template fields inside the database instead of transferring large
        # descriptions once for every generated occurrence.
        tasks = [(str(uuid4()), row["rule_id"], row["occurrence_date"], now_iso()) for row in claimed]
        placeholders = ",".join(["(?,?,?,?)"] * len(tasks))
        self.db.execute(conn, f"""
            WITH generated(id, rule_id, day, stamp) AS (VALUES {placeholders})
            INSERT INTO tasks(id, user_id, project_id, title, description, priority,
                              planned_date, due_date, estimated_minutes, created_at, updated_at,
                              recurrence_id, occurrence_date)
            SELECT g.id, r.user_id, r.project_id, r.title, r.description, r.priority,
                   g.day, CASE WHEN r.due_on_occurrence = 1 THEN g.day END,
                   r.estimated_minutes, g.stamp, g.stamp, r.id, g.day
              FROM generated g JOIN recurrence_rules r ON r.id = g.rule_id
             WHERE r.user_id = ?
            """, (*chain.from_iterable(tasks), user_id))
        return len(claimed)
