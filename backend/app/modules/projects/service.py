from uuid import uuid4
from fastapi import HTTPException
from app.db import Database
from app.modules.auth.service import now_iso
from app.modules.projects.schemas import ProjectCreate, ProjectUpdate

class ProjectService:
    def __init__(self, db: Database):
        self.db = db

    def _get(self, conn, user_id: str, project_id: str):
        row = self.db.execute(conn, "SELECT id,name,description,color,created_at,updated_at,archived_at FROM projects WHERE id=? AND user_id=?", (project_id,user_id)).fetchone()
        if not row:
            raise HTTPException(404, "Project not found")
        return dict(row)

    def list(self, user_id: str, include_archived: bool):
        query = "SELECT id,name,description,color,created_at,updated_at,archived_at FROM projects WHERE user_id=?"
        if not include_archived:
            query += " AND archived_at IS NULL"
        with self.db.connection() as conn:
            return [dict(r) for r in self.db.execute(conn, query + " ORDER BY created_at DESC", (user_id,)).fetchall()]

    def get(self, user_id: str, project_id: str):
        with self.db.connection() as conn:
            return self._get(conn,user_id,project_id)

    def create(self, user_id: str, payload: ProjectCreate):
        project_id, now = str(uuid4()), now_iso()
        with self.db.connection() as conn:
            self.db.execute(conn,"INSERT INTO projects(id,user_id,name,description,color,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
                            (project_id,user_id,payload.name,payload.description,payload.color,now,now))
            return self._get(conn,user_id,project_id)

    def update(self, user_id: str, project_id: str, payload: ProjectUpdate):
        fields = payload.model_dump(exclude_unset=True)
        with self.db.connection() as conn:
            old = self._get(conn,user_id,project_id)
            if "archived" in fields:
                fields["archived_at"] = (old["archived_at"] or now_iso()) if fields.pop("archived") else None
            if fields:
                fields["updated_at"] = now_iso()
                # Column names come only from the validated request schema.
                self.db.execute(conn,"UPDATE projects SET "+",".join(f"{k}=?" for k in fields)+" WHERE id=? AND user_id=?",(*fields.values(),project_id,user_id))
            return self._get(conn,user_id,project_id)

    def delete(self, user_id: str, project_id: str):
        with self.db.connection() as conn:
            self._get(conn,user_id,project_id)
            # Preserve every task, including archived tasks and subtasks.
            self.db.execute(conn,"UPDATE tasks SET project_id=NULL,updated_at=? WHERE project_id=? AND user_id=?",(now_iso(),project_id,user_id))
            self.db.execute(conn,"UPDATE recurrence_rules SET project_id=NULL,updated_at=? WHERE project_id=? AND user_id=?",(now_iso(),project_id,user_id))
            self.db.execute(conn,"DELETE FROM projects WHERE id=? AND user_id=?",(project_id,user_id))
