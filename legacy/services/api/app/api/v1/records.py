"""Images, defects, maintenance, reports, map, dashboard, activity and reference data routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse, Response

from app.api.deps import CurrentUser, DbSession, Paging, require
from app.core.permissions import PERMISSIONS, Action
from app.core.security import verify_file_signature
from app.core.storage import get_storage
from app.diagnostics import get_diagnostics_provider
from app.diagnostics.catalog import CATALOG
from app.models import User
from app.models.enums import (
    DefectSeverity,
    DefectStatus,
    DefectType,
    DetectionSource,
    EntityType,
    TaskPriority,
    TaskStatus,
)
from app.repositories.records import DefectFilters, TaskFilters, list_defects, list_reports, list_tasks
from app.schemas.common import Page
from app.schemas.defect import DefectCreate, DefectDetail, DefectRead, DefectUpdate
from app.schemas.maintenance import TaskCreate, TaskRead, TaskUpdate
from app.schemas.misc import ActivityRead, DashboardOverview, DefectStatistics, MapDefectFeature, ReportRead, TrendPoint
from app.schemas.twin import MissionDetail
from app.services import activity as activity_service
from app.services import dashboard as dashboard_service
from app.services import defects as defect_service
from app.services import images as image_service
from app.services import maintenance as task_service
from app.services import map as map_service
from app.services import reports as report_service
from app.services.serializers import report_read

# --- Images -------------------------------------------------------------------
images_router = APIRouter(prefix="/images", tags=["images"])


@images_router.delete("/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_image(image_id: int, db: DbSession, user: Annotated[User, Depends(require(Action.IMAGE_UPLOAD))]) -> None:
    image_service.delete_image(db, image_id, user)


@images_router.get("/{image_id}/file", include_in_schema=True)
def image_file(image_id: int, db: DbSession, expires: int, sig: str) -> Response:
    """Serve an image through a short-lived signed URL (issued in ImageRead.url)."""
    if not verify_file_signature(f"image:{image_id}", expires, sig):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Ссылка недействительна или устарела")
    image = image_service.get_image_or_404(db, image_id)
    storage = get_storage()
    path = storage.local_path(image.file_path)
    headers = {"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"}
    if path is not None:
        return FileResponse(path, media_type=image.mime_type, headers=headers)
    return Response(storage.read(image.file_path), media_type=image.mime_type, headers=headers)


# --- Defects -------------------------------------------------------------------
defects_router = APIRouter(prefix="/defects", tags=["defects"])


@defects_router.get("", response_model=Page[DefectRead])
def get_defects(
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    plant_id: int | None = None,
    inspection_id: int | None = None,
    severity: DefectSeverity | None = None,
    defect_type: DefectType | None = None,
    status_: Annotated[DefectStatus | None, Query(alias="status")] = None,
    detection_source: DetectionSource | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[DefectRead]:
    f = DefectFilters(plant_id, inspection_id, severity, defect_type, status_, detection_source, search)
    items, total = list_defects(db, paging, f)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@defects_router.post("", response_model=DefectDetail, status_code=status.HTTP_201_CREATED)
def create_defect(body: DefectCreate, db: DbSession, user: Annotated[User, Depends(require(Action.DEFECT_WRITE))]) -> DefectDetail:
    defect = defect_service.create_manual_defect(db, body, user)
    return defect_service.defect_detail(db, defect.id)


@defects_router.get("/{defect_id}", response_model=DefectDetail)
def get_defect(defect_id: int, db: DbSession, _: CurrentUser) -> DefectDetail:
    return defect_service.defect_detail(db, defect_id)


@defects_router.post("/{defect_id}/reinspect", response_model=MissionDetail, status_code=status.HTTP_201_CREATED)
def reinspect_defect(defect_id: int, db: DbSession, user: Annotated[User, Depends(require(Action.MISSION_RUN))]) -> MissionDetail:
    """Repair control: send the drone over this defect's panel again (before/after comparison)."""
    from app.services import missions as mission_service
    from app.services.repair import reinspect

    mission = reinspect(db, defect_id, user)
    return mission_service.mission_detail(db, mission.id)


@defects_router.patch("/{defect_id}", response_model=DefectDetail)
def update_defect(
    defect_id: int, body: DefectUpdate, db: DbSession, user: Annotated[User, Depends(require(Action.DEFECT_WRITE))]
) -> DefectDetail:
    defect_service.update_defect(db, defect_id, body, user)
    return defect_service.defect_detail(db, defect_id)


