"""Digital twin, drone missions, captures, AI proxy, demo reset and WebSocket routes."""

import json
import logging
from typing import Annotated

import jwt
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response

from app.api.deps import CurrentUser, DbSession, Paging, require
from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.errors import ValidationFailed
from app.core.permissions import Action, can
from app.core.security import decode_access_token, verify_file_signature
from app.core.storage import get_storage
from app.models import AIModel, User
from app.models.enums import CaptureStatus, ImageType, MissionStatus
from app.schemas.common import Page
from app.schemas.twin import (
    CapturedImageRead,
    CaptureResult,
    MissionCreate,
    MissionDetail,
    MissionRead,
    PanelDetail,
    PanelRead,
    TelemetryIn,
    TwinLayout,
    TwinPlant,
    TwinRead,
)
from app.services import captures as capture_service
from app.services import missions as mission_service
from app.services import twin as twin_service
from app.services.ai_client import AIServiceError, AIServiceUnavailable, get_ai_client
from app.services.plants import get_plant_or_404
from app.twin import geometry
from app.websocket.events import DRONE_SIM_CHANNEL, broadcaster, mission_channel, plant_channel

logger = logging.getLogger(__name__)
MAX_CAPTURE_BYTES = 8 * 1024 * 1024

# --- Digital twin ---------------------------------------------------------------------
twin_router = APIRouter(tags=["digital twin"])


@twin_router.get("/plants/{plant_id}/twin", response_model=TwinRead)
def get_twin(plant_id: int, db: DbSession, _: CurrentUser) -> TwinRead:
    plant = get_plant_or_404(db, plant_id)
    drone = twin_service.ensure_drone(db, plant)
    db.commit()
    active = mission_service.active_mission(db, plant.id)
    from app.schemas.twin import DroneRead

    return TwinRead(
        plant=TwinPlant(id=plant.id, name=plant.name, location_name=plant.location_name, is_demo=plant.is_demo, sim_seed=plant.sim_seed),
        layout=TwinLayout(
            rows=plant.layout_rows,
            panels_per_row=plant.layout_panels_per_row,
            row_labels=list(geometry.ROW_LABELS[: plant.layout_rows]),
            constants=geometry.constants(),
        ),
        home=geometry.home_position(plant.layout_rows, plant.layout_panels_per_row),
        panels=twin_service.list_panels(db, plant.id),
        drone=DroneRead.model_validate(drone),
        active_mission=mission_service.mission_detail(db, active.id) if active else None,
        defects=twin_service.twin_defects(db, plant.id),
    )


@twin_router.get("/plants/{plant_id}/panels", response_model=list[PanelRead])
def get_panels(plant_id: int, db: DbSession, _: CurrentUser) -> list[PanelRead]:
    get_plant_or_404(db, plant_id)
    return twin_service.list_panels(db, plant_id)


@twin_router.get("/panels/{panel_id}", response_model=PanelDetail)
def get_panel(panel_id: int, db: DbSession, _: CurrentUser) -> PanelDetail:
    return twin_service.panel_detail(db, panel_id)


# --- Missions -------------------------------------------------------------------------
missions_router = APIRouter(prefix="/missions", tags=["drone missions"])
MissionUser = Annotated[User, Depends(require(Action.MISSION_RUN))]


@missions_router.get("", response_model=Page[MissionRead])
def list_missions(
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    plant_id: int | None = None,
    status_: Annotated[MissionStatus | None, Query(alias="status")] = None,
) -> Page[MissionRead]:
    items, total = mission_service.list_missions(db, paging, plant_id, status_)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@missions_router.post("", response_model=MissionDetail, status_code=status.HTTP_201_CREATED)
def create_mission(body: MissionCreate, db: DbSession, user: MissionUser) -> MissionDetail:
    mission = mission_service.create_mission(db, body, user)
    return mission_service.mission_detail(db, mission.id)


