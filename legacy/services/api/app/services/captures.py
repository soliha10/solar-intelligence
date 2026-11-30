"""Drone capture pipeline: images → AI service → defects → panel status → WebSocket events.

Idempotent per waypoint: re-uploading a processed waypoint returns the stored result, and
defects are unique per (inspection, panel, defect type), so retries never create duplicates.
"""

import logging
import uuid
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.i18n import IMAGE_TYPE, MISSION_STATUS, label, quoted
from app.core.security import sign_file_resource
from app.core.storage import get_storage
from app.diagnostics.catalog import CATALOG
from app.models import (
    AIModel,
    CapturedImage,
    Defect,
    DroneMission,
    Inspection,
    MaintenanceTask,
    MissionWaypoint,
    SolarPanel,
    User,
)
from app.models.enums import (
    CaptureStatus,
    DefectSeverity,
    DetectionSource,
    ImageType,
    MissionStatus,
    PanelInspectionStatus,
    TaskStatus,
    WaypointKind,
    WaypointStatus,
)
from app.repositories.base import apply_sort, paginate
from app.schemas.common import PageParams
from app.schemas.twin import CaptureDetection, CapturedImageRead, CaptureResult
from app.services import severity as severity_rules
from app.services.ai_client import AIServiceError, AIServiceUnavailable, get_ai_client
from app.services.images import validate_image_bytes
from app.services.plants import point_wkt
from app.services.repair import verify_capture
from app.services.twin import panel_read_fresh, recompute_condition
from app.twin import geometry
from app.websocket.events import emit

logger = logging.getLogger(__name__)
ACCEPTING = (MissionStatus.RUNNING, MissionStatus.PAUSED, MissionStatus.RETURNING)
MODALITIES = ((ImageType.RGB, "rgb"), (ImageType.THERMAL, "thermal"))


def capture_url(capture_id: int) -> str:
    expires, sig = sign_file_resource(f"capture:{capture_id}")
    return f"{get_settings().api_prefix}/captures/{capture_id}/file?expires={expires}&sig={sig}"


def parse_bbox(raw: str, width: int, height: int) -> list[float]:
    try:
        x0, y0, x1, y1 = (float(v) for v in raw.split(","))
    except ValueError:
        raise ValidationFailed("panel_bbox должен иметь вид 'x0,y0,x1,y1'") from None
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(width, x1), min(height, y1)
    if x1 - x0 < 8 or y1 - y0 < 8:
        raise ValidationFailed("panel_bbox пуст или выходит за пределы изображения")
    return [x0, y0, x1, y1]


def _get_inspect_waypoint(db: Session, mission: DroneMission, waypoint_id: int) -> MissionWaypoint:
    wp = db.scalar(
        select(MissionWaypoint).options(joinedload(MissionWaypoint.panel)).where(MissionWaypoint.id == waypoint_id)
    )
    if wp is None or wp.mission_id != mission.id:
        raise NotFoundError("Waypoint")
    if wp.kind is not WaypointKind.INSPECT or wp.panel is None:
        raise ValidationFailed("Снимки принимаются только в точках маршрута INSPECT")
    return wp


def _model_record(db: Session, response: dict, modality: str) -> AIModel:
    info = response.get("model") or {}
    name, version = info.get("name", f"unknown-{modality}"), str(info.get("version", "unknown"))
    model = db.scalar(select(AIModel).where(AIModel.name == name, AIModel.version == version))
    if model is None:
        model = AIModel(name=name, version=version, modality=modality, classes=info.get("classes", []), details=info)
        db.add(model)
        db.flush()
    return model


def _result(db: Session, wp: MissionWaypoint, captures: dict[ImageType, CapturedImage], error: str | None = None) -> CaptureResult:
    detections: list[CaptureDetection] = []
    defect_ids = {d.get("defect_id") for c in captures.values() for d in c.detections if d.get("defect_id")}
    defects = {d.id: d for d in db.scalars(select(Defect).where(Defect.id.in_(defect_ids))).all()} if defect_ids else {}
    for itype, cap in captures.items():
        for det in cap.detections:
            d = defects.get(det.get("defect_id"))
            if not det.get("kept") or d is None:
                continue
            detections.append(
                CaptureDetection(
                    defect_id=d.id,
                    defect_type=d.defect_type,
                    severity=d.severity,
                    confidence=det["confidence"],
                    image_type=itype,
                    bbox=tuple(det["bbox"]),  # type: ignore[arg-type]
                    panel_u=det["panel_u"],
                    panel_v=det["panel_v"],
                )
            )
    rgb, thermal = captures[ImageType.RGB], captures[ImageType.THERMAL]
    failed = any(c.status is CaptureStatus.FAILED for c in captures.values())
    return CaptureResult(
        capture_id=rgb.id,
        waypoint_id=wp.id,
        panel_id=wp.panel.id,
        panel_code=wp.panel.code,
        status=CaptureStatus.FAILED if failed else CaptureStatus.PROCESSED,
        rgb_url=capture_url(rgb.id),
        thermal_url=capture_url(thermal.id),
        detections=detections,
        panel=panel_read_fresh(db, wp.panel),
        error=error or rgb.error_message or thermal.error_message,
    )


