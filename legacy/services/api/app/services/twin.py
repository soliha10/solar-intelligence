"""Digital twin: panel generation, panel condition, serialisation."""

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, NotFoundError
from app.models import Defect, Drone, DroneMission, Inspection, SolarPanel, SolarPlant
from app.models.enums import DefectSeverity, DefectStatus, MissionStatus, PanelCondition, PanelInspectionStatus
from app.schemas.twin import PanelDefectRead, PanelDetail, PanelHistoryItem, PanelRead
from app.twin import geometry
from app.twin.simulation import simulated_condition

OPEN_DEFECTS = (DefectStatus.OPEN, DefectStatus.UNDER_REVIEW, DefectStatus.IN_REPAIR)
SEVERITY_RANK = {DefectSeverity.LOW: 1, DefectSeverity.MEDIUM: 2, DefectSeverity.HIGH: 3, DefectSeverity.CRITICAL: 4}
ACTIVE_MISSION = (MissionStatus.RUNNING, MissionStatus.PAUSED, MissionStatus.RETURNING)


def generate_panels(db: Session, plant: SolarPlant) -> int:
    """(Re)create the panel grid of a plant from its layout. Refused once missions exist."""
    if db.scalar(select(func.count(DroneMission.id)).where(DroneMission.plant_id == plant.id)):
        raise ConflictError("Схему цифрового двойника нельзя изменить после выполнения миссий на этой СЭС")
    db.execute(delete(SolarPanel).where(SolarPanel.plant_id == plant.id))
    rows, cols = plant.layout_rows, plant.layout_panels_per_row
    for r in range(rows):
        for c in range(cols):
            code = geometry.panel_code(r, c)
            x, y, z = geometry.panel_position(r, c, rows, cols)
            lat, lon = geometry.offset_to_latlon(plant.latitude, plant.longitude, x, z)
            db.add(
                SolarPanel(
                    plant_id=plant.id,
                    code=code,
                    row_label=geometry.ROW_LABELS[r],
                    row_index=r,
                    col_index=c,
                    pos_x=x,
                    pos_y=y,
                    pos_z=z,
                    location=f"SRID=4326;POINT({lon} {lat})",
                    sim_condition=simulated_condition(plant.sim_seed, code, plant.sim_defect_rate),
                )
            )
    ensure_drone(db, plant)
    return rows * cols


def ensure_drone(db: Session, plant: SolarPlant) -> Drone:
    drone = db.scalar(select(Drone).where(Drone.plant_id == plant.id).order_by(Drone.id).limit(1))
    if drone is None:
        db.flush()
        drone = Drone(
            plant_id=plant.id,
            name=f"M4TD-{plant.id:02d}",
            model="DJI Matrice 4TD + DJI Dock 3 (симуляция)",
            serial_number=f"SIM-{plant.id:04d}-01",
            is_simulated=True,
        )
        db.add(drone)
        db.flush()
    return drone


def open_defect_counts(db: Session, plant_id: int) -> dict[int, int]:
    rows = db.execute(
        select(Defect.panel_id, func.count(Defect.id))
        .where(Defect.plant_id == plant_id, Defect.panel_id.is_not(None), Defect.status.in_(OPEN_DEFECTS))
        .group_by(Defect.panel_id)
    ).all()
    return dict(rows)


def panel_read(panel: SolarPanel, open_defects: int = 0) -> PanelRead:
    return PanelRead(
        id=panel.id,
        code=panel.code,
        row_label=panel.row_label,
        row_index=panel.row_index,
        col_index=panel.col_index,
        position=(panel.pos_x, panel.pos_y, panel.pos_z),
        inspection_status=panel.inspection_status,
        condition=panel.condition,
        last_inspected_at=panel.last_inspected_at,
        open_defects=open_defects,
        sim_condition=panel.sim_condition or {"defects": []},
    )


def panel_read_fresh(db: Session, panel: SolarPanel) -> PanelRead:
    count = db.scalar(
        select(func.count(Defect.id)).where(Defect.panel_id == panel.id, Defect.status.in_(OPEN_DEFECTS))
    )
    return panel_read(panel, count or 0)


