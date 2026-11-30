"""Filtered list queries for inspections, defects, maintenance tasks and reports."""

from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from app.models import Defect, Inspection, InspectionReport, MaintenanceTask, SolarPlant
from app.models.enums import (
    DefectSeverity,
    DefectStatus,
    DefectType,
    DetectionSource,
    InspectionStatus,
    InspectionType,
    TaskPriority,
    TaskStatus,
)
from app.repositories.base import apply_sort, paginate, rank
from app.schemas.common import PageParams


@dataclass
class InspectionFilters:
    plant_id: int | None = None
    status: InspectionStatus | None = None
    inspection_type: InspectionType | None = None
    date_from: date | None = None
    date_to: date | None = None
    search: str | None = None


def list_inspections(db: Session, params: PageParams, f: InspectionFilters):
    stmt = select(Inspection).options(joinedload(Inspection.plant), joinedload(Inspection.creator))
    if f.plant_id:
        stmt = stmt.where(Inspection.plant_id == f.plant_id)
    if f.status:
        stmt = stmt.where(Inspection.status == f.status)
    if f.inspection_type:
        stmt = stmt.where(Inspection.inspection_type == f.inspection_type)
    if f.date_from:
        stmt = stmt.where(Inspection.inspection_date >= f.date_from)
    if f.date_to:
        stmt = stmt.where(Inspection.inspection_date <= f.date_to)
    if f.search:
        stmt = stmt.where(Inspection.title.ilike(f"%{f.search.strip()}%"))
    stmt = apply_sort(
        stmt,
        params.sort,
        {
            "inspection_date": Inspection.inspection_date,
            "created_at": Inspection.created_at,
            "title": Inspection.title,
            "total_defects": Inspection.total_defects,
            "status": Inspection.status,
        },
        default="-inspection_date",
    )
    rows, total = paginate(db, stmt, params)
    return [r[0] for r in rows], total


@dataclass
class DefectFilters:
    plant_id: int | None = None
    inspection_id: int | None = None
    severity: DefectSeverity | None = None
    defect_type: DefectType | None = None
    status: DefectStatus | None = None
    detection_source: DetectionSource | None = None
    search: str | None = None


def defect_query(f: DefectFilters):
    stmt = select(Defect).options(joinedload(Defect.plant), joinedload(Defect.inspection))
    if f.plant_id:
        stmt = stmt.where(Defect.plant_id == f.plant_id)
    if f.inspection_id:
        stmt = stmt.where(Defect.inspection_id == f.inspection_id)
    if f.severity:
        stmt = stmt.where(Defect.severity == f.severity)
    if f.defect_type:
        stmt = stmt.where(Defect.defect_type == f.defect_type)
    if f.status:
        stmt = stmt.where(Defect.status == f.status)
    if f.detection_source:
        stmt = stmt.where(Defect.detection_source == f.detection_source)
    if f.search:
        stmt = stmt.where(Defect.title.ilike(f"%{f.search.strip()}%"))
    return stmt


DEFECT_SORT = {
    "created_at": Defect.created_at,
    # Descending rank → most severe first when sorting with "-severity".
    "severity": rank(Defect.severity, ["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
    "title": Defect.title,
    "status": Defect.status,
    "defect_type": Defect.defect_type,
    "confidence_score": Defect.confidence_score,
}


def list_defects(db: Session, params: PageParams, f: DefectFilters):
    stmt = apply_sort(defect_query(f), params.sort, DEFECT_SORT, default="-created_at")
    rows, total = paginate(db, stmt, params)
    return [r[0] for r in rows], total


@dataclass
class TaskFilters:
    plant_id: int | None = None
    defect_id: int | None = None
    status: TaskStatus | None = None
    priority: TaskPriority | None = None
    assigned_to: int | None = None
    search: str | None = None


def list_tasks(db: Session, params: PageParams, f: TaskFilters):
    stmt = select(MaintenanceTask).options(
        joinedload(MaintenanceTask.plant),
        joinedload(MaintenanceTask.defect),
        joinedload(MaintenanceTask.assignee),
        joinedload(MaintenanceTask.creator),
    )
    if f.plant_id:
        stmt = stmt.where(MaintenanceTask.plant_id == f.plant_id)
    if f.defect_id:
        stmt = stmt.where(MaintenanceTask.defect_id == f.defect_id)
    if f.status:
        stmt = stmt.where(MaintenanceTask.status == f.status)
    if f.priority:
        stmt = stmt.where(MaintenanceTask.priority == f.priority)
    if f.assigned_to:
        stmt = stmt.where(MaintenanceTask.assigned_to == f.assigned_to)
    if f.search:
        stmt = stmt.where(MaintenanceTask.title.ilike(f"%{f.search.strip()}%"))
    stmt = apply_sort(
        stmt,
        params.sort,
        {
            "created_at": MaintenanceTask.created_at,
            "due_date": MaintenanceTask.due_date,
            "priority": rank(MaintenanceTask.priority, ["LOW", "MEDIUM", "HIGH", "URGENT"]),
            "status": MaintenanceTask.status,
            "title": MaintenanceTask.title,
        },
        default="-created_at",
    )
    rows, total = paginate(db, stmt, params)
    return [r[0] for r in rows], total


def list_reports(db: Session, params: PageParams, plant_id: int | None, inspection_id: int | None, search: str | None):
    stmt = (
        select(InspectionReport)
        .join(Inspection, Inspection.id == InspectionReport.inspection_id)
        .join(SolarPlant, SolarPlant.id == Inspection.plant_id)
        .options(joinedload(InspectionReport.inspection).joinedload(Inspection.plant), joinedload(InspectionReport.generator))
    )
    if plant_id:
        stmt = stmt.where(Inspection.plant_id == plant_id)
    if inspection_id:
        stmt = stmt.where(InspectionReport.inspection_id == inspection_id)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(InspectionReport.report_number.ilike(pattern), Inspection.title.ilike(pattern), SolarPlant.name.ilike(pattern))
        )
    stmt = apply_sort(
        stmt,
        params.sort,
        {"generated_at": InspectionReport.generated_at, "report_number": InspectionReport.report_number},
        default="-generated_at",
    )
    rows, total = paginate(db, stmt, params)
    return [r[0] for r in rows], total
