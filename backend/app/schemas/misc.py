"""Schemas for reports, activity logs, dashboard and map endpoints."""

from datetime import date, datetime
from typing import Any

from pydantic import BaseModel

from app.schemas.common import ORMModel, UserRef


class ReportInspectionRef(ORMModel):
    id: int
    title: str
    inspection_date: date
    plant_id: int


class ReportRead(ORMModel):
    id: int
    inspection_id: int
    inspection: ReportInspectionRef
    plant_name: str
    report_number: str
    file_size: int
    defect_count: int
    contains_simulated_results: bool
    generated_at: datetime
    generator: UserRef | None


class ActivityRead(ORMModel):
    id: int
    user: UserRef | None
    entity_type: str
    entity_id: int
    action: str
    details: dict[str, Any] | None
    created_at: datetime


class DashboardOverview(BaseModel):
    total_plants: int
    total_capacity_mw: float
    total_inspections: int
    total_defects: int
    critical_defects: int
    open_tasks: int
    total_panels: int = 0
    inspected_panels: int = 0
    active_missions: int = 0
    total_missions: int = 0
    contains_demo_data: bool
    plants_by_status: dict[str, int]


class TrendPoint(BaseModel):
    period: str
    inspections: int
    defects: int


class DefectStatistics(BaseModel):
    by_severity: dict[str, int]
    by_category: dict[str, int]
    by_status: dict[str, int]
    by_source: dict[str, int]
    tasks_by_status: dict[str, int]


class MapDefectFeature(BaseModel):
    id: int
    title: str
    defect_type: str
    severity: str
    status: str
    detection_source: str
    plant_id: int
    plant_name: str
    inspection_id: int
    inspection_title: str
    latitude: float | None
    longitude: float | None


class MapImagePoint(BaseModel):
    id: int
    inspection_id: int
    image_type: str
    latitude: float
    longitude: float


class PlantMap(BaseModel):
    plant_id: int
    name: str
    latitude: float
    longitude: float
    boundary: dict[str, Any] | None
    defects: list[MapDefectFeature]
    image_points: list[MapImagePoint]