def list_panels(db: Session, plant_id: int) -> list[PanelRead]:
    panels = db.scalars(
        select(SolarPanel).where(SolarPanel.plant_id == plant_id).order_by(SolarPanel.row_index, SolarPanel.col_index)
    ).all()
    counts = open_defect_counts(db, plant_id)
    return [panel_read(p, counts.get(p.id, 0)) for p in panels]


def get_panel_or_404(db: Session, panel_id: int) -> SolarPanel:
    panel = db.get(SolarPanel, panel_id)
    if panel is None:
        raise NotFoundError("Panel")
    return panel


def condition_from(severities: list[DefectSeverity]) -> PanelCondition:
    if not severities:
        return PanelCondition.NORMAL
    worst = max(severities, key=lambda s: SEVERITY_RANK[s])
    return PanelCondition(worst.value)


def recompute_condition(db: Session, panel: SolarPanel) -> None:
    """Panel condition = worst open defect; NORMAL once inspected with no open defects."""
    if panel.inspection_status is PanelInspectionStatus.NOT_INSPECTED:
        return
    severities = db.scalars(
        select(Defect.severity).where(Defect.panel_id == panel.id, Defect.status.in_(OPEN_DEFECTS))
    ).all()
    panel.condition = condition_from(list(severities))


def twin_defects(db: Session, plant_id: int) -> list:
    from app.schemas.twin import TwinDefect

    rows = db.execute(
        select(Defect, Inspection.mission_id)
        .join(Inspection, Inspection.id == Defect.inspection_id)
        .where(Defect.plant_id == plant_id, Defect.panel_id.is_not(None), Defect.status != DefectStatus.FALSE_POSITIVE)
        .order_by(Defect.id)
    ).all()
    out = []
    for d, mission_id in rows:
        item = TwinDefect.model_validate(d)
        item.mission_id = mission_id
        out.append(item)
    return out


def panel_detail(db: Session, panel_id: int) -> PanelDetail:
    panel = get_panel_or_404(db, panel_id)
    defects = db.execute(
        select(Defect, Inspection.mission_id)
        .join(Inspection, Inspection.id == Defect.inspection_id)
        .where(Defect.panel_id == panel.id)
        .order_by(Defect.created_at.desc())
    ).all()
    defect_reads = []
    by_inspection: dict[int, list[DefectSeverity]] = {}
    for d, mission_id in defects:
        item = PanelDefectRead.model_validate(d)
        item.mission_id = mission_id
        defect_reads.append(item)
        by_inspection.setdefault(d.inspection_id, []).append(d.severity)

    from app.models import CapturedImage  # local import avoids a cycle at module load

    inspected = db.execute(
        select(CapturedImage.inspection_id, Inspection.mission_id, func.max(CapturedImage.created_at))
        .join(Inspection, Inspection.id == CapturedImage.inspection_id)
        .where(CapturedImage.panel_id == panel.id, CapturedImage.status == "PROCESSED")
        .group_by(CapturedImage.inspection_id, Inspection.mission_id)
        .order_by(func.max(CapturedImage.created_at).desc())
    ).all()
    history = [
        PanelHistoryItem(
            inspection_id=insp_id,
            mission_id=mission_id,
            inspected_at=ts,
            condition=condition_from(by_inspection.get(insp_id, [])),
        )
        for insp_id, mission_id, ts in inspected
    ]
    base = panel_read_fresh(db, panel)
    return PanelDetail(**base.model_dump(), plant_id=panel.plant_id, defects=defect_reads, history=history)


def refresh_panel(db: Session, panel_id: int | None) -> None:
    """Recompute a panel's condition after defect changes and notify the twin."""
    if panel_id is None:
        return
    from app.websocket.events import emit  # local import avoids a cycle

    panel = db.get(SolarPanel, panel_id)
    if panel is None:
        return
    db.flush()
    recompute_condition(db, panel)
    db.flush()
    emit(db, "panel.updated", panel_read_fresh(db, panel), plant_id=panel.plant_id)
