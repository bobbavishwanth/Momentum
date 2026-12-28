from datetime import date
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


MAX_SECONDS = 10_000 * 3600 - 1


class FocusPreferences(Input):
    focus_minutes: int | None = Field(default=None, ge=1, le=MAX_SECONDS // 60)
    focus_seconds: int | None = Field(default=None, strict=True, ge=1, le=MAX_SECONDS)

    @model_validator(mode="after")
    def validate_duration(self):
        if self.focus_seconds is not None and self.focus_minutes is not None:
            raise ValueError("Specify focus_seconds or focus_minutes, not both")
        return self

    @property
    def duration(self):
        return self.focus_seconds or (self.focus_minutes or 25) * 60

    break_minutes: int = Field(default=5, ge=1, le=60)


class FocusStart(Input):
    kind: Literal["focus", "break"] = "focus"
    minutes: int | None = Field(default=None, ge=1, le=MAX_SECONDS // 60)
    seconds: int | None = Field(default=None, strict=True, ge=1, le=MAX_SECONDS)
    task_id: str | None = Field(default=None, min_length=1, max_length=100)
    project_id: str | None = Field(default=None, min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_break(self):
        if self.minutes is not None and self.seconds is not None:
            raise ValueError("Specify seconds or minutes, not both")
        if self.kind == "break" and (self.task_id or self.project_id or (self.minutes or 0) > 60 or (self.seconds or 0) > 3600):
            raise ValueError("A break cannot link work or exceed 60 minutes")
        return self


class ArchiveInput(Input):
    archived: bool


class Milestone(Input):
    title: str = Field(min_length=1, max_length=200)
    completed: bool = False

    @field_validator("title")
    @classmethod
    def clean(cls, value):
        if not value.strip():
            raise ValueError("Title cannot be blank")
        return value.strip()


class GoalInput(Input):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    unit: str = Field(default="", max_length=40)
    baseline: float = Field(default=0, ge=-1e12, le=1e12)
    current_value: float = Field(default=0, ge=-1e12, le=1e12)
    target: float = Field(gt=-1e12, le=1e12)
    target_date: date | None = None
    milestones: list[Milestone] = Field(default_factory=list, max_length=30)
    task_ids: list[str] = Field(default_factory=list, max_length=100)

    @field_validator("title")
    @classmethod
    def clean(cls, value):
        return Milestone.clean(value)

    @model_validator(mode="after")
    def validate_goal(self):
        if self.target <= self.baseline:
            raise ValueError("Target must exceed the baseline")
        if len(set(self.task_ids)) != len(self.task_ids):
            raise ValueError("Linked tasks must be distinct")
        return self


class ProgressInput(Input):
    current_value: float = Field(ge=-1e12, le=1e12)


class HabitInput(Input):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=5000)
    frequency: Literal["daily", "weekdays"] = "daily"
    weekdays: list[int] = Field(default_factory=list, max_length=7)
    start_date: date

    @field_validator("title")
    @classmethod
    def clean(cls, value):
        return Milestone.clean(value)

    @field_validator("weekdays")
    @classmethod
    def validate_days(cls, value):
        if any(d < 0 or d > 6 for d in value) or len(set(value)) != len(value):
            raise ValueError("Choose distinct weekdays (Monday=0, Sunday=6)")
        return sorted(value)

    @model_validator(mode="after")
    def validate_schedule(self):
        if self.frequency == "weekdays" and not self.weekdays:
            raise ValueError("Select at least one weekday")
        return self


class CheckinInput(Input):
    date: date
    completed: bool
    timezone: str = Field(default="UTC", min_length=1, max_length=100)
