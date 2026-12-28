from datetime import datetime,UTC,timedelta
import re
from typing import Annotated
from pydantic import BaseModel,ConfigDict,Field,field_validator,model_validator

def normalize(value):
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Time must include a time zone offset")
    try:
        return value.astimezone(UTC).replace(microsecond=0)
    except OverflowError as exc:
        raise ValueError("Time is out of range") from exc

def iso_time(value: str) -> datetime:
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])", value):
        raise ValueError("Time must be an ISO date and time with a time zone offset")
    return normalize(datetime.fromisoformat(value))

def validate_range(start: datetime, end: datetime, max_duration: timedelta, message: str) -> None:
    if not timedelta(0) < end - start <= max_duration:
        raise ValueError(message)

CALENDAR_RANGE_MESSAGE = "Choose a positive calendar range of at most 62 days"
BLOCK_DURATION_MESSAGE = "A time block must last between 1 second and 24 hours"
Color = Annotated[str, Field(pattern=r"^#[0-9A-Fa-f]{6}$", min_length=7, max_length=7)]

class BlockInput(BaseModel):
    model_config=ConfigDict(extra="forbid")
    title:str=Field(min_length=1,max_length=200)
    notes:str=Field(default="",max_length=5000)
    task_id:str|None=Field(default=None,max_length=100)
    start_at:datetime
    end_at:datetime
    color:Color|None=None

    @field_validator("title")
    @classmethod
    def clean_title(cls,value):
        if not value.strip(): raise ValueError("Block title cannot be blank")
        return value.strip()

    @field_validator("start_at","end_at")
    @classmethod
    def normalize_time(cls,value): return normalize(value)

    @model_validator(mode="after")
    def validate_duration(self):
        validate_range(self.start_at,self.end_at,timedelta(hours=24),BLOCK_DURATION_MESSAGE)
        return self

class BlockResponse(BlockInput):
    id:str
    created_at:str
    updated_at:str
