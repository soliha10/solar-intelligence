"""Drone mission lifecycle (simulated drone - no real aircraft is controlled).

The browser-side SimulatedDroneController flies the waypoints generated here. The backend is
the source of truth for mission status: controls change the status here, the change is
broadcast over WebSocket, and the controller obeys it.
"""

from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.i18n import MISSION_ACTION, MISSION_STATUS, label, quoted
from app.models import DroneMission, Inspection, MissionWaypoint, SolarPanel, SolarPlant, User
from app.models.enums import (
    DroneStatus,
    EntityType,
    InspectionStatus,
    InspectionType,
    MissionStatus,
    WaypointKind,
    WaypointStatus,
)
from app.repositories.base import apply_sort, paginate
from app.schemas.common import PageParams, UserRef
from app.schemas.twin import DroneRead, MissionCreate, MissionDetail, MissionRead, TelemetryIn, WaypointRead
from app.services.activity import log_activity
from app.services.plants import get_plant_or_404
from app.services.twin import ACTIVE_MISSION, ensure_drone
from app.twin import geometry
from app.websocket.events import emit

M = MissionStatus
TRANSITIONS: dict[str, tuple[set[MissionStatus], MissionStatus]] = {
    "start": ({M.PLANNED}, M.RUNNING),
    "pause": ({M.RUNNING}, M.PAUSED),
    "resume": ({M.PAUSED}, M.RUNNING),
    "return-home": ({M.RUNNING, M.PAUSED}, M.RETURNING),
    "stop": ({M.RUNNING, M.PAUSED, M.RETURNING}, M.ABORTED),
    "complete": ({M.RUNNING, M.RETURNING}, M.COMPLETED),
}
TERMINAL = {M.COMPLETED, M.ABORTED, M.FAILED}
# Missions flown by the server-side demo scenario (app.demo.scenario); the drone simulator is not told about them.
SERVER_FLOWN: set[int] = set()


def _mission_query():
    return select(DroneMission).options(
        joinedload(DroneMission.plant),
        joinedload(DroneMission.drone),
        joinedload(DroneMission.creator),
        joinedload(DroneMission.inspection),
    )


def get_mission_or_404(db: Session, mission_id: int, with_waypoints: bool = False) -> DroneMission:
    stmt = _mission_query().where(DroneMission.id == mission_id)
    if with_waypoints:
        stmt = stmt.options(selectinload(DroneMission.waypoints).joinedload(MissionWaypoint.panel))
    mission = db.scalars(stmt).unique().one_or_none()
    if mission is None:
        raise NotFoundError("Mission")
    return mission


def mission_read(m: DroneMission) -> MissionRead:
    return MissionRead(
        id=m.id,
        code=m.code or f"MSN-{m.id:04d}",
        plant_id=m.plant_id,
        plant_name=m.plant.name,
        drone=DroneRead.model_validate(m.drone),
        inspection_id=m.inspection.id if m.inspection else None,
        status=m.status,
        rows=m.rows,
        altitude=m.altitude,
        speed=m.speed,
        total_panels=m.total_panels,
        scanned_panels=m.scanned_panels,
        defects_found=m.defects_found,
        current_waypoint_seq=m.current_waypoint_seq,
        telemetry=m.telemetry,
        is_simulated=m.drone.is_simulated,
        flown_by_server=m.id in SERVER_FLOWN,
        purpose=m.purpose,
        target_defect_ids=m.target_defect_ids,
        started_at=m.started_at,
        completed_at=m.completed_at,
        created_by=UserRef.model_validate(m.creator) if m.creator else None,
        created_at=m.created_at,
    )


def waypoint_read(w: MissionWaypoint) -> WaypointRead:
    return WaypointRead(
        id=w.id,
        seq=w.seq,
        kind=w.kind,
        position=(w.x, w.y, w.z),
        look_at=tuple(w.look_at) if w.look_at else None,  # type: ignore[arg-type]
        panel_id=w.panel_id,
        panel_code=w.panel.code if w.panel else None,
        status=w.status,
    )


def mission_detail(db: Session, mission_id: int) -> MissionDetail:
    m = get_mission_or_404(db, mission_id, with_waypoints=True)
    return MissionDetail(**mission_read(m).model_dump(), waypoints=[waypoint_read(w) for w in m.waypoints])


