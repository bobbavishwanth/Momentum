from datetime import timedelta
from uuid import uuid4
from fastapi import HTTPException
from app.db import Database
from app.modules.auth.service import now_iso
from app.modules.calendar.schemas import BlockInput,normalize

COLS="id,title,notes,task_id,start_at,end_at,created_at,updated_at"

def timestamp(value): return value.isoformat(timespec="seconds")

class CalendarService:
    def __init__(self,db:Database): self.db=db
    def _get(self,conn,user_id,block_id):
        row=self.db.execute(conn,f"SELECT {COLS} FROM time_blocks WHERE user_id=? AND id=?",(user_id,block_id)).fetchone()
        if row is None: raise HTTPException(404,"Time block not found")
        return dict(row)
    def _check_task(self,conn,user_id,task_id):
        if task_id is None: return
        row=self.db.execute(conn,"SELECT archived_at,parent_task_id FROM tasks WHERE id=? AND user_id=?",(task_id,user_id)).fetchone()
        if not row: raise HTTPException(404,"Task not found")
        if row["parent_task_id"] or row["archived_at"]: raise HTTPException(409,"Link an active top-level task")
    def list(self,user_id,start,end):
        try: start,end=normalize(start),normalize(end)
        except ValueError as exc: raise HTTPException(422,str(exc))
        if not timedelta(0)<end-start<=timedelta(days=62):
            raise HTTPException(422,"Choose a positive calendar range of at most 62 days")
        with self.db.connection() as conn:
            return [dict(r) for r in self.db.execute(conn,f"SELECT {COLS} FROM time_blocks WHERE user_id=? AND end_at>? AND start_at<? ORDER BY start_at,id",(user_id,timestamp(start),timestamp(end)))]
    def create(self,user_id,payload:BlockInput):
        block_id,now=str(uuid4()),now_iso()
        with self.db.connection() as conn:
            self._check_task(conn,user_id,payload.task_id)
            self.db.execute(conn,"INSERT INTO time_blocks(id,user_id,title,notes,task_id,start_at,end_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
                            (block_id,user_id,payload.title,payload.notes,payload.task_id,timestamp(payload.start_at),timestamp(payload.end_at),now,now))
            return self._get(conn,user_id,block_id)
    def update(self,user_id,block_id,payload:BlockInput):
        with self.db.connection() as conn:
            old=self._get(conn,user_id,block_id)
            if old["task_id"]!=payload.task_id: self._check_task(conn,user_id,payload.task_id)
            self.db.execute(conn,"UPDATE time_blocks SET title=?,notes=?,task_id=?,start_at=?,end_at=?,updated_at=? WHERE id=? AND user_id=?",
                            (payload.title,payload.notes,payload.task_id,timestamp(payload.start_at),timestamp(payload.end_at),now_iso(),block_id,user_id))
            return self._get(conn,user_id,block_id)
    def delete(self,user_id,block_id):
        with self.db.connection() as conn:
            self._get(conn,user_id,block_id)
            self.db.execute(conn,"DELETE FROM time_blocks WHERE id=? AND user_id=?",(block_id,user_id))
