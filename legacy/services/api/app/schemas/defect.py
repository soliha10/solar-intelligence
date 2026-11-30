from datetime import date, datetime

from pydantic import BaseModel, Field, model_validator

from app.models.enums import DefectSeverity, DefectStatus, DefectType, DetectionSource, TaskPriority, TaskStatus
from app.schemas.common import ORMModel
from app.schemas.inspection import ImageRead


class BoundingBox(BaseModel):
    x: int = Field(ge=0)
    y: int = Field(ge=0)
    width: int = Field(gt=0)
    height: int = Field(gt=0)


class InspectionRef(ORMModel):
    id: int
    title: str
    inspection_date: date


class PlantMini(ORMModel):
    id: int
    name: str


class TaskMini(ORMModel):
    id: int
    title: str
    status: TaskStatus
    priority: TaskPriority


class DefectRead(ORMModel):
    id: int
    inspection_id: int
    plant_id: int
    image_id: int | None
    plant: PlantMini
    inspection: InspectionRef
    defect_type: DefectType
    title: str
    description: str | None
    severity: DefectSeverity
    confidence_score: float | None
    latitude: float | None
    longitude: float | None
    panel_identifier: str | None
    bounding_box: BoundingBox | None
    recommendation: str | None
    detection_source: DetectionSource
    status: DefectStatus
    created_at: datetime
    updated_at: datetime


class RepairControl(BaseModel):
    """Before/after of the drone re-inspection (repair control)."""

    panel_id: int | None
    before_url: str | None
    after_url: str | None
    result: str | None  # CLEARED | PERSISTS | None (not re-inspected yet)
    verified_at: datetime | None
    mission_id: int | None
    mission_code: str | None
    can_reinspect: bool


class DefectDetail(DefectRead):
    image: ImageRead | None
    tasks: list[TaskMini]
    modality: str
    location_note: str | None
    repair: RepairControl | None = None


class DefectCreate(BaseModel):
    """Manual defect entry by an engineer (detection_source = MANUAL)."""

    inspection_id: int
    image_id: int | None = None
    defect_type: DefectType
    title: str = Field(min_length=3, max_length=200)
    description: str | None = Field(None, max_length=4000)
    severity: DefectSeverity
    latitude: float | None = Field(None, ge=-90, le=90)
    longitude: float | None = Field(None, ge=-180, le=180)
    panel_identifier: str | None = Field(None, max_length=64)
    bounding_box: BoundingBox | None = None
    recommendation: str | None = Field(None, max_length=4000)

    @model_validator(mode="after")
    def coordinates_pair(self) -> "DefectCreate":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be provided together")
        return self


class DefectUpdate(BaseModel):
    title: str | None = Field(None, min_length=3, max_length=200)
    description: str | None = Field(None, max_length=4000)
    severity: DefectSeverity | None = None
    status: DefectStatus | None = None
    panel_identifier: str | None = Field(None, max_length=64)
    recommendation: str | None = Field(None, max_length=4000)
