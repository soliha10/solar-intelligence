from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.errors import ConflictError, NotFoundError
from app.core.i18n import INSPECTION_STATUS, quoted
from app.models import Defect, DiagnosticRun, Inspection, InspectionImage, User
from app.models.enums import DetectionSource, EntityType, InspectionStatus
from app.schemas.inspection import (
    DiagnosticRunRead,
    InspectionCreate,
    InspectionDetail,
    InspectionRead,
    InspectionUpdate,
)
from app.services.activity import log_activity
from app.services.plants import get_plant_or_404


def get_inspection_or_404(db: Session, inspection_id: int) -> Inspection:
    inspection = db.scalar(
        select(Inspection)
        .options(joinedload(Inspection.plant), joinedload(Inspection.creator))
        .where(Inspection.id == inspection_id)
    )
    if inspection is None:
        raise NotFoundError("Inspection")
    return inspection


def latest_run(db: Session, inspection_id: int) -> DiagnosticRun | None:
    return db.scalar(
        select(DiagnosticRun)
        .where(DiagnosticRun.inspection_id == inspection_id)
        .order_by(DiagnosticRun.started_at.desc(), DiagnosticRun.id.desc())
        .limit(1)
    )


def inspection_detail(db: Session, inspection_id: int) -> InspectionDetail:
    inspection = get_inspection_or_404(db, inspection_id)
    by_severity = dict(
        db.execute(
            select(Defect.severity, func.count()).where(Defect.inspection_id == inspection_id).group_by(Defect.severity)
        ).all()
    )
    by_type = dict(
        db.execute(
            select(InspectionImage.image_type, func.count())
            .where(InspectionImage.inspection_id == inspection_id)
            .group_by(InspectionImage.image_type)
        ).all()
    )
    simulated = bool(
        db.scalar(
            select(func.count(Defect.id)).where(
                Defect.inspection_id == inspection_id, Defect.detection_source == DetectionSource.DEMO
            )
        )
    )
    run = latest_run(db, inspection_id)
    return InspectionDetail(
        **InspectionRead.model_validate(inspection).model_dump(),
        defects_by_severity={str(k): v for k, v in by_severity.items()},
        images_by_type={str(k): v for k, v in by_type.items()},
        has_simulated_results=simulated,
        latest_run=DiagnosticRunRead.model_validate(run) if run else None,
    )


def create_inspection(db: Session, data: InspectionCreate, user: User) -> Inspection:
    get_plant_or_404(db, data.plant_id)
    inspection = Inspection(**data.model_dump(), status=InspectionStatus.PLANNED, created_by=user.id)
    db.add(inspection)
    db.flush()
    log_activity(db, user, EntityType.INSPECTION, inspection.id, "created", {"title": inspection.title})
    db.commit()
    return get_inspection_or_404(db, inspection.id)


def update_inspection(db: Session, inspection_id: int, data: InspectionUpdate, user: User) -> Inspection:
    inspection = get_inspection_or_404(db, inspection_id)
    if inspection.status in (InspectionStatus.PROCESSING, InspectionStatus.COMPLETED):
        raise ConflictError(f"Инспекцию в статусе {quoted(INSPECTION_STATUS, inspection.status)} нельзя редактировать")
    changes = data.model_dump(exclude_unset=True)
    if "inspection_type" in changes and inspection.total_images:
        raise ConflictError("Тип инспекции нельзя изменить после загрузки изображений")
    for key, value in changes.items():
        setattr(inspection, key, value)
    log_activity(db, user, EntityType.INSPECTION, inspection.id, "updated", {"fields": sorted(changes)})
    db.commit()
    return get_inspection_or_404(db, inspection_id)


def _transition(db: Session, inspection_id: int, allowed: tuple[InspectionStatus, ...], target: InspectionStatus, user: User, action: str) -> Inspection:
    inspection = get_inspection_or_404(db, inspection_id)
    if inspection.status not in allowed:
        raise ConflictError(
            f"Нельзя перевести инспекцию из статуса {quoted(INSPECTION_STATUS, inspection.status)} в {quoted(INSPECTION_STATUS, target)}"
        )
    previous = inspection.status
    inspection.status = target
    if target is InspectionStatus.COMPLETED:
        inspection.completed_at = datetime.now(UTC)
    log_activity(
        db, user, EntityType.INSPECTION, inspection.id, action, {"from": previous.value, "to": target.value}
    )
    db.commit()
    return get_inspection_or_404(db, inspection_id)


def start_inspection(db: Session, inspection_id: int, user: User) -> Inspection:
    return _transition(db, inspection_id, (InspectionStatus.PLANNED,), InspectionStatus.IN_PROGRESS, user, "started")


def complete_inspection(db: Session, inspection_id: int, user: User) -> Inspection:
    """Manual completion (e.g. after a purely manual review without diagnostics)."""
    return _transition(
        db, inspection_id, (InspectionStatus.IN_PROGRESS, InspectionStatus.FAILED), InspectionStatus.COMPLETED, user, "completed"
    )
