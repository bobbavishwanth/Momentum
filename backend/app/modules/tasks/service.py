import json
from uuid import uuid4
from fastapi import HTTPException
from app.db import Database
from app.modules.auth.service import now_iso
from app.modules.tasks.schemas import TaskCreate, TaskUpdate

COLUMNS="id,project_id,parent_task_id,title,description,status,priority,planned_date,due_date,estimated_minutes,created_at,updated_at,completed_at,archived_at,recurrence_id,occurrence_date,resources"

def task_record(row):
    result = dict(row)
    result["resources"] = json.loads(result["resources"])
    return result


class TaskService:
    def __init__(self, db: Database):
        self.db=db

    def _get(self,conn,user_id,task_id):
        row=self.db.execute(conn,f"SELECT {COLUMNS} FROM tasks WHERE id=? AND user_id=?",(task_id,user_id)).fetchone()
        if not row:
            raise HTTPException(404,"Task not found")
        return task_record(row)

    def _check_project(self,conn,user_id,project_id):
        if project_id is not None:
            row=self.db.execute(conn,"SELECT archived_at FROM projects WHERE id=? AND user_id=?",(project_id,user_id)).fetchone()
            if not row:
                raise HTTPException(404,"Project not found")
            if row["archived_at"]:
                raise HTTPException(409,"Restore this project before assigning new tasks")

    def list(self,user_id,include_archived=False,project_id=None,status=None):
        clauses=["user_id=?"]
        params=[user_id]
        if not include_archived: clauses.append("archived_at IS NULL")
        if project_id is not None:
            clauses.append("project_id=?");params.append(project_id)
        if status is not None:
            clauses.append("status=?");params.append(status)
        with self.db.connection() as conn:
            return [task_record(r) for r in self.db.execute(conn,f"SELECT {COLUMNS} FROM tasks WHERE "+" AND ".join(clauses)+" ORDER BY created_at DESC,id",tuple(params)).fetchall()]

    def get(self,user_id,task_id):
        with self.db.connection() as conn:
            return self._get(conn,user_id,task_id)

    def create(self,user_id,payload:TaskCreate):
        if payload.parent_task_id is not None and payload.subtasks:
            raise HTTPException(422,"Subtasks can only be nested one level")
        with self.db.connection() as conn:
            parent = self._insert(conn, user_id, payload)
            # The list endpoint returns newest first. Keep the entered order.
            for title in reversed(payload.subtasks):
                self._insert(conn, user_id, TaskCreate(title=title, parent_task_id=parent["id"]))
            return parent

    def _insert(self, conn, user_id, payload: TaskCreate):
        fields=payload.model_dump(mode="json", exclude={"subtasks"})
        fields["resources"] = json.dumps(fields["resources"])
        task_id,now=str(uuid4()),now_iso()
        if fields["parent_task_id"] is not None:
            parent=self._get(conn,user_id,fields["parent_task_id"])
            if parent["parent_task_id"] is not None:
                raise HTTPException(422,"Subtasks can only be nested one level")
            if parent["archived_at"]:
                raise HTTPException(409,"Restore the parent task first")
            if fields["project_id"] is not None and fields["project_id"]!=parent["project_id"]:
                raise HTTPException(422,"Subtasks inherit their parent's project")
            if fields["planned_date"] or fields["due_date"]:
                raise HTTPException(422,"Schedule the parent task; subtasks share its plan")
            fields["project_id"]=parent["project_id"]
        self._check_project(conn,user_id,fields["project_id"])
        fields.update(id=task_id,user_id=user_id,created_at=now,updated_at=now,completed_at=now if fields["status"]=="completed" else None)
        self.db.execute(conn,"INSERT INTO tasks("+",".join(fields)+") VALUES ("+",".join("?" for _ in fields)+")",tuple(fields.values()))
        return self._get(conn,user_id,task_id)

    def update(self,user_id,task_id,payload:TaskUpdate):
        fields=payload.model_dump(mode="json",exclude_unset=True)
        if "resources" in fields:
            fields["resources"] = json.dumps(fields["resources"])
        with self.db.connection() as conn:
            old=self._get(conn,user_id,task_id)
            if old["archived_at"] and fields.get("archived") is not False and set(fields)!={"archived"}:
                raise HTTPException(409,"Restore this task before editing it")
            if old["parent_task_id"] is not None:
                if "project_id" in fields and fields["project_id"]!=old["project_id"]:
                    raise HTTPException(422,"Subtasks inherit their parent's project")
                if fields.get("planned_date") is not None or fields.get("due_date") is not None:
                    raise HTTPException(422,"Schedule the parent task instead")
                if fields.get("archived") is False and self._get(conn,user_id,old["parent_task_id"])["archived_at"]:
                    raise HTTPException(409,"Restore the parent task first")
            now=now_iso()
            if "project_id" in fields and fields["project_id"]!=old["project_id"]:
                self._check_project(conn,user_id,fields["project_id"])
                self.db.execute(conn,"UPDATE tasks SET project_id=?,updated_at=? WHERE user_id=? AND parent_task_id=?",(fields["project_id"],now,user_id,task_id))
            if "status" in fields and fields["status"]!=old["status"]:
                fields["completed_at"]=now if fields["status"]=="completed" else None
            if "archived" in fields:
                if fields.pop("archived"):
                    if old["archived_at"] is None:
                        fields["archived_at"]=now
                        self.db.execute(conn,"UPDATE tasks SET archived_at=?,updated_at=? WHERE user_id=? AND parent_task_id=? AND archived_at IS NULL",(now,now,user_id,task_id))
                else:
                    fields["archived_at"]=None
                    if old["archived_at"]:
                        self.db.execute(conn,"UPDATE tasks SET archived_at=NULL,updated_at=? WHERE user_id=? AND parent_task_id=? AND archived_at=?",(now,user_id,task_id,old["archived_at"]))
            if fields:
                fields["updated_at"]=now
                self.db.execute(conn,"UPDATE tasks SET "+",".join(f"{k}=?" for k in fields)+" WHERE id=? AND user_id=?",(*fields.values(),task_id,user_id))
            return self._get(conn,user_id,task_id)

    def delete(self,user_id,task_id):
        with self.db.connection() as conn:
            self._get(conn,user_id,task_id)
            self.db.execute(conn,"DELETE FROM tasks WHERE user_id=? AND id=?",(user_id,task_id))
