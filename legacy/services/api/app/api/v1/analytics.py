"""Energy analytics, SCADA series and O&M crews built from the DEMO fixtures (services/mock)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUser, DbSession, require
from app.core.permissions import Action
from app.demo import analytics, fixtures
from app.demo import scenario as demo_scenario
from app.models import User
from app.services.plants import get_plant_or_404

router = APIRouter(prefix="/analytics", tags=["analytics"])
scada_router = APIRouter(prefix="/scada", tags=["scada"])
crews_router = APIRouter(prefix="/crews", tags=["maintenance"])
scenario_router = APIRouter(prefix="/demo/scenario", tags=["demo"])


@router.get("/portfolio")
def portfolio(db: DbSession, _: CurrentUser) -> dict[str, Any]:
    return analytics.portfolio(db)


@router.get("/plants/{plant_id}")
def plant(plant_id: int, db: DbSession, _: CurrentUser) -> dict[str, Any]:
    return analytics.plant_analytics(get_plant_or_404(db, plant_id))


@scada_router.get("/series")
def scada_series(
    db: DbSession, _: CurrentUser, plant_id: int, day: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}-\d{2}$")] = None
) -> dict[str, Any]:
    return analytics.scada_series(get_plant_or_404(db, plant_id), day)


@crews_router.get("")
def crews(_: CurrentUser) -> list[dict[str, Any]]:
    return fixtures.catalog()["crews"]


@scenario_router.post("", status_code=202)
def start_scenario(db: DbSession, user: Annotated[User, Depends(require(Action.TASK_MANAGE))]) -> dict[str, Any]:
    return demo_scenario.start(db, user)


@scenario_router.get("")
def scenario_status(_: CurrentUser) -> dict[str, Any]:
    return demo_scenario.status()
