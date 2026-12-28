from datetime import date
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator
from app.modules.tasks.schemas import Priority, TaskCreate

Frequency=Literal["daily","weekly","weekdays"]

class RuleInput(BaseModel):
    model_config=ConfigDict(extra="forbid")
    title:str=Field(min_length=1,max_length=200)
    description:str=Field(default="",max_length=5000)
    priority:Priority="none"
    project_id:str|None=Field(default=None,max_length=100)
    estimated_minutes:int|None=Field(default=None,ge=1,le=1440)
    frequency:Frequency="daily"
    weekdays:list[int]=Field(default_factory=list,max_length=7)
    start_date:date
    end_date:date|None=None
    due_on_occurrence:bool=False
    active:bool=True

    @field_validator("title")
    @classmethod
    def title_clean(cls,value):
        return TaskCreate.clean_title(value)

    @field_validator("weekdays")
    @classmethod
    def validate_days(cls,value):
        if any(d<0 or d>6 for d in value) or len(set(value))!=len(value):
            raise ValueError("Weekdays must be distinct numbers from 0 (Monday) to 6 (Sunday)")
        return sorted(value)

    @model_validator(mode="after")
    def validate_rule(self):
        if self.frequency=="weekdays" and not self.weekdays:
            raise ValueError("Select at least one weekday")
        if self.end_date and self.end_date<self.start_date:
            raise ValueError("End date must not precede start date")
        return self

class RuleResponse(RuleInput):
    id:str
    created_at:str
    updated_at:str

class GenerateInput(BaseModel):
    timezone:str=Field(default="UTC",min_length=1,max_length=100)
