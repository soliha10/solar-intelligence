"""SCADA integration (event-driven inspection, concept module 5).

SCADA telemetry is SIMULATED by services/mock. When an inverter's output drops against the
expected solar curve, the mock posts an anomaly here; the API plans a drone mission over the rows
fed by that inverter, and the drone simulator receives it as ``mission.assigned``.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import DbSession, require
from app.core.errors import ConflictError, ValidationFailed
from app.core.permissions import Action
from app.models import DroneMission, SolarPlant, User
from app.schemas.twin import MissionCreate, MissionDetail
from app.services import missions as mission_service
from app.services.plants import get_plant_or_404
from app.twin import geometry
from app.websocket.events import emit

router = APIRouter(prefix="/scada", tags=["scada"])


class ScadaAnomaly(BaseModel):
    plant_id: int
    inverter: str = Field(..., pattern=r"^INV-[A-Z]$", description="Inverter code; INV-C feeds row C")
    expected_kw: float = Field(..., gt=0)
    actual_kw: float = Field(..., ge=0)
    observed_at: str


class ScadaAnomalyResult(BaseModel):
    drop_pct: float
    mission: MissionDetail


@router.post("/anomaly", response_model=ScadaAnomalyResult, status_code=status.HTTP_201_CREATED)
def scada_anomaly(body: ScadaAnomaly, db: DbSession, user: Annotated[User, Depends(require(Action.MISSION_RUN))]) -> ScadaAnomalyResult:
    plant = get_plant_or_404(db, body.plant_id)
    drop, mission = report_anomaly(db, plant, body.inverter, body.expected_kw, body.actual_kw, body.observed_at, user)
    return ScadaAnomalyResult(drop_pct=drop, mission=mission_service.mission_detail(db, mission.id))


def report_anomaly(
    db: Session, plant: SolarPlant, inverter: str, expected_kw: float, actual_kw: float, observed_at: str, user: User,
    *, notify_drone_sim: bool = True,
) -> tuple[float, DroneMission]:
    """Validate an inverter drop and plan an inspection of the rows that inverter feeds."""
    row = inverter[-1]
    if row not in geometry.ROW_LABELS[: plant.layout_rows]:
        raise ValidationFailed(f"{inverter} не питает ни один ряд этой СЭС")
    drop = round((1 - actual_kw / expected_kw) * 100, 1)
    if drop < MIN_DROP_PCT:
        raise ValidationFailed(f"Падение {drop}% ниже порога инспекции {MIN_DROP_PCT}%")
    active = mission_service.active_mission(db, plant.id)
    if active is not None:
        raise ConflictError(f"Миссия {active.code} уже выполняется на этой СЭС")
    data = {"plant_id": plant.id, "inverter": inverter, "expected_kw": expected_kw, "actual_kw": actual_kw, "observed_at": observed_at}
    emit(db, "scada.anomaly", {**data, "drop_pct": drop, "rows": [row]}, plant_id=plant.id)
    mission = mission_service.create_mission(db, MissionCreate(plant_id=plant.id, rows=[row]), user, notify_drone_sim=notify_drone_sim)
    return drop, mission


MIN_DROP_PCT = 8.0
