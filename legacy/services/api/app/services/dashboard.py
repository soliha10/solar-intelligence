from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Defect, DroneMission, Inspection, MaintenanceTask, SolarPanel, SolarPlant
from app.models.enums import DefectSeverity, DetectionSource, MissionStatus, PanelInspectionStatus, TaskStatus
from app.repositories.plants import OPEN_DEFECT_STATUSES
from app.schemas.misc import DashboardOverview, DefectStatistics, TrendPoint

OPEN_TASKS = (TaskStatus.OPEN, TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS)


def _group(db: Session, column, *where) -> dict[str, int]:
    return {str(k): v for k, v in db.execute(select(column, func.count()).where(*where).group_by(column)).all()}


def overview(db: Session) -> DashboardOverview:
    demo_plants = db.scalar(select(func.count(SolarPlant.id)).where(SolarPlant.is_demo.is_(True))) or 0
    demo_defects = db.scalar(select(func.count(Defect.id)).where(Defect.detection_source == DetectionSource.DEMO)) or 0
    return DashboardOverview(
        total_plants=db.scalar(select(func.count(SolarPlant.id))) or 0,
        total_capacity_mw=float(db.scalar(select(func.coalesce(func.sum(SolarPlant.installed_capacity_mw), 0))) or 0),
        total_inspections=db.scalar(select(func.count(Inspection.id))) or 0,
        total_defects=db.scalar(select(func.count(Defect.id))) or 0,
        critical_defects=db.scalar(
            select(func.count(Defect.id)).where(
                Defect.severity == DefectSeverity.CRITICAL, Defect.status.in_(OPEN_DEFECT_STATUSES)
            )
        ) or 0,
        open_tasks=db.scalar(select(func.count(MaintenanceTask.id)).where(MaintenanceTask.status.in_(OPEN_TASKS))) or 0,
        total_panels=db.scalar(select(func.count(SolarPanel.id))) or 0,
        inspected_panels=db.scalar(
            select(func.count(SolarPanel.id)).where(SolarPanel.inspection_status == PanelInspectionStatus.INSPECTED)
        ) or 0,
        active_missions=db.scalar(
            select(func.count(DroneMission.id)).where(
                DroneMission.status.in_([MissionStatus.RUNNING, MissionStatus.PAUSED, MissionStatus.RETURNING])
            )
        ) or 0,
        total_missions=db.scalar(select(func.count(DroneMission.id))) or 0,
        contains_demo_data=bool(demo_plants or demo_defects),
        plants_by_status=_group(db, SolarPlant.status),
    )


def _month_start(d: date, months_back: int) -> date:
    y, m = d.year, d.month - months_back
    while m <= 0:
        m += 12
        y -= 1
    return date(y, m, 1)


def inspection_trends(db: Session, months: int) -> list[TrendPoint]:
    today = date.today()
    start = _month_start(today, months - 1)
    insp_month = func.to_char(Inspection.inspection_date, "YYYY-MM")
    inspections = dict(
        db.execute(
            select(insp_month, func.count()).where(Inspection.inspection_date >= start).group_by(insp_month)
        ).all()
    )
    defect_month = func.to_char(Inspection.inspection_date, "YYYY-MM")
    defects = dict(
        db.execute(
            select(defect_month, func.count(Defect.id))
            .join(Inspection, Inspection.id == Defect.inspection_id)
            .where(Inspection.inspection_date >= start)
            .group_by(defect_month)
        ).all()
    )
    points = []
    for k in range(months - 1, -1, -1):
        key = _month_start(today, k).strftime("%Y-%m")
        points.append(TrendPoint(period=key, inspections=inspections.get(key, 0), defects=defects.get(key, 0)))
    return points


def defect_statistics(db: Session, plant_id: int | None) -> DefectStatistics:
    where = (Defect.plant_id == plant_id,) if plant_id else ()
    task_where = (MaintenanceTask.plant_id == plant_id,) if plant_id else ()
    return DefectStatistics(
        by_severity=_group(db, Defect.severity, *where),
        by_category=_group(db, Defect.defect_type, *where),
        by_status=_group(db, Defect.status, *where),
        by_source=_group(db, Defect.detection_source, *where),
        tasks_by_status=_group(db, MaintenanceTask.status, *task_where),
    )
