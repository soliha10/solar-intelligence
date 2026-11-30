from datetime import date, datetime

from pydantic import BaseModel, Field

from app.models.enums import DefectSeverity, DefectStatus, TaskPriority, TaskStatus
from app.schemas.common import ORMModel, UserRef
from app.schemas.defect import PlantMini


class DefectMini(ORMModel):
    id: int
    title: str
    severity: DefectSeverity
    status: DefectStatus


class TaskCreate(BaseModel):
    plant_id: int | None = None
    defect_id: int | None = None
    title: str = Field(min_length=3, max_length=200)
    description: str | None = Field(None, max_length=4000)
    priority: TaskPriority | None = None
    assigned_to: int | None = None
    due_date: date | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(None, min_length=3, max_length=200)
    description: str | None = Field(None, max_length=4000)
    priority: TaskPriority | None = None
    status: TaskStatus | None = None
    assigned_to: int | None = None
    due_date: date | None = None
    resolution_notes: str | None = Field(None, max_length=4000)


class TaskRead(ORMModel):
    id: int
    plant_id: int
    plant: PlantMini
    defect_id: int | None
    defect: DefectMini | None
    title: str
    description: str | None
    priority: TaskPriority
    status: TaskStatus
    assignee: UserRef | None
    creator: UserRef | None
    due_date: date | None
    completed_at: datetime | None
    resolution_notes: str | None
    crew: str | None = None
    created_at: datetime
    updated_at: datetime
