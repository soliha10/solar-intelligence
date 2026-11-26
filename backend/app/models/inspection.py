from datetime import date, datetime

from sqlalchemy import BigInteger, Date, DateTime, Float, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, str_enum
from app.models.enums import DiagnosticRunStatus, ImageType, InspectionStatus, InspectionType


class Inspection(TimestampMixin, Base):
    __tablename__ = "inspections"

    id: Mapped[int] = mapped_column(primary_key=True)
    plant_id: Mapped[int] = mapped_column(
        ForeignKey("solar_plants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    inspection_type: Mapped[InspectionType] = mapped_column(
        str_enum(InspectionType, "inspection_type"), nullable=False, index=True
    )
    inspection_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    status: Mapped[InspectionStatus] = mapped_column(
        str_enum(InspectionStatus, "inspection_status"),
        nullable=False,
        default=InspectionStatus.PLANNED,
        index=True,
    )
    total_images: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    total_defects: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set when the inspection was produced by a (simulated) drone mission.
    mission_id: Mapped[int | None] = mapped_column(
        ForeignKey("drone_missions.id", ondelete="SET NULL"), unique=True, index=True
    )

    plant = relationship("SolarPlant", back_populates="inspections")
    mission = relationship("DroneMission", back_populates="inspection")
    creator = relationship("User")
    images = relationship(
        "InspectionImage", back_populates="inspection", passive_deletes=True, order_by="InspectionImage.id"
    )


class InspectionImage(Base):
    __tablename__ = "inspection_images"

    id: Mapped[int] = mapped_column(primary_key=True)
    inspection_id: Mapped[int] = mapped_column(
        ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True
    )
    file_name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    original_file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Relative storage key; never exposed through the API.
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)
    image_type: Mapped[ImageType] = mapped_column(str_enum(ImageType, "image_type"), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    file_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    uploaded_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    inspection = relationship("Inspection", back_populates="images")


class DiagnosticRun(Base):
    """One execution of a diagnostics provider over an inspection's images."""

    __tablename__ = "diagnostic_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    inspection_id: Mapped[int] = mapped_column(
        ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True
    )
    provider: Mapped[str] = mapped_column(String(64), nullable=False)
    provider_version: Mapped[str] = mapped_column(String(32), nullable=False)
    is_simulated: Mapped[bool] = mapped_column(nullable=False)
    status: Mapped[DiagnosticRunStatus] = mapped_column(
        str_enum(DiagnosticRunStatus, "diagnostic_run_status"), nullable=False
    )
    images_processed: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    defects_created: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text)
    triggered_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
