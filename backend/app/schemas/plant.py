from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator

from app.models.enums import PlantStatus
from app.schemas.common import ORMModel


def _validate_polygon(value: dict[str, Any] | None) -> dict[str, Any] | None:
    if value is None:
        return None
    if value.get("type") != "Polygon":
        raise ValueError("boundary must be a GeoJSON Polygon")
    rings = value.get("coordinates")
    if not isinstance(rings, list) or not rings:
        raise ValueError("boundary.coordinates must contain at least one linear ring")
    for ring in rings:
        if not isinstance(ring, list) or len(ring) < 4:
            raise ValueError("each ring needs at least 4 positions")
        for pos in ring:
            if not (isinstance(pos, list | tuple) and len(pos) >= 2):
                raise ValueError("invalid position in boundary")
            lon, lat = pos[0], pos[1]
            if not (-180 <= lon <= 180 and -90 <= lat <= 90):
                raise ValueError("boundary position out of range")
        if ring[0][:2] != ring[-1][:2]:
            raise ValueError("boundary rings must be closed (first position equals last)")
    return value


class PlantBase(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    description: str | None = Field(None, max_length=4000)
    location_name: str = Field(min_length=2, max_length=200)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    installed_capacity_mw: float = Field(ge=0, le=100000)
    panel_count: int = Field(ge=0, le=100_000_000)
    panel_manufacturer: str | None = Field(None, max_length=160)
    commissioning_date: date | None = None
    status: PlantStatus = PlantStatus.OPERATIONAL
    # Digital twin layout and simulated-condition generator (docs/SIMULATION_SPEC.md)
    layout_rows: int = Field(6, ge=1, le=26)
    layout_panels_per_row: int = Field(12, ge=1, le=40)
    sim_seed: int = Field(42, ge=0, le=2_147_483_647)
    sim_defect_rate: float = Field(0.18, ge=0, le=1)


class PlantCreate(PlantBase):
    boundary: dict[str, Any] | None = None

    _check_boundary = field_validator("boundary")(lambda cls, v: _validate_polygon(v))


class PlantUpdate(BaseModel):
    name: str | None = Field(None, min_length=2, max_length=160)
    description: str | None = Field(None, max_length=4000)
    location_name: str | None = Field(None, min_length=2, max_length=200)
    latitude: float | None = Field(None, ge=-90, le=90)
    longitude: float | None = Field(None, ge=-180, le=180)
    installed_capacity_mw: float | None = Field(None, ge=0, le=100000)
    panel_count: int | None = Field(None, ge=0, le=100_000_000)
    panel_manufacturer: str | None = Field(None, max_length=160)
    commissioning_date: date | None = None
    status: PlantStatus | None = None
    boundary: dict[str, Any] | None = None
    layout_rows: int | None = Field(None, ge=1, le=26)
    layout_panels_per_row: int | None = Field(None, ge=1, le=40)
    sim_seed: int | None = Field(None, ge=0, le=2_147_483_647)
    sim_defect_rate: float | None = Field(None, ge=0, le=1)

    _check_boundary = field_validator("boundary")(lambda cls, v: _validate_polygon(v))


class PlantRead(ORMModel):
    id: int
    name: str
    description: str | None
    location_name: str
    latitude: float
    longitude: float
    installed_capacity_mw: float
    panel_count: int
    panel_manufacturer: str | None
    commissioning_date: date | None
    status: PlantStatus
    is_demo: bool
    has_boundary: bool = False
    layout_rows: int
    layout_panels_per_row: int
    sim_seed: int
    sim_defect_rate: float
    created_at: datetime
    updated_at: datetime


class PlantListItem(PlantRead):
    latest_inspection_date: date | None = None
    inspection_count: int = 0
    open_defects: int = 0


class PlantStats(BaseModel):
    inspection_count: int
    defects_by_severity: dict[str, int]
    defects_by_status: dict[str, int]
    open_defects: int
    tasks_by_status: dict[str, int]
    open_tasks: int


class PlantDetail(PlantListItem):
    boundary: dict[str, Any] | None = None
    stats: PlantStats
