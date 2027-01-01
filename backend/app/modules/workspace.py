"""Authenticated first paint for the workspace and task views."""
from datetime import datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.modules.auth.dependencies import require_user
from app.modules.auth.router import require_same_origin
from app.modules.auth.schemas import UserResponse
from app.modules.calendar.schemas import BlockResponse
from app.modules.calendar.service import CalendarService
from app.modules.projects.schemas import ProjectResponse
from app.modules.projects.service import ProjectService
from app.modules.recurrence.service import RecurrenceService, local_today
from app.modules.settings.router import get_timezone, valid_timezone
from app.modules.tasks.schemas import TaskResponse
from app.modules.tasks.service import TaskService

router = APIRouter(prefix="/workspace", tags=["Workspace"])


class BootstrapInput(BaseModel):
    view: Literal["shell", "new-task", "tasks", "today"]
    include_archived: bool = True
    timezone: str = Field(default="UTC", min_length=1, max_length=100)


class BootstrapResponse(BaseModel):
    user: UserResponse
    timezone: str
    projects: list[ProjectResponse] = Field(default_factory=list)
    tasks: list[TaskResponse] = Field(default_factory=list)
    blocks: list[BlockResponse] = Field(default_factory=list)


@router.post("/bootstrap", response_model=BootstrapResponse, dependencies=[Depends(require_same_origin)])
def bootstrap(payload: BootstrapInput, request: Request, user: dict = Depends(require_user)):
    # POST because generating recurring tasks can write to the occurrence ledger.
    user_id = user["id"]
    with request.app.state.db.transaction() as db:
        zone = get_timezone(db, user_id) or valid_timezone(payload.timezone)
        result = {"user": user, "timezone": zone}
        if payload.view == "shell":
            return result

        result["projects"] = ProjectService(db).list(user_id, include_archived=True)
        if payload.view == "new-task":
            return result

        today = local_today(zone)
        RecurrenceService(db).generate_for_day(user_id, today)
        result["tasks"] = TaskService(db).list(user_id, include_archived=payload.include_archived)
        if payload.view == "today":
            # Local midnights can be 23 or 25 hours apart across a DST change.
            start = datetime.combine(today, time.min, tzinfo=ZoneInfo(zone))
            result["blocks"] = CalendarService(db).list(user_id, start, start + timedelta(days=1))
        return result
