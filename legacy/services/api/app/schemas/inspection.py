from datetime import date, datetime

from pydantic import BaseModel, Field

from app.models.enums import DiagnosticRunStatus, ImageType, InspectionStatus, InspectionType
from app.schemas.common import ORMModel, UserRef


class PlantRef(ORMModel):
    id: int
    name: str
    location_name: str
    is_demo: bool


class InspectionCreate(BaseModel):
    plant_id: int
    title: str = Field(min_length=3, max_length=200)
    description: str | None = Field(None, max_length=4000)
    inspection_type: InspectionType
    inspection_date: date


class InspectionUpdate(BaseModel):
    title: str | None = Field(None, min_length=3, max_length=200)
    description: str | None = Field(None, max_length=4000)
    inspection_type: InspectionType | None = None
    inspection_date: date | None = None


class InspectionRead(ORMModel):
    id: int
    plant_id: int
    plant: PlantRef
    title: str
    description: str | None
    inspection_type: InspectionType
    inspection_date: date
    status: InspectionStatus
    total_images: int
    total_defects: int
    creator: UserRef | None
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class InspectionDetail(InspectionRead):
    defects_by_severity: dict[str, int]
    images_by_type: dict[str, int]
    has_simulated_results: bool
    latest_run: "DiagnosticRunRead | None" = None


class ImageRead(ORMModel):
    id: int
    inspection_id: int
    original_file_name: str
    image_type: ImageType
    mime_type: str
    file_size: int
    width: int | None
    height: int | None
    latitude: float | None
    longitude: float | None
    captured_at: datetime | None
    uploaded_at: datetime
    url: str


class DiagnosticRunRead(ORMModel):
    id: int
    inspection_id: int
    provider: str
    provider_version: str
    is_simulated: bool
    status: DiagnosticRunStatus
    images_processed: int
    defects_created: int
    error_message: str | None
    started_at: datetime
    finished_at: datetime | None


class DiagnosticsStatus(BaseModel):
    inspection_id: int
    inspection_status: InspectionStatus
    provider: str
    provider_is_simulated: bool
    disclaimer: str | None
    runs: list[DiagnosticRunRead]


InspectionDetail.model_rebuild()
