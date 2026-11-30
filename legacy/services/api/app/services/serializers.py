"""Convert ORM objects into API schemas where computed fields are needed."""

from app.core.config import get_settings
from app.core.security import sign_file_resource
from app.models import InspectionImage, InspectionReport
from app.schemas.inspection import ImageRead
from app.schemas.misc import ReportRead


def signed_image_url(image_id: int) -> str:
    expires, sig = sign_file_resource(f"image:{image_id}")
    return f"{get_settings().api_prefix}/images/{image_id}/file?expires={expires}&sig={sig}"


def image_read(image: InspectionImage) -> ImageRead:
    return ImageRead.model_validate(
        {
            "id": image.id,
            "inspection_id": image.inspection_id,
            "original_file_name": image.original_file_name,
            "image_type": image.image_type,
            "mime_type": image.mime_type,
            "file_size": image.file_size,
            "width": image.width,
            "height": image.height,
            "latitude": image.latitude,
            "longitude": image.longitude,
            "captured_at": image.captured_at,
            "uploaded_at": image.uploaded_at,
            "url": signed_image_url(image.id),
        }
    )


def report_read(report: InspectionReport) -> ReportRead:
    return ReportRead.model_validate(
        {
            "id": report.id,
            "inspection_id": report.inspection_id,
            "inspection": report.inspection,
            "plant_name": report.inspection.plant.name,
            "report_number": report.report_number,
            "file_size": report.file_size,
            "defect_count": report.defect_count,
            "contains_simulated_results": report.contains_simulated_results,
            "generated_at": report.generated_at,
            "generator": report.generator,
        }
    )