def _store_images(
    db: Session, mission: DroneMission, inspection: Inspection, wp: MissionWaypoint, files: dict[ImageType, bytes], bbox_raw: str, meta: dict | None
) -> dict[ImageType, CapturedImage]:
    storage = get_storage()
    existing = {
        c.image_type: c
        for c in db.scalars(select(CapturedImage).where(CapturedImage.waypoint_id == wp.id)).all()
    }
    result: dict[ImageType, CapturedImage] = {}
    bbox: list[float] | None = None
    for itype, data in files.items():
        mime, ext, width, height, _ = validate_image_bytes(data)
        if itype is ImageType.RGB:
            bbox = parse_bbox(bbox_raw, width, height)
        key = f"captures/{mission.id}/{wp.seq:04d}_{itype.value.lower()}_{uuid.uuid4().hex[:8]}.{ext}"
        storage.save(key, data)
        cap = existing.get(itype)
        if cap is None:
            cap = CapturedImage(mission_id=mission.id, inspection_id=inspection.id, waypoint_id=wp.id, panel_id=wp.panel.id, image_type=itype)
            db.add(cap)
        elif cap.file_path:
            storage.delete(cap.file_path)
        cap.file_path, cap.mime_type, cap.file_size, cap.width, cap.height = key, mime, len(data), width, height
        cap.status, cap.detections, cap.error_message, cap.meta = CaptureStatus.PENDING, [], None, meta
        result[itype] = cap
    for cap in result.values():
        cap.panel_bbox = bbox
    return result


def process_capture(
    db: Session, mission_id: int, waypoint_id: int, rgb: bytes, thermal: bytes, panel_bbox: str, meta: dict | None, user: User
) -> CaptureResult:
    mission = db.get(DroneMission, mission_id)
    if mission is None:
        raise NotFoundError("Mission")
    wp = _get_inspect_waypoint(db, mission, waypoint_id)
    existing = {c.image_type: c for c in db.scalars(select(CapturedImage).where(CapturedImage.waypoint_id == wp.id)).all()}
    if len(existing) == 2 and all(c.status is CaptureStatus.PROCESSED for c in existing.values()):
        return _result(db, wp, existing)  # idempotent replay
    if mission.status not in ACCEPTING:
        raise ConflictError(f"Миссия в статусе {quoted(MISSION_STATUS, mission.status)}; снимки не принимаются")
    inspection = db.scalar(select(Inspection).where(Inspection.mission_id == mission.id))
    if inspection is None:
        raise ConflictError("У миссии нет инспекции (миссия была запущена?)")

    try:
        captures = _store_images(db, mission, inspection, wp, {ImageType.RGB: rgb, ImageType.THERMAL: thermal}, panel_bbox, meta)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError("Эта точка маршрута уже обрабатывается") from None

    # --- AI inference (outside any open transaction) -----------------------------------
    client = get_ai_client()
    responses: dict[ImageType, dict] = {}
    try:
        for itype, modality in MODALITIES:
            data = rgb if itype is ImageType.RGB else thermal
            responses[itype] = client.detect(data, modality, get_settings().ai_confidence_threshold)
    except (AIServiceUnavailable, AIServiceError) as exc:
        message = str(exc)
        for cap in captures.values():
            cap.status, cap.error_message = CaptureStatus.FAILED, message
        wp.status = WaypointStatus.FAILED
        emit(
            db, "capture.failed",
            {"mission_id": mission.id, "waypoint_id": wp.id, "panel_code": wp.panel.code, "error": message},
            plant_id=mission.plant_id, mission_id=mission.id,
        )
        db.commit()
        code = status.HTTP_503_SERVICE_UNAVAILABLE if isinstance(exc, AIServiceUnavailable) else status.HTTP_502_BAD_GATEWAY
        raise HTTPException(status_code=code, detail=message) from exc

    new_defects = _apply_detections(db, mission, inspection, wp, captures, responses)
    new_defects = verify_capture(db, mission, wp.panel, captures, new_defects, user)  # repair control re-inspection

    panel: SolarPanel = wp.panel
    now = datetime.now(UTC)
    panel.inspection_status = PanelInspectionStatus.INSPECTED
    panel.last_inspected_at = now
    db.flush()
    recompute_condition(db, panel)
    wp.status = WaypointStatus.CAPTURED
    mission.scanned_panels = db.scalar(
        select(func.count(func.distinct(CapturedImage.panel_id))).where(
            CapturedImage.mission_id == mission.id, CapturedImage.status == CaptureStatus.PROCESSED
        )
    ) or 0
    mission.defects_found = db.scalar(select(func.count(Defect.id)).where(Defect.inspection_id == inspection.id)) or 0
    db.flush()

    result = _result(db, wp, captures)
    emit(db, "capture.processed", result, plant_id=mission.plant_id, mission_id=mission.id)
    for d in new_defects:
        emit(
            db, "defect.created",
            {
                "id": d.id, "panel_id": panel.id, "panel_code": panel.code, "defect_type": d.defect_type,
                "title": d.title, "severity": d.severity, "status": d.status, "confidence_score": d.confidence_score,
                "detection_source": d.detection_source, "image_type": d.image_type, "panel_u": d.panel_u,
                "panel_v": d.panel_v, "inspection_id": d.inspection_id, "mission_id": mission.id, "created_at": d.created_at,
            },
            plant_id=mission.plant_id,
        )
    for task in _auto_tasks(db, mission, panel, new_defects, user):
        emit(
            db, "task.created",
            {"id": task.id, "title": task.title, "priority": task.priority, "status": task.status, "defect_id": task.defect_id,
             "panel_code": panel.code, "mission_id": mission.id, "created_at": task.created_at},
            plant_id=mission.plant_id,
        )
    emit(db, "panel.updated", result.panel, plant_id=mission.plant_id)
    db.commit()
    return result


