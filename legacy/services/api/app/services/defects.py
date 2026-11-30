from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.errors import NotFoundError, ValidationFailed
from app.core.i18n import IMAGE_TYPE, label
from app.diagnostics.catalog import CATALOG, modality_of
from app.models import Defect, User
from app.models.enums import DefectStatus, DetectionSource, EntityType, InspectionStatus
from app.schemas.defect import DefectCreate, DefectDetail, DefectRead, DefectUpdate, RepairControl, TaskMini
from app.services.activity import log_activity
from app.services.images import get_image_or_404
from app.services.inspections import get_inspection_or_404
from app.services.plants import point_wkt
from app.services.serializers import image_read
from app.services.twin import refresh_panel


def get_defect_or_404(db: Session, defect_id: int) -> Defect:
    defect = db.scalar(
        select(Defect)
        .options(
            joinedload(Defect.plant),
            joinedload(Defect.inspection),
            joinedload(Defect.image),
            selectinload(Defect.tasks),
        )
        .where(Defect.id == defect_id)
    )
    if defect is None:
        raise NotFoundError("Defect")
    return defect


def defect_detail(db: Session, defect_id: int) -> DefectDetail:
    defect = get_defect_or_404(db, defect_id)
    location_note = None
    if defect.latitude is None:
        location_note = (
            "Location unavailable: the source image has no GPS metadata and no manual "
            "coordinates were recorded."
        )
    return DefectDetail(
        **DefectRead.model_validate(defect).model_dump(),
        image=image_read(defect.image) if defect.image else None,
        tasks=[TaskMini.model_validate(t) for t in defect.tasks],
        modality=modality_of(defect.defect_type).value,
        location_note=location_note,
        repair=_repair_control(db, defect),
    )


def _repair_control(db: Session, defect: Defect) -> RepairControl | None:
    if defect.panel_id is None:
        return None
    from app.models import DroneMission
    from app.services.captures import capture_url

    mission = db.get(DroneMission, defect.verification_mission_id) if defect.verification_mission_id else None
    return RepairControl(
        panel_id=defect.panel_id,
        before_url=capture_url(defect.captured_image_id) if defect.captured_image_id else None,
        after_url=capture_url(defect.verification_capture_id) if defect.verification_capture_id else None,
        result=defect.verification_result,
        verified_at=defect.verified_at,
        mission_id=mission.id if mission else None,
        mission_code=mission.code if mission else None,
        can_reinspect=defect.status not in (DefectStatus.RESOLVED, DefectStatus.FALSE_POSITIVE),
    )


def _refresh_defect_count(db: Session, inspection_id: int) -> None:
    inspection = get_inspection_or_404(db, inspection_id)
    inspection.total_defects = db.scalar(select(func.count(Defect.id)).where(Defect.inspection_id == inspection_id)) or 0


def create_manual_defect(db: Session, data: DefectCreate, user: User) -> Defect:
    inspection = get_inspection_or_404(db, data.inspection_id)
    if inspection.status is InspectionStatus.PROCESSING:
        raise ValidationFailed("Дождитесь завершения диагностики, прежде чем добавлять дефекты вручную")
    latitude, longitude = data.latitude, data.longitude
    if data.image_id is not None:
        image = get_image_or_404(db, data.image_id)
        if image.inspection_id != inspection.id:
            raise ValidationFailed("Изображение не относится к этой инспекции")
        if modality_of(data.defect_type) is not image.image_type:
            raise ValidationFailed(
                f"Категория «{CATALOG[data.defect_type].label}» относится к {label(IMAGE_TYPE, modality_of(data.defect_type))}-снимкам "
                f"и не может быть привязана к {label(IMAGE_TYPE, image.image_type)}-изображению"
            )
        if latitude is None and image.latitude is not None:
            latitude, longitude = image.latitude, image.longitude

    values = data.model_dump(exclude={"latitude", "longitude", "bounding_box"})
    defect = Defect(
        **values,
        plant_id=inspection.plant_id,
        latitude=latitude,
        longitude=longitude,
        location=point_wkt(latitude, longitude) if latitude is not None else None,
        bounding_box=data.bounding_box.model_dump() if data.bounding_box else None,
        detection_source=DetectionSource.MANUAL,
        confidence_score=None,
    )
    db.add(defect)
    db.flush()
    _refresh_defect_count(db, inspection.id)
    log_activity(db, user, EntityType.DEFECT, defect.id, "created", {"source": "MANUAL", "title": defect.title})
    db.commit()
    return get_defect_or_404(db, defect.id)


def update_defect(db: Session, defect_id: int, data: DefectUpdate, user: User) -> Defect:
    defect = get_defect_or_404(db, defect_id)
    changes = data.model_dump(exclude_unset=True)
    details: dict = {"fields": sorted(changes)}
    if "status" in changes and changes["status"] != defect.status:
        details["status"] = {"from": defect.status.value, "to": changes["status"].value}
    for key, value in changes.items():
        setattr(defect, key, value)
    if "status" in changes or "severity" in changes:
        refresh_panel(db, defect.panel_id)
    log_activity(db, user, EntityType.DEFECT, defect.id, "updated", details)
    db.commit()
    return get_defect_or_404(db, defect_id)
