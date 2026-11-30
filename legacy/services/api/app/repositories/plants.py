from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import Defect, Inspection, SolarPlant
from app.models.enums import DefectStatus, InspectionStatus, PlantStatus
from app.repositories.base import apply_sort, paginate
from app.schemas.common import PageParams

OPEN_DEFECT_STATUSES = (DefectStatus.OPEN, DefectStatus.UNDER_REVIEW, DefectStatus.IN_REPAIR)


def _stats_subqueries():
    inspections = (
        select(
            Inspection.plant_id.label("plant_id"),
            # Planned (future) flights are not "latest inspections".
            func.max(Inspection.inspection_date)
            .filter(Inspection.status != InspectionStatus.PLANNED)
            .label("latest_inspection_date"),
            func.count(Inspection.id).label("inspection_count"),
        )
        .group_by(Inspection.plant_id)
        .subquery()
    )
    defects = (
        select(Defect.plant_id.label("plant_id"), func.count(Defect.id).label("open_defects"))
        .where(Defect.status.in_(OPEN_DEFECT_STATUSES))
        .group_by(Defect.plant_id)
        .subquery()
    )
    return inspections, defects


def plants_with_stats_stmt():
    insp, defs = _stats_subqueries()
    stmt = (
        select(
            SolarPlant,
            insp.c.latest_inspection_date,
            func.coalesce(insp.c.inspection_count, 0).label("inspection_count"),
            func.coalesce(defs.c.open_defects, 0).label("open_defects"),
            SolarPlant.boundary.is_not(None).label("has_boundary"),
        )
        .outerjoin(insp, insp.c.plant_id == SolarPlant.id)
        .outerjoin(defs, defs.c.plant_id == SolarPlant.id)
    )
    return stmt, insp, defs


def list_plants(db: Session, params: PageParams, search: str | None, status: PlantStatus | None):
    stmt, insp, defs = plants_with_stats_stmt()
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(or_(SolarPlant.name.ilike(pattern), SolarPlant.location_name.ilike(pattern)))
    if status:
        stmt = stmt.where(SolarPlant.status == status)
    stmt = apply_sort(
        stmt,
        params.sort,
        {
            "name": SolarPlant.name,
            "created_at": SolarPlant.created_at,
            "installed_capacity_mw": SolarPlant.installed_capacity_mw,
            "panel_count": SolarPlant.panel_count,
            "latest_inspection_date": insp.c.latest_inspection_date,
            "open_defects": func.coalesce(defs.c.open_defects, 0),
        },
        default="name",
    )
    return paginate(db, stmt, params)


def get_plant_with_stats(db: Session, plant_id: int):
    stmt, _, _ = plants_with_stats_stmt()
    return db.execute(stmt.where(SolarPlant.id == plant_id)).first()
