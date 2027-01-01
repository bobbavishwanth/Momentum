import json
from datetime import date, datetime, timedelta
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
        through=today+timedelta(days=6)
        count=0
        with self.db.connection() as conn:
            rows=self.db.execute(conn,f"SELECT {COLS} FROM recurrence_rules WHERE user_id=? AND active=1",(user_id,)).fetchall()
            for row in rows:
                rule=decode(row)
                if rule["project_id"]:
                    project=self.db.execute(conn,"SELECT archived_at FROM projects WHERE id=? AND user_id=?",(rule["project_id"],user_id)).fetchone()
                    if not project or project["archived_at"]: continue
                for i in range(7):
                    date_value=today+timedelta(days=i)
                    if not matches_day(rule,date_value): continue
                    day=date_value.isoformat()
                    # Ledger persists even if a generated task is deleted. The unique
                    # key and transaction make repeated/concurrent generation idempotent.
                    inserted=self.db.execute(conn,"INSERT INTO recurrence_occurrences(rule_id,occurrence_date) VALUES (?,?) ON CONFLICT(rule_id,occurrence_date) DO NOTHING",(rule["id"],day))
                    if inserted.rowcount!=1: continue
                    now=now_iso()
                    self.db.execute(conn,"""INSERT INTO tasks(id,user_id,project_id,title,description,status,priority,planned_date,due_date,estimated_minutes,created_at,updated_at,recurrence_id,occurrence_date)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",(str(uuid4()),user_id,rule["project_id"],rule["title"],rule["description"],"todo",rule["priority"],day,day if rule["due_on_occurrence"] else None,rule["estimated_minutes"],now,now,rule["id"],day))
                    count+=1
        return {"generated":count,"from_date":today.isoformat(),"through_date":through.isoformat()}
