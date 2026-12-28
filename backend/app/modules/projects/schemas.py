from pydantic import BaseModel, Field, field_validator, ConfigDict

class ProjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=2000)
    color: str = Field(default="#315bd7", pattern=r"^#[0-9a-fA-F]{6}$")

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Project name cannot be blank")
        return value

class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(default="", min_length=1, max_length=80)
    description: str = Field(default="", max_length=2000)
    color: str = Field(default="#315bd7", pattern=r"^#[0-9a-fA-F]{6}$")
    archived: bool = False

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return ProjectCreate.clean_name(value)

class ProjectResponse(ProjectCreate):
    id: str
    created_at: str
    updated_at: str
    archived_at: str | None
