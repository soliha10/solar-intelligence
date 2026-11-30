from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models.enums import (
    CaptureStatus,
    DefectSeverity,
    DefectStatus,
    DefectType,
    DetectionSource,
    ImageType,
    MissionStatus,
    PanelCondition,
    PanelInspectionStatus,
    WaypointKind,
    WaypointStatus,
)
from app.schemas.common import ORMModel, UserRef

Vec3 = tuple[float, float, float]
BBox = tuple[float, float, float, float]


class PanelRead(BaseModel):
    id: int
    code: str
    row_label: str
    row_index: int
    col_index: int
    position: Vec3
    inspection_status: PanelInspectionStatus
    condition: PanelCondition
    last_inspected_at: datetime | None
    open_defects: int = 0
    sim_condition: dict


class PanelDefectRead(ORMModel):
    id: int
    defect_type: DefectType
    title: str
    severity: DefectSeverity
    status: DefectStatus
    confidence_score: float | None
    detection_source: DetectionSource
    image_type: ImageType | None
    panel_u: float | None
    panel_v: float | None
    inspection_id: int
    mission_id: int | None = None
    created_at: datetime


class PanelHistoryItem(BaseModel):
    inspection_id: int
    mission_id: int | None
    inspected_at: datetime
    condition: PanelCondition


class PanelDetail(PanelRead):
    plant_id: int
    defects: list[PanelDefectRead]
    history: list[PanelHistoryItem]


class DroneRead(ORMModel):
    id: int
    name: str
    model: str
    serial_number: str
    is_simulated: bool
    status: str


class TelemetryIn(BaseModel):
    waypoint_seq: int = Field(ge=0)
    position: Vec3
    heading_deg: float = Field(ge=-360, le=360)
    altitude: float = Field(ge=-10, le=500)
    speed: float = Field(ge=0, le=100)
    battery_pct: float = Field(ge=0, le=100)
    scanned_panels: int = Field(ge=0)


class WaypointRead(BaseModel):
    id: int
    seq: int
    kind: WaypointKind
    position: Vec3
    look_at: Vec3 | None
    panel_id: int | None
    panel_code: str | None
    status: WaypointStatus


class MissionCreate(BaseModel):
    plant_id: int
    rows: list[str] | None = Field(None, description="Row labels to inspect; default all rows")
    panel_ids: list[int] | None = Field(None, description="Inspect only these panels (repair control re-inspection)")
    altitude: float = Field(8.0, ge=4, le=60)
    speed: float = Field(4.0, ge=0.5, le=15)

    @field_validator("rows")
    @classmethod
    def upper(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        cleaned = sorted({r.strip().upper() for r in v if r.strip()})
        if not cleaned:
            raise ValueError("Выберите хотя бы один ряд")
        return cleaned


class MissionRead(BaseModel):
    id: int
    code: str
    plant_id: int
    plant_name: str
    drone: DroneRead
    inspection_id: int | None
    status: MissionStatus
    rows: list[str]
    altitude: float
    speed: float
    total_panels: int
    scanned_panels: int
    defects_found: int
    current_waypoint_seq: int
    telemetry: dict | None
    is_simulated: bool = True
    # True while the server-side demo scenario flies this mission: the drone simulator must not fly it.
    flown_by_server: bool = False
    purpose: str = "INSPECTION"
    target_defect_ids: list[int] | None = None
    started_at: datetime | None
    completed_at: datetime | None
    created_by: UserRef | None
    created_at: datetime


class MissionDetail(MissionRead):
    waypoints: list[WaypointRead]


class TwinPlant(BaseModel):
    id: int
    name: str
    location_name: str
    is_demo: bool
    sim_seed: int


class TwinLayout(BaseModel):
    rows: int
    panels_per_row: int
    row_labels: list[str]
    constants: dict[str, float]


class TwinDefect(PanelDefectRead):
    panel_id: int


class TwinRead(BaseModel):
    plant: TwinPlant
    layout: TwinLayout
    home: Vec3
    panels: list[PanelRead]
    drone: DroneRead
    active_mission: MissionDetail | None
    # Panel-linked defects (excluding false positives) for 3D markers.
    defects: list[TwinDefect] = []


class CaptureDetection(BaseModel):
    defect_id: int
    defect_type: DefectType
    severity: DefectSeverity
    confidence: float
    image_type: ImageType
    bbox: BBox
    panel_u: float
    panel_v: float


class CaptureResult(BaseModel):
    capture_id: int
    waypoint_id: int
    panel_id: int
    panel_code: str
    status: CaptureStatus
    rgb_url: str
    thermal_url: str
    detections: list[CaptureDetection]
    panel: PanelRead
    error: str | None = None


class CapturedImageRead(BaseModel):
    id: int
    mission_id: int
    inspection_id: int
    panel_id: int
    panel_code: str
    waypoint_seq: int
    image_type: ImageType
    status: CaptureStatus
    url: str
    width: int
    height: int
    panel_bbox: BBox | None
    detections: list[dict]
    model_name: str | None
    inference_ms: float | None
    error_message: str | None = None
    created_at: datetime