def list_missions(db: Session, params: PageParams, plant_id: int | None, status: MissionStatus | None):
    stmt = _mission_query()
    if plant_id:
        stmt = stmt.where(DroneMission.plant_id == plant_id)
    if status:
        stmt = stmt.where(DroneMission.status == status)
    stmt = apply_sort(stmt, params.sort, {"created_at": DroneMission.created_at, "status": DroneMission.status}, "-created_at")
    rows, total = paginate(db, stmt, params)
    return [mission_read(r[0]) for r in rows], total


def active_mission(db: Session, plant_id: int) -> DroneMission | None:
    return db.scalar(
        select(DroneMission)
        .where(DroneMission.plant_id == plant_id, DroneMission.status.in_(ACTIVE_MISSION))
        .order_by(DroneMission.id.desc())
        .limit(1)
    )


def create_mission(
    db: Session, data: MissionCreate, user: User, *, notify_drone_sim: bool = True,
    purpose: str = "INSPECTION", target_defect_ids: list[int] | None = None,
) -> DroneMission:
    plant: SolarPlant = get_plant_or_404(db, data.plant_id)
    labels = list(geometry.ROW_LABELS[: plant.layout_rows])
    rows = data.rows or labels
    unknown = [r for r in rows if r not in labels]
    if unknown:
        raise ValidationFailed(f"Неизвестные ряды для этой СЭС: {', '.join(unknown)}")
    panels = {
        (p.row_index, p.col_index): p
        for p in db.scalars(select(SolarPanel).where(SolarPanel.plant_id == plant.id)).all()
    }
    if not panels:
        raise ValidationFailed("У этой СЭС нет панелей цифрового двойника")
    only = None
    if data.panel_ids:
        chosen = [p for p in panels.values() if p.id in set(data.panel_ids)]
        if len(chosen) != len(set(data.panel_ids)):
            raise ValidationFailed("Не все панели принадлежат этой СЭС")
        only = {(p.row_index, p.col_index) for p in chosen}
        rows = sorted({labels[p.row_index] for p in chosen})
    row_indices = [labels.index(r) for r in rows]
    drone = ensure_drone(db, plant)
    route = geometry.plan_route(plant.layout_rows, plant.layout_panels_per_row, row_indices, data.altitude, only)
    mission = DroneMission(
        plant_id=plant.id,
        drone_id=drone.id,
        status=M.PLANNED,
        rows=rows,
        altitude=data.altitude,
        speed=data.speed,
        total_panels=sum(1 for w in route if w.kind == "INSPECT"),
        created_by=user.id,
        purpose=purpose,
        target_defect_ids=target_defect_ids,
    )
    db.add(mission)
    db.flush()
    mission.code = f"MSN-{mission.id:04d}"
    for seq, wp in enumerate(route):
        panel = panels.get(wp.panel_key) if wp.panel_key else None
        db.add(
            MissionWaypoint(
                mission_id=mission.id,
                seq=seq,
                kind=WaypointKind(wp.kind),
                x=wp.position[0],
                y=wp.position[1],
                z=wp.position[2],
                look_at=list(wp.look_at) if wp.look_at else None,
                panel_id=panel.id if panel else None,
            )
        )
    log_activity(db, user, EntityType.MISSION, mission.id, "created", {"rows": rows, "panels": mission.total_panels})
    db.flush()
    if not notify_drone_sim:
        SERVER_FLOWN.add(mission.id)
    # The dashboard only plans the mission; the drone simulator receives it and flies it.
    emit(db, "mission.assigned", mission_detail(db, mission.id), plant_id=mission.plant_id, drone_sim=notify_drone_sim)
    db.commit()
    return get_mission_or_404(db, mission.id)


def _status_event(db: Session, mission: DroneMission) -> None:
    db.flush()
    db.refresh(mission)
    emit(
        db, "mission.status", mission_read(mission),
        plant_id=mission.plant_id, mission_id=mission.id, drone_sim=mission.id not in SERVER_FLOWN,
    )


