"""Repair control (scenario 3 of the storyboard): work done -> drone re-inspection -> before/after -> verified.

1. When the O&M work order of a twin defect is completed, the defect goes to UNDER_REVIEW ("проверка"),
   not RESOLVED. In the simulation the crew's repair is applied to the panel's ground truth, so the
   3D twin renders the panel clean.
2. `reinspect()` plans a short REINSPECTION mission over the defect's panel only. The drone simulator
   flies it like any other mission.
3. When that capture is processed, `verify_capture()` compares the AI output with the defect:
   - same class not found again -> RESOLVED, verified by the re-inspection;
   - still found -> IN_REPAIR, plus an automatic rework work order.
   The platform never marks a defect as fixed without the re-inspection result.
"""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.models import CapturedImage, Defect, DroneMission, MaintenanceTask, SolarPanel, User
from app.models.enums import CaptureStatus, DefectStatus, ImageType, MissionStatus, TaskStatus
from app.schemas.twin import MissionCreate
from app.websocket.events import emit

# Simulated ground-truth kinds that a fix of this defect type removes from the panel.
GT_KINDS = {
    "HOTSPOT": {"HOTSPOT"},
    "UNEVEN_HEATING": {"UNEVEN_HEATING"},
    "SOILING": {"SOILING", "BIRD_DROPPINGS"},
    "DUST_OR_SAND": {"SOILING"},
    "PARTIAL_SHADING": {"PARTIAL_SHADING"},
    "SURFACE_CRACK": {"SURFACE_DAMAGE"},
    "VISIBLE_MECHANICAL_DAMAGE": {"SURFACE_DAMAGE"},
}
THERMAL = {"HOTSPOT", "UNEVEN_HEATING", "ABNORMAL_THERMAL_ZONE"}
REINSPECTION = "REINSPECTION"


def apply_simulated_repair(db: Session, defect: Defect) -> None:
    """The crew fixed it in the simulation: drop the matching simulated defect from the panel."""
    panel = db.get(SolarPanel, defect.panel_id) if defect.panel_id else None
    if panel is None:
        return
    kinds = GT_KINDS.get(defect.defect_type.value, set())
    current = (panel.sim_condition or {}).get("defects", [])
    kept = [d for d in current if d.get("type") not in kinds]
    if len(kept) != len(current):
        panel.sim_condition = {**(panel.sim_condition or {}), "defects": kept, "repaired": [*panel.sim_condition.get("repaired", []), defect.defect_type.value]}


def on_task_completed(db: Session, task: MaintenanceTask) -> None:
    defect = task.defect
    if defect is None or defect.status is DefectStatus.FALSE_POSITIVE:
        return
    if defect.panel_id is None:  # not a twin defect: nothing can re-inspect it
        defect.status = DefectStatus.RESOLVED
        return
    defect.status = DefectStatus.UNDER_REVIEW  # "проверка": awaiting the drone re-inspection
    defect.verification_result = None
    apply_simulated_repair(db, defect)


def reinspect(db: Session, defect_id: int, user: User) -> DroneMission:
    from app.services import missions as mission_service  # local import: missions imports twin services

    defect = db.get(Defect, defect_id)
    if defect is None:
        raise NotFoundError("Defect")
    if defect.panel_id is None:
        raise ValidationFailed("Повторная проверка дроном доступна только для дефектов панелей цифрового двойника")
    if defect.status in (DefectStatus.RESOLVED, DefectStatus.FALSE_POSITIVE):
        raise ConflictError("Дефект уже закрыт")
    active = mission_service.active_mission(db, defect.plant_id) or db.scalar(
        select(DroneMission).where(DroneMission.plant_id == defect.plant_id, DroneMission.status == MissionStatus.PLANNED).limit(1)
    )  # one drone, one mission at a time (a planned one is about to be flown)
    if active is not None:
        raise ConflictError(f"Миссия {active.code} уже выполняется на этой СЭС")
    return mission_service.create_mission(
        db, MissionCreate(plant_id=defect.plant_id, panel_ids=[defect.panel_id]), user,
        purpose=REINSPECTION, target_defect_ids=[defect.id],
    )


def verify_capture(
    db: Session, mission: DroneMission, panel: SolarPanel, captures: dict[ImageType, CapturedImage], new_defects: list[Defect], user: User
) -> list[Defect]:
    """Decide the targeted defects of a re-inspection. Returns the new defects that remain genuinely new."""
    if mission.purpose != REINSPECTION or not mission.target_defect_ids:
        return new_defects
    targets = list(db.scalars(select(Defect).where(Defect.id.in_(mission.target_defect_ids), Defect.panel_id == panel.id)))
    if not targets:
        return new_defects
    found = {d.defect_type for d in new_defects}
    remaining = []
    for d in new_defects:
        if any(t.defect_type == d.defect_type for t in targets):
            db.delete(d)  # the same finding again: it is the verification result, not a new defect
        else:
            remaining.append(d)
    db.flush()
    now = datetime.now(UTC)
    from app.services.maintenance import PRIORITY_FROM_SEVERITY

    for t in targets:
        cap = captures.get(ImageType.THERMAL if t.defect_type.value in THERMAL else ImageType.RGB)
        t.verification_mission_id = mission.id
        t.verification_capture_id = cap.id if cap and cap.status is CaptureStatus.PROCESSED else None
        t.verified_at = now
        if t.defect_type in found:
            t.verification_result = "PERSISTS"
            t.status = DefectStatus.IN_REPAIR
            task = MaintenanceTask(
                plant_id=t.plant_id, defect_id=t.id, title=f"{panel.code}: доработка после повторной проверки",
                description=f"Повторная съёмка {mission.code} показала, что признак сохраняется.",
                priority=PRIORITY_FROM_SEVERITY[t.severity], status=TaskStatus.OPEN, created_by=user.id,
            )
            db.add(task)
            db.flush()
            emit(db, "task.created", {"id": task.id, "title": task.title, "priority": task.priority, "status": task.status,
                                      "defect_id": t.id, "panel_code": panel.code, "mission_id": mission.id, "created_at": task.created_at},
                 plant_id=t.plant_id)
        else:
            t.verification_result = "CLEARED"
            t.status = DefectStatus.RESOLVED
        emit(db, "defect.verified", {"id": t.id, "panel_id": panel.id, "panel_code": panel.code, "defect_type": t.defect_type,
                                     "result": t.verification_result, "status": t.status, "mission_id": mission.id,
                                     "mission_code": mission.code}, plant_id=t.plant_id)
    return remaining
