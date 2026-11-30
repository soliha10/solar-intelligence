"""Digital twin, simulated drone missions, captured images, AI models and system events."""

from datetime import datetime

from geoalchemy2 import Geometry
from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, str_enum
from app.models.enums import (
    CaptureStatus,
    DroneStatus,
    ImageType,
    MissionStatus,
    PanelCondition,
    PanelInspectionStatus,
    WaypointKind,
    WaypointStatus,
)


class Role(Base):
    __tablename__ = "roles"

    code: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)


class SolarPanel(TimestampMixin, Base):
    __tablename__ = "solar_panels"
    __table_args__ = (
        UniqueConstraint("plant_id", "code", name="uq_solar_panels_plant_code"),
        UniqueConstraint("plant_id", "row_index", "col_index", name="uq_solar_panels_plant_grid"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    plant_id: Mapped[int] = mapped_column(ForeignKey("solar_plants.id", ondelete="CASCADE"), nullable=False, index=True)
    code: Mapped[str] = mapped_column(String(32), nullable=False)
    row_label: Mapped[str] = mapped_column(String(2), nullable=False)
    row_index: Mapped[int] = mapped_column(Integer, nullable=False)
    col_index: Mapped[int] = mapped_column(Integer, nullable=False)
    # Scene coordinates in metres (docs/SIMULATION_SPEC.md §1).
    pos_x: Mapped[float] = mapped_column(Float, nullable=False)
    pos_y: Mapped[float] = mapped_column(Float, nullable=False)
    pos_z: Mapped[float] = mapped_column(Float, nullable=False)
    # Approximate geographic position (plant origin + metric offset).
    location = mapped_column(Geometry("POINT", srid=4326, spatial_index=True), nullable=True)
    inspection_status: Mapped[PanelInspectionStatus] = mapped_column(
        str_enum(PanelInspectionStatus, "panel_inspection_status"),
        nullable=False,
        default=PanelInspectionStatus.NOT_INSPECTED,
    )
    condition: Mapped[PanelCondition] = mapped_column(
        str_enum(PanelCondition, "panel_condition"), nullable=False, default=PanelCondition.NOT_INSPECTED, index=True
    )
    last_inspected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Simulated ground truth used only to render the synthetic scene. Never sent to the AI model.
    sim_condition: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)

    plant = relationship("SolarPlant")


class Drone(TimestampMixin, Base):
    __tablename__ = "drones"

    id: Mapped[int] = mapped_column(primary_key=True)
    plant_id: Mapped[int | None] = mapped_column(ForeignKey("solar_plants.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    serial_number: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    status: Mapped[DroneStatus] = mapped_column(str_enum(DroneStatus, "drone_status"), nullable=False, default=DroneStatus.IDLE)


class DroneMission(TimestampMixin, Base):
    __tablename__ = "drone_missions"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str | None] = mapped_column(String(32), unique=True)
    plant_id: Mapped[int] = mapped_column(ForeignKey("solar_plants.id", ondelete="CASCADE"), nullable=False, index=True)
    drone_id: Mapped[int] = mapped_column(ForeignKey("drones.id", ondelete="RESTRICT"), nullable=False, index=True)
    status: Mapped[MissionStatus] = mapped_column(
        str_enum(MissionStatus, "mission_status"), nullable=False, default=MissionStatus.PLANNED, index=True
    )
    rows: Mapped[list] = mapped_column(JSONB, nullable=False)
    altitude: Mapped[float] = mapped_column(Float, nullable=False)
    speed: Mapped[float] = mapped_column(Float, nullable=False)
    total_panels: Mapped[int] = mapped_column(Integer, nullable=False)
    scanned_panels: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    defects_found: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    current_waypoint_seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    telemetry: Mapped[dict | None] = mapped_column(JSONB)
    # INSPECTION (rows) or REINSPECTION (repair control: only the panels of target_defect_ids).
    purpose: Mapped[str] = mapped_column(String(16), nullable=False, default="INSPECTION", server_default="INSPECTION")
    target_defect_ids: Mapped[list | None] = mapped_column(JSONB)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    plant = relationship("SolarPlant")
    drone = relationship("Drone")
    creator = relationship("User")
    waypoints = relationship(
        "MissionWaypoint", back_populates="mission", order_by="MissionWaypoint.seq", passive_deletes=True
    )
    inspection = relationship("Inspection", back_populates="mission", uselist=False)


class MissionWaypoint(Base):
    __tablename__ = "mission_waypoints"
    __table_args__ = (UniqueConstraint("mission_id", "seq", name="uq_mission_waypoints_mission_seq"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    mission_id: Mapped[int] = mapped_column(ForeignKey("drone_missions.id", ondelete="CASCADE"), nullable=False, index=True)
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[WaypointKind] = mapped_column(str_enum(WaypointKind, "waypoint_kind"), nullable=False)
    x: Mapped[float] = mapped_column(Float, nullable=False)
    y: Mapped[float] = mapped_column(Float, nullable=False)
    z: Mapped[float] = mapped_column(Float, nullable=False)
    look_at: Mapped[list | None] = mapped_column(JSONB)
    panel_id: Mapped[int | None] = mapped_column(ForeignKey("solar_panels.id", ondelete="SET NULL"), index=True)
    status: Mapped[WaypointStatus] = mapped_column(
        str_enum(WaypointStatus, "waypoint_status"), nullable=False, default=WaypointStatus.PENDING
    )

    mission = relationship("DroneMission", back_populates="waypoints")
    panel = relationship("SolarPanel")


class AIModel(TimestampMixin, Base):
    __tablename__ = "ai_models"
    __table_args__ = (UniqueConstraint("name", "version", name="uq_ai_models_name_version"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    version: Mapped[str] = mapped_column(String(64), nullable=False)
    modality: Mapped[str] = mapped_column(String(16), nullable=False)
    classes: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    metrics: Mapped[dict | None] = mapped_column(JSONB)
    details: Mapped[dict | None] = mapped_column(JSONB)
    synthetic_trained: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class CapturedImage(Base):
    __tablename__ = "captured_images"
    __table_args__ = (UniqueConstraint("waypoint_id", "image_type", name="uq_captured_images_waypoint_type"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    mission_id: Mapped[int] = mapped_column(ForeignKey("drone_missions.id", ondelete="CASCADE"), nullable=False, index=True)
    inspection_id: Mapped[int] = mapped_column(ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False, index=True)
    waypoint_id: Mapped[int] = mapped_column(ForeignKey("mission_waypoints.id", ondelete="CASCADE"), nullable=False)
    panel_id: Mapped[int] = mapped_column(ForeignKey("solar_panels.id", ondelete="CASCADE"), nullable=False, index=True)
    image_type: Mapped[ImageType] = mapped_column(str_enum(ImageType, "captured_image_type"), nullable=False)
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    file_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    panel_bbox: Mapped[list | None] = mapped_column(JSONB)
    status: Mapped[CaptureStatus] = mapped_column(
        str_enum(CaptureStatus, "capture_status"), nullable=False, default=CaptureStatus.PENDING
    )
    detections: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    ai_model_id: Mapped[int | None] = mapped_column(ForeignKey("ai_models.id", ondelete="SET NULL"))
    inference_ms: Mapped[float | None] = mapped_column(Float)
    error_message: Mapped[str | None] = mapped_column(Text)
    meta: Mapped[dict | None] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    panel = relationship("SolarPanel")
    waypoint = relationship("MissionWaypoint")
    ai_model = relationship("AIModel")


class SystemEvent(Base):
    """Every real-time event published over WebSocket is also persisted here."""

    __tablename__ = "system_events"
    __table_args__ = (Index("ix_system_events_plant_created", "plant_id", "created_at"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    event_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    plant_id: Mapped[int | None] = mapped_column(ForeignKey("solar_plants.id", ondelete="CASCADE"))
    mission_id: Mapped[int | None] = mapped_column(ForeignKey("drone_missions.id", ondelete="CASCADE"), index=True)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