# --- Maintenance ----------------------------------------------------------------
maintenance_router = APIRouter(prefix="/maintenance", tags=["maintenance"])


@maintenance_router.get("", response_model=Page[TaskRead])
def get_tasks(
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    plant_id: int | None = None,
    defect_id: int | None = None,
    status_: Annotated[TaskStatus | None, Query(alias="status")] = None,
    priority: TaskPriority | None = None,
    assigned_to: int | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[TaskRead]:
    items, total = list_tasks(db, paging, TaskFilters(plant_id, defect_id, status_, priority, assigned_to, search))
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@maintenance_router.post("", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
def create_task(body: TaskCreate, db: DbSession, user: Annotated[User, Depends(require(Action.TASK_CREATE))]):
    return task_service.create_task(db, body, user)


@maintenance_router.get("/{task_id}", response_model=TaskRead)
def get_task(task_id: int, db: DbSession, _: CurrentUser):
    return task_service.get_task_or_404(db, task_id)


@maintenance_router.patch("/{task_id}", response_model=TaskRead)
def update_task(task_id: int, body: TaskUpdate, db: DbSession, user: CurrentUser):
    # Fine-grained checks (manager vs. assigned specialist) live in the service.
    return task_service.update_task(db, task_id, body, user)


# --- Reports ---------------------------------------------------------------------
reports_router = APIRouter(prefix="/reports", tags=["reports"])


@reports_router.get("", response_model=Page[ReportRead])
def get_reports(
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    plant_id: int | None = None,
    inspection_id: int | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[ReportRead]:
    items, total = list_reports(db, paging, plant_id, inspection_id, search)
    return Page(items=[report_read(r) for r in items], total=total, page=paging.page, page_size=paging.page_size)


@reports_router.get("/{report_id}/download", response_class=Response)
def download_report(report_id: int, db: DbSession, _: CurrentUser) -> Response:
    report = report_service.get_report_or_404(db, report_id)
    data = get_storage().read(report.file_path)
    return Response(
        data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{report.report_number}.pdf"'},
    )


# --- Map ----------------------------------------------------------------------------
map_router = APIRouter(prefix="/map", tags=["map"])


@map_router.get("/defects", response_model=list[MapDefectFeature])
def map_defects(
    db: DbSession,
    _: CurrentUser,
    plant_id: int | None = None,
    inspection_id: int | None = None,
    severity: DefectSeverity | None = None,
    defect_type: DefectType | None = None,
    status_: Annotated[DefectStatus | None, Query(alias="status")] = None,
) -> list[MapDefectFeature]:
    return map_service.map_defects(db, DefectFilters(plant_id, inspection_id, severity, defect_type, status_))


# --- Dashboard ------------------------------------------------------------------------
dashboard_router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@dashboard_router.get("/overview", response_model=DashboardOverview)
def overview(db: DbSession, _: CurrentUser) -> DashboardOverview:
    return dashboard_service.overview(db)


@dashboard_router.get("/inspection-trends", response_model=list[TrendPoint])
def trends(db: DbSession, _: CurrentUser, months: Annotated[int, Query(ge=1, le=36)] = 12) -> list[TrendPoint]:
    return dashboard_service.inspection_trends(db, months)


@dashboard_router.get("/defect-statistics", response_model=DefectStatistics)
def statistics(db: DbSession, _: CurrentUser, plant_id: int | None = None) -> DefectStatistics:
    return dashboard_service.defect_statistics(db, plant_id)


# --- Activity ---------------------------------------------------------------------------
activity_router = APIRouter(prefix="/activity", tags=["activity"])


@activity_router.get("", response_model=list[ActivityRead])
def activity(
    db: DbSession,
    _: CurrentUser,
    entity_type: EntityType | None = None,
    entity_id: int | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 20,
):
    return activity_service.list_activity(db, entity_type, entity_id, limit)


# --- Reference data -----------------------------------------------------------------------
meta_router = APIRouter(prefix="/meta", tags=["meta"])


@meta_router.get("")
def meta(_: CurrentUser) -> dict:
    provider = get_diagnostics_provider()
    return {
        "defect_categories": [
            {"value": k.value, "label": v.label, "modality": v.modality.value} for k, v in CATALOG.items()
        ],
        "diagnostics_provider": {
            "name": provider.name,
            "version": provider.version,
            "is_simulated": provider.is_simulated,
            "disclaimer": provider.disclaimer(),
        },
        "permissions": {a.value: sorted(r.value for r in roles) for a, roles in PERMISSIONS.items()},
    }