@missions_router.get("/{mission_id}", response_model=MissionDetail)
def get_mission(mission_id: int, db: DbSession, _: CurrentUser) -> MissionDetail:
    return mission_service.mission_detail(db, mission_id)


@missions_router.post("/{mission_id}/telemetry", status_code=status.HTTP_204_NO_CONTENT)
def telemetry(mission_id: int, body: TelemetryIn, db: DbSession, _: MissionUser) -> None:
    mission_service.record_telemetry(db, mission_id, body)


async def _read_limited(upload: UploadFile) -> bytes:
    data = await upload.read(MAX_CAPTURE_BYTES + 1)
    if len(data) > MAX_CAPTURE_BYTES:
        raise ValidationFailed("Снимок превышает 8 МБ")
    return data


@missions_router.post("/{mission_id}/captures", response_model=CaptureResult)
async def upload_capture(
    mission_id: int,
    db: DbSession,
    user: MissionUser,
    waypoint_id: Annotated[int, Form()],
    panel_bbox: Annotated[str, Form(max_length=64)],
    rgb: Annotated[UploadFile, File()],
    thermal: Annotated[UploadFile, File()],
    meta: Annotated[str | None, Form(max_length=4000)] = None,
) -> CaptureResult:
    rgb_bytes, thermal_bytes = await _read_limited(rgb), await _read_limited(thermal)
    try:
        meta_obj = json.loads(meta) if meta else None
    except json.JSONDecodeError:
        raise ValidationFailed("meta должно быть корректным JSON") from None
    # Inference calls block on HTTP; run in the threadpool so the event loop stays free.
    return await run_in_threadpool(
        capture_service.process_capture, db, mission_id, waypoint_id, rgb_bytes, thermal_bytes, panel_bbox, meta_obj, user
    )


# Declared after /telemetry and /captures so those paths are not captured by {action}.
@missions_router.post("/{mission_id}/{action}", response_model=MissionDetail)
def mission_action(mission_id: int, action: str, db: DbSession, user: MissionUser) -> MissionDetail:
    mission = mission_service.apply_action(db, mission_id, action, user)
    return mission_service.mission_detail(db, mission.id)



# --- Captures -------------------------------------------------------------------------
captures_router = APIRouter(prefix="/captures", tags=["captures"])


@captures_router.get("", response_model=Page[CapturedImageRead])
def list_captures(
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    mission_id: int | None = None,
    inspection_id: int | None = None,
    panel_id: int | None = None,
    image_type: ImageType | None = None,
    status_: Annotated[CaptureStatus | None, Query(alias="status")] = None,
    with_detections: bool = False,
) -> Page[CapturedImageRead]:
    filters = {
        "mission_id": mission_id, "inspection_id": inspection_id, "panel_id": panel_id,
        "image_type": image_type, "status": status_, "with_detections": with_detections,
    }
    items, total = capture_service.list_captures(db, paging, filters)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@captures_router.get("/{capture_id}/file")
def capture_file(capture_id: int, db: DbSession, expires: int, sig: str) -> Response:
    if not verify_file_signature(f"capture:{capture_id}", expires, sig):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Ссылка недействительна или устарела")
    cap = capture_service.get_capture_or_404(db, capture_id)
    path = get_storage().local_path(cap.file_path)
    headers = {"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"}
    if path is not None:
        return FileResponse(path, media_type=cap.mime_type, headers=headers)
    return Response(get_storage().read(cap.file_path), media_type=cap.mime_type, headers=headers)


# --- AI service proxy -------------------------------------------------------------------
ai_router = APIRouter(prefix="/ai", tags=["ai"])


@ai_router.get("/status")
def ai_status(_: CurrentUser) -> dict:
    try:
        health = get_ai_client().health()
        return {"reachable": True, "detail": None, "health": health, "url": get_settings().ai_service_url}
    except AIServiceUnavailable as exc:
        return {"reachable": False, "detail": str(exc), "health": None, "url": get_settings().ai_service_url}


