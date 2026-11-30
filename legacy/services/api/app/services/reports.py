from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError
from app.core.storage import get_storage
from app.diagnostics import get_diagnostics_provider
from app.diagnostics.catalog import CATALOG
from app.models import Defect, Inspection, InspectionImage, InspectionReport, MaintenanceTask, User
from app.models.enums import DetectionSource, EntityType, InspectionStatus
from app.reports.pdf import ReportContext, ReportDefect, ReportImage, ReportTask, render_inspection_report
from app.services.activity import log_activity
from app.services.inspections import get_inspection_or_404

MAX_REPORT_IMAGES = 12


def get_report_or_404(db: Session, report_id: int) -> InspectionReport:
    report = db.scalar(
        select(InspectionReport)
        .options(joinedload(InspectionReport.inspection).joinedload(Inspection.plant), joinedload(InspectionReport.generator))
        .where(InspectionReport.id == report_id)
    )
    if report is None:
        raise NotFoundError("Report")
    return report


def _build_context(db: Session, inspection: Inspection, report_number: str, user: User, now: datetime) -> ReportContext:
    plant = inspection.plant
    defects = db.scalars(select(Defect).where(Defect.inspection_id == inspection.id).order_by(Defect.id)).all()
    images = db.scalars(
        select(InspectionImage).where(InspectionImage.inspection_id == inspection.id).order_by(InspectionImage.id)
    ).all()
    defect_ids = [d.id for d in defects]
    tasks = (
        db.scalars(
            select(MaintenanceTask)
            .options(joinedload(MaintenanceTask.assignee))
            .where(MaintenanceTask.defect_id.in_(defect_ids))
            .order_by(MaintenanceTask.id)
        ).all()
        if defect_ids
        else []
    )
    # Images that carry defects first, then the rest.
    with_defects = {d.image_id for d in defects if d.image_id}
    ordered = sorted(images, key=lambda im: (im.id not in with_defects, im.id))[:MAX_REPORT_IMAGES]
    storage = get_storage()
    report_images = []
    for im in ordered:
        if storage.exists(im.file_path):
            report_images.append(ReportImage(im.id, im.original_file_name, im.image_type.value, storage.read(im.file_path)))

    simulated = any(d.detection_source is DetectionSource.DEMO for d in defects)
    mission_info = None
    if inspection.mission_id:
        from app.models import AIModel, CapturedImage, DroneMission  # local import: avoid cycles

        mission = db.get(DroneMission, inspection.mission_id)
        captures = db.scalars(
            select(CapturedImage).where(CapturedImage.inspection_id == inspection.id).order_by(CapturedImage.id)
        ).all()
        model_names = sorted({f"{m.name} v{m.version}" for m in db.scalars(
            select(AIModel).where(AIModel.id.in_({c.ai_model_id for c in captures if c.ai_model_id}))
        ).all()}) if captures else []
        with_defects = {d.captured_image_id for d in defects if d.captured_image_id}
        chosen = [c for c in captures if c.id in with_defects][:MAX_REPORT_IMAGES]
        panel_codes = {d.captured_image_id: d.panel_identifier for d in defects}
        report_images = [
            ReportImage(c.id, f"{panel_codes.get(c.id) or 'панель'} · снимок точки маршрута", c.image_type.value, storage.read(c.file_path))
            for c in chosen
            if storage.exists(c.file_path)
        ]
        simulated = True
        mission_info = {
            "code": mission.code, "drone_name": mission.drone.name, "drone_model": mission.drone.model,
            "drone_serial": mission.drone.serial_number, "rows": ", ".join(mission.rows), "scanned": mission.scanned_panels,
            "total": mission.total_panels, "status": mission.status.value, "started_at": mission.started_at,
            "completed_at": mission.completed_at, "altitude": mission.altitude, "speed": mission.speed,
            "models": ", ".join(model_names),
        }
    return ReportContext(
        platform_name=get_settings().app_name,
        report_number=report_number,
        generated_at=now,
        generated_by=user.full_name,
        plant={
            "name": plant.name,
            "location_name": plant.location_name,
            "latitude": plant.latitude,
            "longitude": plant.longitude,
            "installed_capacity_mw": float(plant.installed_capacity_mw),
            "panel_count": plant.panel_count,
            "panel_manufacturer": plant.panel_manufacturer,
            "commissioning_date": plant.commissioning_date,
        },
        inspection={
            "title": inspection.title,
            "inspection_date": inspection.inspection_date,
            "inspection_type": inspection.inspection_type.value,
            "status": inspection.status.value,
            "total_images": inspection.total_images,
        },
        defects=[
            ReportDefect(
                d.id, d.title, d.defect_type.value, d.severity.value, d.status.value, d.detection_source.value,
                d.latitude, d.longitude, d.panel_identifier, d.recommendation,
                d.captured_image_id if inspection.mission_id else d.image_id, d.bounding_box,
            )
            for d in defects
        ],
        images=report_images,
        tasks=[
            ReportTask(t.id, t.title, t.status.value, t.priority.value, t.assignee.full_name if t.assignee else None, t.defect_id)
            for t in tasks
        ],
        simulated=simulated,
        disclaimer=(
            "Демо-сценарий: полёт дрона смоделирован сервером, дефекты взяты из симулированной разметки "
            "цифрового двойника (источник ДЕМО), модель ИИ не применялась, значений уверенности нет."
            if mission_info and simulated
            else "Полёт дрона и все снимки смоделированы (синтетические рендеры 3D-цифрового двойника). Обнаружения "
            "получены моделями YOLO, обученными только на синтетических данных; значения уверенности - это выход "
            "модели, а не подтверждённое качество распознавания; температуры на ИК-снимках смоделированы."
            if mission_info
            else get_diagnostics_provider().disclaimer() if simulated else None
        ),
        mission=mission_info,
        category_labels={k.value: v.label for k, v in CATALOG.items()},
    )


def generate_report(db: Session, inspection_id: int, user: User) -> InspectionReport:
    inspection = get_inspection_or_404(db, inspection_id)
    if inspection.status is InspectionStatus.PROCESSING:
        raise ConflictError("Дождитесь завершения диагностики, прежде чем формировать отчёт")
    now = datetime.now(UTC)
    sequence = (
        db.scalar(select(func.count(InspectionReport.id)).where(InspectionReport.inspection_id == inspection_id)) or 0
    ) + 1
    report_number = f"SIP-{now:%Y%m%d}-{inspection_id:05d}-{sequence:02d}"
    ctx = _build_context(db, inspection, report_number, user, now)
    pdf = render_inspection_report(ctx)

    key = f"reports/{inspection_id}/{report_number}.pdf"
    storage = get_storage()
    storage.save(key, pdf)
    report = InspectionReport(
        inspection_id=inspection_id,
        report_number=report_number,
        file_path=key,
        file_size=len(pdf),
        defect_count=len(ctx.defects),
        contains_simulated_results=ctx.simulated,
        generated_at=now,
        generated_by=user.id,
    )
    try:
        db.add(report)
        db.flush()
        log_activity(db, user, EntityType.REPORT, report.id, "generated", {"inspection_id": inspection_id, "report_number": report_number})
        db.commit()
    except IntegrityError:
        db.rollback()
        storage.delete(key)
        raise ConflictError("Отчёт по этой инспекции уже формируется; повторите попытку") from None
    return get_report_or_404(db, report.id)
