"""Orchestrates a diagnostics run. The provider itself lives in ``app.diagnostics``."""

import logging
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ValidationFailed
from app.core.i18n import INSPECTION_STATUS, quoted
from app.core.storage import get_storage
from app.diagnostics import DiagnosticsProvider, ImageInput, ProviderUnavailableError, get_diagnostics_provider
from app.models import Defect, DiagnosticRun, Inspection, InspectionImage, User
from app.models.enums import DetectionSource, DiagnosticRunStatus, EntityType, InspectionStatus
from app.schemas.inspection import DiagnosticRunRead, DiagnosticsStatus
from app.services.activity import log_activity
from app.services.inspections import get_inspection_or_404
from app.services.plants import point_wkt

logger = logging.getLogger(__name__)

RUNNABLE_STATUSES = (InspectionStatus.IN_PROGRESS, InspectionStatus.FAILED)


def diagnostics_status(db: Session, inspection_id: int) -> DiagnosticsStatus:
    inspection = get_inspection_or_404(db, inspection_id)
    provider = get_diagnostics_provider()
    runs = db.scalars(
        select(DiagnosticRun).where(DiagnosticRun.inspection_id == inspection_id).order_by(DiagnosticRun.id.desc())
    ).all()
    return DiagnosticsStatus(
        inspection_id=inspection.id,
        inspection_status=inspection.status,
        provider=provider.name,
        provider_is_simulated=provider.is_simulated,
        disclaimer=provider.disclaimer(),
        runs=[DiagnosticRunRead.model_validate(r) for r in runs],
    )


def _claim(db: Session, inspection: Inspection) -> None:
    """Atomically move the inspection to PROCESSING; prevents duplicate concurrent runs."""
    claimed = db.execute(
        update(Inspection)
        .where(Inspection.id == inspection.id, Inspection.status.in_(RUNNABLE_STATUSES))
        .values(status=InspectionStatus.PROCESSING)
        .returning(Inspection.id)
    ).first()
    if claimed is None:
        db.rollback()
        db.refresh(inspection)
        if inspection.status is InspectionStatus.PROCESSING:
            raise ConflictError("Диагностика этой инспекции уже выполняется")
        if inspection.status is InspectionStatus.COMPLETED:
            raise ConflictError("Диагностика этой инспекции уже завершена")
        raise ConflictError(f"Диагностику нельзя запустить, пока инспекция в статусе {quoted(INSPECTION_STATUS, inspection.status)}")
    db.commit()


def run_diagnostics(
    db: Session, inspection_id: int, user: User, provider: DiagnosticsProvider | None = None
) -> DiagnosticRun:
    provider = provider or get_diagnostics_provider()
    inspection = get_inspection_or_404(db, inspection_id)
    image_count = db.scalar(
        select(func.count(InspectionImage.id)).where(InspectionImage.inspection_id == inspection_id)
    )
    if not image_count:
        raise ValidationFailed("Перед запуском диагностики загрузите хотя бы одно изображение")

    _claim(db, inspection)
    run = DiagnosticRun(
        inspection_id=inspection_id,
        provider=provider.name,
        provider_version=provider.version,
        is_simulated=provider.is_simulated,
        status=DiagnosticRunStatus.RUNNING,
        triggered_by=user.id,
    )
    db.add(run)
    db.commit()
    run_id = run.id

    try:
        created = _process(db, inspection, provider, run, image_count, user)
    except Exception as exc:  # noqa: BLE001 - any provider failure must leave a consistent state
        db.rollback()
        logger.exception("Diagnostics run %s failed", run_id)
        message = str(exc) if isinstance(exc, ProviderUnavailableError) else "Ошибка обработки диагностики"
        db.execute(
            update(DiagnosticRun)
            .where(DiagnosticRun.id == run_id)
            .values(status=DiagnosticRunStatus.FAILED, error_message=message, finished_at=datetime.now(UTC))
        )
        db.execute(update(Inspection).where(Inspection.id == inspection_id).values(status=InspectionStatus.FAILED))
        log_activity(db, user, EntityType.INSPECTION, inspection_id, "diagnostics_failed", {"run_id": run_id, "error": message})
        db.commit()
        code = status.HTTP_503_SERVICE_UNAVAILABLE if isinstance(exc, ProviderUnavailableError) else status.HTTP_500_INTERNAL_SERVER_ERROR
        raise HTTPException(status_code=code, detail=message) from exc

    logger.info("Diagnostics run %s created %s defects", run_id, created)
    return db.get(DiagnosticRun, run_id)  # type: ignore[return-value]


def _process(
    db: Session, inspection: Inspection, provider: DiagnosticsProvider, run: DiagnosticRun, image_count: int, user: User
) -> int:
    """All defect inserts and status updates happen in one transaction."""
    storage = get_storage()
    source = DetectionSource.DEMO if provider.is_simulated else DetectionSource.AI_MODEL
    images = db.scalars(
        select(InspectionImage).where(InspectionImage.inspection_id == inspection.id).order_by(InspectionImage.id)
    ).all()
    created = 0
    processed = 0
    for image in images:
        if image.image_type not in provider.supported_image_types:
            continue
        detections = provider.analyze(
            ImageInput(
                image_id=image.id,
                image_type=image.image_type,
                data=storage.read(image.file_path),
                sha256=image.sha256,
                width=image.width,
                height=image.height,
            )
        )
        processed += 1
        for det in detections:
            has_coords = image.latitude is not None and image.longitude is not None
            db.add(
                Defect(
                    inspection_id=inspection.id,
                    plant_id=inspection.plant_id,
                    image_id=image.id,
                    defect_type=det.defect_type,
                    title=det.title,
                    description=det.description,
                    severity=det.severity,
                    confidence_score=det.confidence,
                    # Location comes only from the image's GPS metadata; never invented.
                    latitude=image.latitude if has_coords else None,
                    longitude=image.longitude if has_coords else None,
                    location=point_wkt(image.latitude, image.longitude) if has_coords else None,
                    bounding_box=det.bounding_box,
                    recommendation=det.recommendation,
                    detection_source=source,
                    diagnostic_run_id=run.id,
                )
            )
            created += 1
    db.flush()

    now = datetime.now(UTC)
    inspection.total_defects = db.scalar(select(func.count(Defect.id)).where(Defect.inspection_id == inspection.id)) or 0
    inspection.status = InspectionStatus.COMPLETED
    inspection.completed_at = now
    run.status = DiagnosticRunStatus.SUCCEEDED
    run.images_processed = processed
    run.defects_created = created
    run.finished_at = now
    log_activity(
        db, user, EntityType.INSPECTION, inspection.id, "diagnostics_completed",
        {"run_id": run.id, "provider": provider.name, "simulated": provider.is_simulated, "defects_created": created, "images": image_count},
    )
    db.commit()
    return created
