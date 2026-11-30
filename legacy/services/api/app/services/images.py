"""Image upload validation, metadata extraction and storage."""

import hashlib
import io
import uuid
from datetime import UTC, datetime

from PIL import ExifTags, Image, UnidentifiedImageError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, ValidationFailed
from app.core.i18n import IMAGE_TYPE, INSPECTION_STATUS, INSPECTION_TYPE, label, quoted
from app.core.storage import get_storage
from app.models import Inspection, InspectionImage, User
from app.models.enums import EntityType, ImageType, InspectionStatus, InspectionType
from app.services.activity import log_activity

# Detected from file content, never from the client-provided extension or MIME type.
ALLOWED_FORMATS: dict[str, tuple[str, str]] = {
    "JPEG": ("image/jpeg", "jpg"),
    "PNG": ("image/png", "png"),
    "TIFF": ("image/tiff", "tif"),
}
MAGIC_PREFIXES = (b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"II*\x00", b"MM\x00*")
MAX_PIXELS = 80_000_000

UPLOADABLE_STATUSES = (InspectionStatus.PLANNED, InspectionStatus.IN_PROGRESS, InspectionStatus.FAILED)

ALLOWED_TYPES_FOR_INSPECTION: dict[InspectionType, set[ImageType]] = {
    InspectionType.RGB: {ImageType.RGB},
    InspectionType.THERMAL: {ImageType.THERMAL},
    InspectionType.RGB_AND_THERMAL: {ImageType.RGB, ImageType.THERMAL},
}


def _gps_to_decimal(values, ref) -> float | None:
    try:
        d, m, s = (float(v) for v in values)
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    decimal = d + m / 60 + s / 3600
    return -decimal if ref in ("S", "W") else decimal


def extract_metadata(img: Image.Image) -> dict:
    meta: dict = {"latitude": None, "longitude": None, "captured_at": None}
    try:
        exif = img.getexif()
    except Exception:  # noqa: BLE001 - malformed EXIF must not break uploads
        return meta
    if not exif:
        return meta
    raw_dt = exif.get_ifd(ExifTags.IFD.Exif).get(ExifTags.Base.DateTimeOriginal) or exif.get(ExifTags.Base.DateTime)
    if isinstance(raw_dt, str):
        try:
            meta["captured_at"] = datetime.strptime(raw_dt.strip(), "%Y:%m:%d %H:%M:%S").replace(tzinfo=UTC)
        except ValueError:
            pass
    gps = exif.get_ifd(ExifTags.IFD.GPSInfo)
    if gps:
        lat = _gps_to_decimal(gps.get(2), gps.get(1))
        lon = _gps_to_decimal(gps.get(4), gps.get(3))
        if lat is not None and lon is not None and -90 <= lat <= 90 and -180 <= lon <= 180:
            meta["latitude"], meta["longitude"] = round(lat, 7), round(lon, 7)
    return meta


def validate_image_bytes(data: bytes) -> tuple[str, str, int, int, dict]:
    """Return (mime_type, extension, width, height, metadata) or raise ValidationFailed."""
    if not data:
        raise ValidationFailed("Файл пуст")
    if len(data) > get_settings().max_upload_size_bytes:
        raise ValidationFailed(f"Файл превышает лимит {get_settings().max_upload_size_mb} МБ")
    if not data.startswith(MAGIC_PREFIXES):
        raise ValidationFailed("Неподдерживаемый тип файла. Допустимы: JPEG, PNG, TIFF")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(data)) as img:
            fmt = img.format or ""
            if fmt not in ALLOWED_FORMATS:
                raise ValidationFailed("Неподдерживаемый формат изображения. Допустимы: JPEG, PNG, TIFF")
            width, height = img.size
            if width * height > MAX_PIXELS:
                raise ValidationFailed("Слишком большое разрешение изображения")
            meta = extract_metadata(img)
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError):
        raise ValidationFailed("Файл не является корректным изображением") from None
    mime, ext = ALLOWED_FORMATS[fmt]
    return mime, ext, width, height, meta


def _sanitize_name(name: str | None) -> str:
    base = (name or "image").replace("\\", "/").split("/")[-1]
    cleaned = "".join(ch for ch in base if ch.isprintable() and ch not in '<>:"|?*').strip()
    return (cleaned or "image")[:200]


def upload_image(
    db: Session, inspection: Inspection, data: bytes, original_name: str | None, image_type: ImageType, user: User
) -> InspectionImage:
    if inspection.status not in UPLOADABLE_STATUSES:
        raise ConflictError(f"Нельзя загружать изображения, пока инспекция в статусе {quoted(INSPECTION_STATUS, inspection.status)}")
    if image_type not in ALLOWED_TYPES_FOR_INSPECTION[inspection.inspection_type]:
        raise ValidationFailed(
            f"{label(IMAGE_TYPE, image_type)}-изображения недопустимы для инспекции типа {quoted(INSPECTION_TYPE, inspection.inspection_type)}"
        )
    mime, ext, width, height, meta = validate_image_bytes(data)

    file_name = f"{uuid.uuid4().hex}.{ext}"
    key = f"inspections/{inspection.id}/{file_name}"
    storage = get_storage()
    storage.save(key, data)

    image = InspectionImage(
        inspection_id=inspection.id,
        file_name=file_name,
        original_file_name=_sanitize_name(original_name),
        file_path=key,
        image_type=image_type,
        mime_type=mime,
        file_size=len(data),
        width=width,
        height=height,
        sha256=hashlib.sha256(data).hexdigest(),
        uploaded_by=user.id,
        **meta,
    )
    try:
        db.add(image)
        if inspection.status is InspectionStatus.PLANNED:
            # First upload means the field work has started.
            inspection.status = InspectionStatus.IN_PROGRESS
        db.flush()
        refresh_image_count(db, inspection)
        log_activity(
            db, user, EntityType.IMAGE, image.id, "uploaded",
            {"inspection_id": inspection.id, "image_type": image_type.value, "file": image.original_file_name},
        )
        db.commit()
    except Exception:
        db.rollback()
        storage.delete(key)
        raise
    return image


def refresh_image_count(db: Session, inspection: Inspection) -> None:
    inspection.total_images = db.scalar(
        select(func.count(InspectionImage.id)).where(InspectionImage.inspection_id == inspection.id)
    ) or 0


def get_image_or_404(db: Session, image_id: int) -> InspectionImage:
    image = db.get(InspectionImage, image_id)
    if image is None:
        raise NotFoundError("Image")
    return image


def delete_image(db: Session, image_id: int, user: User) -> None:
    image = get_image_or_404(db, image_id)
    inspection = image.inspection
    if inspection.status in (InspectionStatus.PROCESSING, InspectionStatus.COMPLETED):
        raise ConflictError("Изображения обработанной инспекции хранятся как часть её записи и не удаляются")
    key = image.file_path
    db.delete(image)
    db.flush()
    refresh_image_count(db, inspection)
    log_activity(db, user, EntityType.IMAGE, image_id, "deleted", {"inspection_id": inspection.id})
    db.commit()
    get_storage().delete(key)
