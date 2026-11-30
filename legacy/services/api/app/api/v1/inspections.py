from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession, Paging, require
from app.core.config import get_settings
from app.core.errors import ValidationFailed
from app.core.permissions import Action
from app.models import InspectionImage, User
from app.models.enums import ImageType, InspectionStatus, InspectionType
from app.repositories.records import InspectionFilters, list_inspections
from app.schemas.common import Page
from app.schemas.inspection import (
    DiagnosticRunRead,
    DiagnosticsStatus,
    ImageRead,
    InspectionCreate,
    InspectionDetail,
    InspectionRead,
    InspectionUpdate,
)
from app.schemas.misc import ReportRead
from app.services import diagnostics as diagnostics_service
from app.services import images as image_service
from app.services import inspections as service
from app.services import reports as report_service
from app.services.serializers import image_read, report_read

router = APIRouter(prefix="/inspections", tags=["inspections"])


@router.get("", response_model=Page[InspectionRead])
def get_inspections(
    db: DbSession,
    _: CurrentUser,
    paging: Paging,
    plant_id: int | None = None,
    status_: Annotated[InspectionStatus | None, Query(alias="status")] = None,
    inspection_type: InspectionType | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    search: Annotated[str | None, Query(max_length=100)] = None,
) -> Page[InspectionRead]:
    f = InspectionFilters(plant_id, status_, inspection_type, date_from, date_to, search)
    items, total = list_inspections(db, paging, f)
    return Page(items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post("", response_model=InspectionDetail, status_code=status.HTTP_201_CREATED)
def create_inspection(
    body: InspectionCreate, db: DbSession, user: Annotated[User, Depends(require(Action.INSPECTION_WRITE))]
) -> InspectionDetail:
    inspection = service.create_inspection(db, body, user)
    return service.inspection_detail(db, inspection.id)


@router.get("/{inspection_id}", response_model=InspectionDetail)
def get_inspection(inspection_id: int, db: DbSession, _: CurrentUser) -> InspectionDetail:
    return service.inspection_detail(db, inspection_id)


@router.patch("/{inspection_id}", response_model=InspectionDetail)
def update_inspection(
    inspection_id: int,
    body: InspectionUpdate,
    db: DbSession,
    user: Annotated[User, Depends(require(Action.INSPECTION_WRITE))],
) -> InspectionDetail:
    service.update_inspection(db, inspection_id, body, user)
    return service.inspection_detail(db, inspection_id)


@router.post("/{inspection_id}/start", response_model=InspectionDetail)
def start_inspection(
    inspection_id: int, db: DbSession, user: Annotated[User, Depends(require(Action.INSPECTION_WRITE))]
) -> InspectionDetail:
    service.start_inspection(db, inspection_id, user)
    return service.inspection_detail(db, inspection_id)


@router.post("/{inspection_id}/complete", response_model=InspectionDetail)
def complete_inspection(
    inspection_id: int, db: DbSession, user: Annotated[User, Depends(require(Action.INSPECTION_WRITE))]
) -> InspectionDetail:
    service.complete_inspection(db, inspection_id, user)
    return service.inspection_detail(db, inspection_id)


# --- Images -------------------------------------------------------------------

MAX_FILES_PER_REQUEST = 20


@router.post("/{inspection_id}/images", response_model=list[ImageRead], status_code=status.HTTP_201_CREATED)
async def upload_images(
    inspection_id: int,
    db: DbSession,
    user: Annotated[User, Depends(require(Action.IMAGE_UPLOAD))],
    image_type: Annotated[ImageType, Form()],
    files: Annotated[list[UploadFile], File(description="JPEG, PNG or TIFF images")],
) -> list[ImageRead]:
    if not files:
        raise ValidationFailed("Файлы не переданы")
    if len(files) > MAX_FILES_PER_REQUEST:
        raise ValidationFailed(f"Не более {MAX_FILES_PER_REQUEST} файлов за один запрос")
    inspection = service.get_inspection_or_404(db, inspection_id)
    limit = get_settings().max_upload_size_bytes
    results = []
    for upload in files:
        # Read at most limit+1 bytes so oversized files are rejected without loading everything.
        data = await upload.read(limit + 1)
        image = image_service.upload_image(db, inspection, data, upload.filename, image_type, user)
        results.append(image_read(image))
    return results


@router.get("/{inspection_id}/images", response_model=list[ImageRead])
def list_images(inspection_id: int, db: DbSession, _: CurrentUser) -> list[ImageRead]:
    service.get_inspection_or_404(db, inspection_id)
    images = db.scalars(
        select(InspectionImage).where(InspectionImage.inspection_id == inspection_id).order_by(InspectionImage.id)
    ).all()
    return [image_read(i) for i in images]


# --- Diagnostics ------------------------------------------------------------------


@router.post("/{inspection_id}/diagnostics", response_model=DiagnosticRunRead, status_code=status.HTTP_201_CREATED)
def run_diagnostics(
    inspection_id: int, db: DbSession, user: Annotated[User, Depends(require(Action.DIAGNOSTICS_RUN))]
) -> DiagnosticRunRead:
    run = diagnostics_service.run_diagnostics(db, inspection_id, user)
    return DiagnosticRunRead.model_validate(run)


@router.get("/{inspection_id}/diagnostics", response_model=DiagnosticsStatus)
def get_diagnostics(inspection_id: int, db: DbSession, _: CurrentUser) -> DiagnosticsStatus:
    return diagnostics_service.diagnostics_status(db, inspection_id)


# --- Reports ----------------------------------------------------------------------


@router.post("/{inspection_id}/reports", response_model=ReportRead, status_code=status.HTTP_201_CREATED)
def generate_report(
    inspection_id: int, db: DbSession, user: Annotated[User, Depends(require(Action.REPORT_GENERATE))]
) -> ReportRead:
    return report_read(report_service.generate_report(db, inspection_id, user))
