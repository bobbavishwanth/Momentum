from datetime import date
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, StringConstraints
from typing import Annotated

Status = Literal["todo","in_progress","completed"]
Priority = Literal["none","low","medium","high"]

class TaskResource(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    kind: Literal["link","note"]
    label: str = Field(default="", max_length=100)
    value: str = Field(min_length=1, max_length=4096)

    @field_validator("value")
    @classmethod
    def check_link(cls, value, info):
        if info.data.get("kind") == "link":
            from urllib.parse import urlsplit
            url = urlsplit(value)
            if (url.scheme not in ("http","https") or not url.hostname or url.username is not None
                    or any(c.isspace() for c in value) or chr(92) in value or url.port == 0):
                raise ValueError("Enter a valid HTTP or HTTPS link")
        return value


class TaskFields(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1,max_length=200)
    resources: list[TaskResource] = Field(default_factory=list, max_length=50)
    description: str = Field(default="",max_length=5000)
    status: Status = "todo"
    priority: Priority = "none"
    project_id: str | None = Field(default=None,max_length=100)
    parent_task_id: str | None = Field(default=None,max_length=100)
    planned_date: date | None = None
    due_date: date | None = None
    estimated_minutes: int | None = Field(default=None,ge=1,le=1440)

    @field_validator("title")
    @classmethod
    def clean_title(cls,value: str) -> str:
        value=value.strip()
        if not value:
            raise ValueError("Task title cannot be blank")
        return value

SubtaskTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]

class TaskCreate(TaskFields):
    subtasks: list[SubtaskTitle] = Field(default_factory=list)

class TaskUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="",min_length=1,max_length=200)
    resources: list[TaskResource] = Field(default_factory=list, max_length=50)
    description: str = Field(default="",max_length=5000)
    status: Status = "todo"
    priority: Priority = "none"
    project_id: str | None = Field(default=None,max_length=100)
    planned_date: date | None = None
    due_date: date | None = None
    estimated_minutes: int | None = Field(default=None,ge=1,le=1440)
    archived: bool = False

    @field_validator("title")
    @classmethod
    def clean_title(cls,value: str) -> str:
        return TaskCreate.clean_title(value)

class TaskResponse(TaskFields):
    id: str
    created_at: str
    updated_at: str
    completed_at: str | None
    archived_at: str | None
    recurrence_id: str | None = None
    occurrence_date: date | None = None
