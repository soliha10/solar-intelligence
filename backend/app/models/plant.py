from datetime import date

from geoalchemy2 import Geometry
from sqlalchemy import Boolean, CheckConstraint, Date, Float, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, str_enum
from app.models.enums import PlantStatus


class SolarPlant(TimestampMixin, Base):
    __tablename__ = "solar_plants"
    __table_args__ = (
        CheckConstraint("latitude BETWEEN -90 AND 90", name="latitude_range"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="longitude_range"),
        CheckConstraint("installed_capacity_mw >= 0", name="capacity_non_negative"),
        CheckConstraint("panel_count >= 0", name="panel_count_non_negative"),
        CheckConstraint("layout_rows BETWEEN 1 AND 26", name="layout_rows_range"),
        CheckConstraint("layout_panels_per_row BETWEEN 1 AND 40", name="layout_cols_range"),
        CheckConstraint("sim_defect_rate BETWEEN 0 AND 1", name="sim_defect_rate_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    description: Mapped[str | None] = mapped_column(Text)
    location_name: Mapped[str] = mapped_column(String(200), nullable=False)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    # PostGIS point kept in sync with latitude/longitude by the service layer.
    location = mapped_column(Geometry("POINT", srid=4326, spatial_index=True), nullable=False)
    # Optional site boundary; only set when a real site outline is provided.
    boundary = mapped_column(Geometry("POLYGON", srid=4326, spatial_index=True), nullable=True)
    installed_capacity_mw: Mapped[float] = mapped_column(Numeric(10, 3), nullable=False)
    panel_count: Mapped[int] = mapped_column(Integer, nullable=False)
    panel_manufacturer: Mapped[str | None] = mapped_column(String(160))
    commissioning_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[PlantStatus] = mapped_column(
        str_enum(PlantStatus, "plant_status"), nullable=False, default=PlantStatus.OPERATIONAL, index=True
    )
    # Marks records created by the demo seed script so the UI can label them.
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # Digital twin layout (docs/SIMULATION_SPEC.md §1) and simulated-condition generator settings.
    layout_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=6, server_default="6")
    layout_panels_per_row: Mapped[int] = mapped_column(Integer, nullable=False, default=12, server_default="12")
    sim_seed: Mapped[int] = mapped_column(Integer, nullable=False, default=42, server_default="42")
    sim_defect_rate: Mapped[float] = mapped_column(Float, nullable=False, default=0.18, server_default="0.18")

    inspections = relationship("Inspection", back_populates="plant", passive_deletes=True)