def apply_action(db: Session, mission_id: int, action: str, user: User) -> DroneMission:
    if action == "restart":
        return restart(db, mission_id, user)
    if action not in TRANSITIONS:
        raise ValidationFailed(f"Неизвестное действие миссии '{action}'")
    allowed, target = TRANSITIONS[action]
    mission = get_mission_or_404(db, mission_id)
    if mission.status not in allowed:
        raise ConflictError(f"Нельзя {label(MISSION_ACTION, action)} миссию в статусе {quoted(MISSION_STATUS, mission.status)}")
    now = datetime.now(UTC)

    if action == "start":
        other = active_mission(db, mission.plant_id)
        if other is not None and other.id != mission.id:
            raise ConflictError(f"Миссия {other.code} уже выполняется на этой СЭС")
        mission.started_at = now
        mission.drone.status = DroneStatus.FLYING
        inspection = Inspection(
            plant_id=mission.plant_id,
            title=f"Миссия дрона {mission.code} - ряды {', '.join(mission.rows)}",
            description="Автоматическая инспекция СМОДЕЛИРОВАННЫМ дроном (симуляция). Снимки - синтетические рендеры цифрового двойника.",
            inspection_type=InspectionType.RGB_AND_THERMAL,
            inspection_date=now.date(),
            status=InspectionStatus.IN_PROGRESS,
            created_by=user.id,
            mission_id=mission.id,
        )
        db.add(inspection)
    elif action == "return-home":
        db.execute(
            update(MissionWaypoint)
            .where(
                MissionWaypoint.mission_id == mission.id,
                MissionWaypoint.kind.in_([WaypointKind.INSPECT, WaypointKind.TRANSIT]),
                MissionWaypoint.status == WaypointStatus.PENDING,
            )
            .values(status=WaypointStatus.SKIPPED)
        )
    if target in TERMINAL:
        mission.completed_at = now
        mission.drone.status = DroneStatus.IDLE
        _finalise_inspection(db, mission, now)
        if target is M.COMPLETED:
            db.execute(
                update(MissionWaypoint)
                .where(MissionWaypoint.mission_id == mission.id, MissionWaypoint.kind.in_([WaypointKind.RETURN, WaypointKind.LAND]))
                .values(status=WaypointStatus.REACHED)
            )
    previous = mission.status
    mission.status = target
    log_activity(db, user, EntityType.MISSION, mission.id, action, {"from": previous.value, "to": target.value})
    _status_event(db, mission)
    if target in TERMINAL:
        SERVER_FLOWN.discard(mission.id)
    db.commit()
    return get_mission_or_404(db, mission.id)


def _finalise_inspection(db: Session, mission: DroneMission, now: datetime) -> None:
    from app.models import CapturedImage, Defect  # local import: avoid cycles

    inspection = db.scalar(select(Inspection).where(Inspection.mission_id == mission.id))
    if inspection is None:
        return
    inspection.total_images = db.scalar(select(func.count(CapturedImage.id)).where(CapturedImage.inspection_id == inspection.id)) or 0
    inspection.total_defects = db.scalar(select(func.count(Defect.id)).where(Defect.inspection_id == inspection.id)) or 0
    inspection.status = InspectionStatus.COMPLETED
    inspection.completed_at = now


def restart(db: Session, mission_id: int, user: User) -> DroneMission:
    old = get_mission_or_404(db, mission_id)
    if old.status not in TERMINAL and old.status is not M.PLANNED:
        raise ConflictError("Остановите миссию перед перезапуском")
    clone = create_mission(db, MissionCreate(plant_id=old.plant_id, rows=old.rows, altitude=old.altitude, speed=old.speed), user)
    return clone


def record_telemetry(db: Session, mission_id: int, data: TelemetryIn) -> None:
    mission = get_mission_or_404(db, mission_id)
    if mission.status in TERMINAL or mission.status is M.PLANNED:
        raise ConflictError(f"Миссия в статусе {quoted(MISSION_STATUS, mission.status)}; телеметрия не принимается")
    if data.waypoint_seq < (mission.current_waypoint_seq or 0):
        return  # stale sample (requests can overtake each other): keep the newer state, do not broadcast
    payload = {**data.model_dump(mode="json"), "updated_at": datetime.now(UTC).isoformat()}
    mission.telemetry = payload
    mission.current_waypoint_seq = data.waypoint_seq
    db.execute(
        update(MissionWaypoint)
        .where(
            MissionWaypoint.mission_id == mission.id,
            MissionWaypoint.seq < data.waypoint_seq,
            MissionWaypoint.status == WaypointStatus.PENDING,
            MissionWaypoint.kind != WaypointKind.INSPECT,
        )
        .values(status=WaypointStatus.REACHED)
    )
    emit(db, "mission.telemetry", {**payload, "mission_id": mission.id}, mission_id=mission.id, persist=False)
    db.commit()
