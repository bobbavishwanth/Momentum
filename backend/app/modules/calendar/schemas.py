from datetime import datetime,UTC,timedelta
from pydantic import BaseModel,ConfigDict,Field,field_validator,model_validator

def normalize(value):
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Time must include a time zone offset")
    return value.astimezone(UTC).replace(microsecond=0)

class BlockInput(BaseModel):
    model_config=ConfigDict(extra="forbid")
    title:str=Field(min_length=1,max_length=200)
    notes:str=Field(default="",max_length=5000)
    task_id:str|None=Field(default=None,max_length=100)
    start_at:datetime
    end_at:datetime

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
        if not timedelta(0)<self.end_at-self.start_at<=timedelta(hours=24):
            raise ValueError("A time block must last between 1 second and 24 hours")
        return self

class BlockResponse(BlockInput):
    id:str
    created_at:str
    updated_at:str