@ai_router.get("/models")
def ai_models(db: DbSession, _: CurrentUser) -> list[dict]:
    try:
        models = get_ai_client().models()
    except AIServiceUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    for m in models:  # keep the registry table in sync
        record = db.query(AIModel).filter_by(name=m.get("name"), version=str(m.get("version"))).one_or_none()
        if record is None:
            record = AIModel(name=m.get("name"), version=str(m.get("version")), modality=m.get("modality", ""))
            db.add(record)
        record.classes, record.details, record.synthetic_trained = m.get("classes", []), m, bool(m.get("synthetic", True))
    db.commit()
    return models


@ai_router.get("/metrics")
def ai_metrics(_: CurrentUser) -> dict:
    try:
        data = get_ai_client().metrics()
    except AIServiceUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return {"rgb": data.get("rgb"), "thermal": data.get("thermal")}


@ai_router.post("/detect")
async def ai_detect(
    _: Annotated[User, Depends(require(Action.DIAGNOSTICS_RUN))],
    file: Annotated[UploadFile, File()],
    modality: Annotated[str, Form(pattern="^(rgb|thermal)$")],
) -> dict:
    """Ad-hoc detection on an uploaded image (no records are created)."""
    data = await _read_limited(file)
    try:
        return await run_in_threadpool(get_ai_client().detect, data, modality, get_settings().ai_confidence_threshold)
    except AIServiceUnavailable as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except AIServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


# --- Demo mode --------------------------------------------------------------------------
demo_router = APIRouter(prefix="/demo", tags=["demo"])


@demo_router.post("/reset")
def demo_reset(db: DbSession, _: Annotated[User, Depends(require(Action.USER_MANAGE))]) -> dict:
    """Wipe operational data (plants, missions, inspections, defects, tasks, reports) and re-seed
    the deterministic demo plant. User accounts are kept."""
    if get_settings().environment == "production":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Сброс демо-данных отключён в рабочей среде")
    from app.seed import reset_operational_data, seed_demo_plants

    reset_operational_data(db)
    plants = seed_demo_plants(db)
    return {"plant_id": plants[0].id}


# --- WebSocket ------------------------------------------------------------------------------
ws_router = APIRouter(tags=["websocket"])


def _ws_user_ok(token: str | None, action: Action | None = None) -> bool:
    if not token:
        return False
    try:
        user_id = int(decode_access_token(token)["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return False
    with SessionLocal() as db:
        user = db.get(User, user_id)
        return bool(user and user.is_active and (action is None or can(user.role, action)))


async def _serve(ws: WebSocket, channel: str, token: str | None, action: Action | None = None) -> None:
    if not await run_in_threadpool(_ws_user_ok, token, action):
        await ws.close(code=4401)
        return
    await ws.accept()
    await broadcaster.connect(channel, ws)
    await ws.send_json({"type": "connected", "data": {"channel": channel}})
    try:
        while True:
            message = await ws.receive_text()  # clients may send "ping"
            if message == "ping":
                await ws.send_json({"type": "pong", "data": {}})
    except WebSocketDisconnect:
        pass
    finally:
        broadcaster.disconnect(channel, ws)


@ws_router.websocket("/ws/plants/{plant_id}")
async def ws_plant(ws: WebSocket, plant_id: int, token: str | None = None) -> None:
    await _serve(ws, plant_channel(plant_id), token)


@ws_router.websocket("/ws/missions/{mission_id}")
async def ws_mission(ws: WebSocket, mission_id: int, token: str | None = None) -> None:
    await _serve(ws, mission_channel(mission_id), token)


@ws_router.websocket("/ws/drone-sim")
async def ws_drone_sim(ws: WebSocket, token: str | None = None) -> None:
    """Mission assignments for the drone simulator; only accounts allowed to fly missions."""
    await _serve(ws, DRONE_SIM_CHANNEL, token, Action.MISSION_RUN)
