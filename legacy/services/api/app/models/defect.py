from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import CheckConstraint, DateTime, Float, ForeignKey, Index, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, str_enum
from app.models.enums import DefectSeverity, DefectStatus, DefectType, DetectionSource, ImageType


class Defect(TimestampMixin, Base):
    __tablename__ = "defects"
    __table_args__ = (
        CheckConstraint(
            "confidence_score IS NULL OR (confidence_score >= 0 AND confidence_score <= 1)",
            name="confidence_range",
        ),
        CheckConstraint(
            "(latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL)",
            name="coordinates_pair",
        ),
        # One record per inspection, panel and defect class (prevents duplicates on re-processing).
        Index(
            "uq_defects_inspection_panel_type",
            "inspection_id",
            "panel_id",
            "defect_type",
            unique=True,
            postgresql_where=text("panel_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    inspection_id: Mapped[int] = mapped_column(
        ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True
    )
    plant_id: Mapped[int] = mapped_column(
        ForeignKey("solar_plants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    image_id: Mapped[int | None] = mapped_column(
        ForeignKey("inspection_images.id", ondelete="SET NULL"), index=True
    )
    defect_type: Mapped[DefectType] = mapped_column(
        str_enum(DefectType, "defect_type"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    severity: Mapped[DefectSeverity] = mapped_column(
        str_enum(DefectSeverity, "defect_severity"), nullable=False, index=True
    )
    # NULL for DEMO results: there is no model, so there is no real confidence.
    confidence_score: Mapped[float | None] = mapped_column(Float)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    location = mapped_column(Geometry("POINT", srid=4326, spatial_index=True), nullable=True)
    panel_identifier: Mapped[str | None] = mapped_column(String(64))
    # Pixel coordinates within the source image: {"x", "y", "width", "height"}.
    bounding_box: Mapped[dict | None] = mapped_column(JSONB)
    recommendation: Mapped[str | None] = mapped_column(Text)
    detection_source: Mapped[DetectionSource] = mapped_column(
        str_enum(DetectionSource, "detection_source"), nullable=False, index=True
    )
    status: Mapped[DefectStatus] = mapped_column(
        str_enum(DefectStatus, "defect_status"), nullable=False, default=DefectStatus.OPEN, index=True
    )
    diagnostic_run_id: Mapped[int | None] = mapped_column(
        ForeignKey("diagnostic_runs.id", ondelete="SET NULL"), index=True
    )
    # Digital twin links (mission-based inspections).
    panel_id: Mapped[int | None] = mapped_column(ForeignKey("solar_panels.id", ondelete="SET NULL"), index=True)
    captured_image_id: Mapped[int | None] = mapped_column(ForeignKey("captured_images.id", ondelete="SET NULL"))
    ai_model_id: Mapped[int | None] = mapped_column(ForeignKey("ai_models.id", ondelete="SET NULL"))
    image_type: Mapped[ImageType | None] = mapped_column(str_enum(ImageType, "defect_image_type"))
    # Position of the detection on the panel surface (0..1, spec §1), used for 3D markers.
    panel_u: Mapped[float | None] = mapped_column(Float)
    panel_v: Mapped[float | None] = mapped_column(Float)
    # Repair control: the re-inspection that checked this defect after the work order was done.
    verification_mission_id: Mapped[int | None] = mapped_column(ForeignKey("drone_missions.id", ondelete="SET NULL"))
    verification_capture_id: Mapped[int | None] = mapped_column(ForeignKey("captured_images.id", ondelete="SET NULL"))
    verification_result: Mapped[str | None] = mapped_column(String(16))  # CLEARED | PERSISTS
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    inspection = relationship("Inspection")
    plant = relationship("SolarPlant")
    image = relationship("InspectionImage")
    tasks = relationship("MaintenanceTask", back_populates="defect", order_by="MaintenanceTask.id")
    panel = relationship("SolarPanel")
    captured_image = relationship("CapturedImage", foreign_keys=[captured_image_id])
