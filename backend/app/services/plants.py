import json
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import NotFoundError
from app.models import Defect, MaintenanceTask, SolarPlant, User
from app.models.enums import EntityType, TaskStatus
from app.repositories.plants import OPEN_DEFECT_STATUSES, get_plant_with_stats
from app.schemas.plant import PlantCreate, PlantDetail, PlantListItem, PlantStats, PlantUpdate
from app.services.activity import log_activity

OPEN_TASK_STATUSES = (TaskStatus.OPEN, TaskStatus.ASSIGNED, TaskStatus.IN_PROGRESS)


def generate_panels(db: Session, plant: SolarPlant) -> int:
    from app.services.twin import generate_panels as _generate  # local import avoids a cycle

    return _generate(db, plant)


def point_wkt(latitude: float, longitude: float) -> str:
    return f"SRID=4326;POINT({longitude} {latitude})"


def _boundary_expr(boundary: dict[str, Any] | None):
    if boundary is None:
        return None
    return func.ST_SetSRID(func.ST_GeomFromGeoJSON(json.dumps(boundary)), 4326)


def plant_list_item(row) -> PlantListItem:
    plant, latest, inspection_count, open_defects, has_boundary = row
    item = PlantListItem.model_validate(plant)
    item.latest_inspection_date = latest
    item.inspection_count = inspection_count
    item.open_defects = open_defects
    item.has_boundary = bool(has_boundary)
    return item


def get_plant_or_404(db: Session, plant_id: int) -> SolarPlant:
    plant = db.get(SolarPlant, plant_id)
    if plant is None:
        raise NotFoundError("Solar plant")
    return plant


def boundary_geojson(db: Session, plant_id: int) -> dict[str, Any] | None:
    raw = db.scalar(select(func.ST_AsGeoJSON(SolarPlant.boundary)).where(SolarPlant.id == plant_id))
    return json.loads(raw) if raw else None


def _count_by(db: Session, column, *where) -> dict[str, int]:
    rows = db.execute(select(column, func.count()).where(*where).group_by(column)).all()
    return {str(k): v for k, v in rows}


def plant_detail(db: Session, plant_id: int) -> PlantDetail:
    row = get_plant_with_stats(db, plant_id)
    if row is None:
        raise NotFoundError("Solar plant")
    item = plant_list_item(row)
    defects_by_severity = _count_by(
        db, Defect.severity, Defect.plant_id == plant_id, Defect.status.in_(OPEN_DEFECT_STATUSES)
    )
    defects_by_status = _count_by(db, Defect.status, Defect.plant_id == plant_id)
    tasks_by_status = _count_by(db, MaintenanceTask.status, MaintenanceTask.plant_id == plant_id)
    stats = PlantStats(
        inspection_count=item.inspection_count,
        defects_by_severity=defects_by_severity,
        defects_by_status=defects_by_status,
        open_defects=item.open_defects,
        tasks_by_status=tasks_by_status,
        open_tasks=sum(tasks_by_status.get(s.value, 0) for s in OPEN_TASK_STATUSES),
    )
    return PlantDetail(**item.model_dump(), boundary=boundary_geojson(db, plant_id), stats=stats)


def create_plant(db: Session, data: PlantCreate, user: User) -> SolarPlant:
    values = data.model_dump(exclude={"boundary"})
    plant = SolarPlant(**values, location=point_wkt(data.latitude, data.longitude))
    plant.boundary = _boundary_expr(data.boundary)
    db.add(plant)
    db.flush()
    panels = generate_panels(db, plant)
    log_activity(db, user, EntityType.PLANT, plant.id, "created", {"name": plant.name, "twin_panels": panels})
    db.commit()
    return plant


def update_plant(db: Session, plant_id: int, data: PlantUpdate, user: User) -> SolarPlant:
    plant = get_plant_or_404(db, plant_id)
    changes = data.model_dump(exclude_unset=True)
    boundary_set = "boundary" in changes
    boundary = changes.pop("boundary", None)
    for key, value in changes.items():
        setattr(plant, key, value)
    if "latitude" in changes or "longitude" in changes:
        plant.location = point_wkt(plant.latitude, plant.longitude)
    if boundary_set:
        plant.boundary = _boundary_expr(boundary)
    if {"layout_rows", "layout_panels_per_row", "sim_seed", "sim_defect_rate"} & set(changes):
        db.flush()
        generate_panels(db, plant)
    log_activity(db, user, EntityType.PLANT, plant.id, "updated", {"fields": sorted(data.model_fields_set)})
    db.commit()
    return plant


def delete_plant(db: Session, plant_id: int, user: User) -> None:
    plant = get_plant_or_404(db, plant_id)
    log_activity(db, user, EntityType.PLANT, plant.id, "deleted", {"name": plant.name})
    db.delete(plant)
    db.commit()