AUTO_TASK_SEVERITIES = {DefectSeverity.CRITICAL, DefectSeverity.HIGH}


def _auto_tasks(db: Session, mission: DroneMission, panel: SolarPanel, defects: list[Defect], user: User) -> list[MaintenanceTask]:
    """O&M work order for every CRITICAL/HIGH defect found by the drone (concept: defect -> task -> crew)."""
    from app.services.maintenance import PRIORITY_FROM_SEVERITY

    tasks = []
    for d in defects:
        if d.severity not in AUTO_TASK_SEVERITIES:
            continue
        task = MaintenanceTask(
            plant_id=mission.plant_id, defect_id=d.id, title=f"{panel.code}: {d.title}",
            description=f"Создана автоматически по результатам миссии дрона {mission.code}.",
            priority=PRIORITY_FROM_SEVERITY[d.severity], status=TaskStatus.OPEN, created_by=user.id,
        )
        db.add(task)
        tasks.append(task)
    db.flush()
    return tasks


def _apply_detections(
    db: Session,
    mission: DroneMission,
    inspection: Inspection,
    wp: MissionWaypoint,
    captures: dict[ImageType, CapturedImage],
    responses: dict[ImageType, dict],
) -> list[Defect]:
    panel: SolarPanel = wp.panel
    bbox = captures[ImageType.RGB].panel_bbox or [0, 0, 1, 1]
    px0, py0, px1, py1 = bbox
    panel_area = max(1.0, (px1 - px0) * (py1 - py0))
    margin = severity_rules.load_rules().get("panel_centre_margin", 0.0)
    lat, lon = geometry.offset_to_latlon(mission.plant.latitude, mission.plant.longitude, panel.pos_x, panel.pos_z)
    created: list[Defect] = []

    for itype, modality in MODALITIES:
        cap, response = captures[itype], responses[itype]
        model = _model_record(db, response, modality)
        cap.ai_model_id, cap.inference_ms = model.id, response.get("inference_ms")
        best: dict = {}
        raw = []
        for det in response.get("detections", []):
            x0, y0, x1, y1 = det["bbox"]
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            u, v = (cx - px0) / (px1 - px0), (cy - py0) / (py1 - py0)
            defect_type = severity_rules.map_class(modality, det["class_name"])
            # Keep only detections centred on the target panel (neighbours are visible at the edges).
            kept = defect_type is not None and -margin <= u <= 1 + margin and -margin <= v <= 1 + margin
            entry = {**det, "kept": kept, "panel_u": round(min(1, max(0, u)), 4), "panel_v": round(min(1, max(0, v)), 4), "defect_id": None}
            raw.append(entry)
            if kept and (defect_type not in best or det["confidence"] > best[defect_type]["confidence"]):
                best[defect_type] = entry
        for defect_type, det in best.items():
            m = det.get("measurements") or {}
            x0, y0, x1, y1 = det["bbox"]
            measurements = {
                "panel_area_fraction": ((x1 - x0) * (y1 - y0)) / panel_area,
                "delta_t_c": (m.get("max_temp_c") or 0) - (m.get("median_temp_c") or 0) if m.get("max_temp_c") is not None else 0.0,
            }
            sev = severity_rules.classify(defect_type, measurements, det["confidence"])
            defect = db.scalar(
                select(Defect).where(
                    Defect.inspection_id == inspection.id, Defect.panel_id == panel.id, Defect.defect_type == defect_type
                )
            )
            is_new = defect is None
            if is_new:
                type_label = CATALOG[defect_type].label
                defect = Defect(
                    inspection_id=inspection.id,
                    plant_id=mission.plant_id,
                    panel_id=panel.id,
                    defect_type=defect_type,
                    title=f"{type_label} · {panel.code}",
                    detection_source=DetectionSource.AI_MODEL,
                    recommendation=CATALOG[defect_type].recommendation,
                    latitude=round(lat, 7),
                    longitude=round(lon, 7),
                    location=point_wkt(lat, lon),
                    panel_identifier=panel.code,
                    status=sev.status,
                )
                db.add(defect)
            elif det["confidence"] <= (defect.confidence_score or 0):
                det["defect_id"] = defect.id
                continue
            defect.severity = sev.severity
            defect.confidence_score = round(float(det["confidence"]), 4)
            defect.bounding_box = {"x": int(x0), "y": int(y0), "width": max(1, int(x1 - x0)), "height": max(1, int(y1 - y0))}
            defect.image_type = itype
            defect.panel_u, defect.panel_v = det["panel_u"], det["panel_v"]
            defect.ai_model_id = model.id
            defect.description = (
                f"Обнаружено моделью {model.name} v{model.version} на {label(IMAGE_TYPE, itype)}-снимке смоделированного "
                f"цифрового двойника (модель обучена только на синтетических данных). {severity_rules.describe_rule(sev)}."
            )
            db.flush()
            defect.captured_image_id = cap.id
            det["defect_id"] = defect.id
            if is_new:
                created.append(defect)
        cap.detections = raw
        cap.status = CaptureStatus.PROCESSED
    return created


