from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.api.deps import CurrentUser, DbSession, Paging, require
from app.core.permissions import Action
from app.models import User
from app.models.enums import DefectSeverity, DefectStatus, DefectType, DetectionSource, PlantStatus
from app.repositories.plants import list_plants
from app.repositories.records import DefectFilters, list_defects
from app.schemas.common import Page
from app.schemas.defect import DefectRead
from app.schemas.misc import PlantMap
from app.schemas.plant import PlantCreate, PlantDetail, PlantListItem, PlantUpdate
from app.services import map as map_service
from app.services import plants as service

router = APIRouter(prefix="/plants", tags=["plants"])


@router.get("", response_model=Page[PlantListItem])
def get_plants(
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    search: Annotated[str | None, Query(max_length=100)] = None,
    status_: Annotated[PlantStatus | None, Query(alias="status")] = None,
) -> Page[PlantListItem]:
    rows, total = list_plants(db, paging, search, status_)
    return Page(items=[service.plant_list_item(r) for r in rows], total=total, page=paging.page, page_size=paging.page_size)


@router.post("", response_model=PlantDetail, status_code=status.HTTP_201_CREATED)
def create_plant(body: PlantCreate, db: DbSession, user: Annotated[User, Depends(require(Action.PLANT_WRITE))]) -> PlantDetail:
    plant = service.create_plant(db, body, user)
    return service.plant_detail(db, plant.id)


@router.get("/{plant_id}", response_model=PlantDetail)
def get_plant(plant_id: int, db: DbSession, _: CurrentUser) -> PlantDetail:
    return service.plant_detail(db, plant_id)


@router.patch("/{plant_id}", response_model=PlantDetail)
def update_plant(
    plant_id: int, body: PlantUpdate, db: DbSession, user: Annotated[User, Depends(require(Action.PLANT_WRITE))]
) -> PlantDetail:
    service.update_plant(db, plant_id, body, user)
    return service.plant_detail(db, plant_id)


@router.delete("/{plant_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plant(plant_id: int, db: DbSession, user: Annotated[User, Depends(require(Action.PLANT_DELETE))]) -> None:
    service.delete_plant(db, plant_id, user)


@router.get("/{plant_id}/defects", response_model=Page[DefectRead])
def plant_defects(
    plant_id: int,
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    severity: DefectSeverity | None = None,
    defect_type: DefectType | None = None,
    status_: Annotated[DefectStatus | None, Query(alias="status")] = None,
    detection_source: DetectionSource | None = None,
    inspection_id: int | None = None,
) -> Page[DefectRead]:
    service.get_plant_or_404(db, plant_id)
    f = DefectFilters(plant_id, inspection_id, severity, defect_type, status_, detection_source)
    items, total = list_defects(db, paging, f)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.get("/{plant_id}/map", response_model=PlantMap)
def plant_map(
    plant_id: int,
    db: DbSession,
    _: CurrentUser,
    severity: DefectSeverity | None = None,
    defect_type: DefectType | None = None,
    inspection_id: int | None = None,
) -> PlantMap:
    f = DefectFilters(inspection_id=inspection_id, severity=severity, defect_type=defect_type)
    return map_service.plant_map(db, plant_id, f)
