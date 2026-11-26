from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Defect, Inspection, InspectionImage, SolarPlant
from app.repositories.records import DefectFilters, defect_query
from app.schemas.misc import MapDefectFeature, MapImagePoint, PlantMap
from app.services.plants import boundary_geojson, get_plant_or_404

MAX_MAP_DEFECTS = 2000


def _feature(d: Defect) -> MapDefectFeature:
    return MapDefectFeature(
        id=d.id,
        title=d.title,
        defect_type=d.defect_type.value,
        severity=d.severity.value,
        status=d.status.value,
        detection_source=d.detection_source.value,
        plant_id=d.plant_id,
        plant_name=d.plant.name,
        inspection_id=d.inspection_id,
        inspection_title=d.inspection.title,
        latitude=d.latitude,
        longitude=d.longitude,
    )


def map_defects(db: Session, f: DefectFilters) -> list[MapDefectFeature]:
    """All matching defects, including those without coordinates (the UI lists them separately)."""
    stmt = defect_query(f).order_by(Defect.id.desc()).limit(MAX_MAP_DEFECTS)
    return [_feature(d) for d in db.scalars(stmt).unique()]


def plant_map(db: Session, plant_id: int, f: DefectFilters) -> PlantMap:
    plant: SolarPlant = get_plant_or_404(db, plant_id)
    f.plant_id = plant_id
    points = db.execute(
        select(InspectionImage.id, InspectionImage.inspection_id, InspectionImage.image_type, InspectionImage.latitude, InspectionImage.longitude)
        .join(Inspection, Inspection.id == InspectionImage.inspection_id)
        .where(Inspection.plant_id == plant_id, InspectionImage.latitude.is_not(None))
        .where(*( (InspectionImage.inspection_id == f.inspection_id,) if f.inspection_id else () ))
    ).all()
    return PlantMap(
        plant_id=plant.id,
        name=plant.name,
        latitude=plant.latitude,
        longitude=plant.longitude,
        boundary=boundary_geojson(db, plant_id),
        defects=map_defects(db, f),
        image_points=[
            MapImagePoint(id=p.id, inspection_id=p.inspection_id, image_type=p.image_type.value, latitude=p.latitude, longitude=p.longitude)
            for p in points
        ],
    )