def get_capture_or_404(db: Session, capture_id: int) -> CapturedImage:
    cap = db.get(CapturedImage, capture_id)
    if cap is None:
        raise NotFoundError("Capture")
    return cap


def capture_read(c: CapturedImage) -> CapturedImageRead:
    return CapturedImageRead(
        id=c.id,
        mission_id=c.mission_id,
        inspection_id=c.inspection_id,
        panel_id=c.panel_id,
        panel_code=c.panel.code,
        waypoint_seq=c.waypoint.seq,
        image_type=c.image_type,
        status=c.status,
        url=capture_url(c.id),
        width=c.width,
        height=c.height,
        panel_bbox=tuple(c.panel_bbox) if c.panel_bbox else None,  # type: ignore[arg-type]
        detections=c.detections or [],
        model_name=f"{c.ai_model.name} v{c.ai_model.version}" if c.ai_model else None,
        inference_ms=c.inference_ms,
        error_message=c.error_message,
        created_at=c.created_at,
    )


def list_captures(db: Session, params: PageParams, filters: dict) -> tuple[list[CapturedImageRead], int]:
    stmt = select(CapturedImage).options(
        joinedload(CapturedImage.panel), joinedload(CapturedImage.waypoint), joinedload(CapturedImage.ai_model)
    )
    for key in ("mission_id", "inspection_id", "panel_id", "image_type", "status"):
        if filters.get(key):
            stmt = stmt.where(getattr(CapturedImage, key) == filters[key])
    if filters.get("with_detections"):
        stmt = stmt.where(func.jsonb_array_length(CapturedImage.detections) > 0)
    stmt = apply_sort(stmt, params.sort, {"created_at": CapturedImage.created_at}, "-created_at")
    rows, total = paginate(db, stmt, params)
    return [capture_read(r[0]) for r in rows], total
