"""Development seed: demo users and the deterministic demo plants with their digital twins.

    python -m app.seed            # seed if the database is empty
    python -m app.seed --reset    # wipe all application data (incl. users) first

Everything created here is DEMO data: plants are fictional and flagged ``is_demo``; panel
conditions are SIMULATED ground truth that only drives the synthetic 3D scene. No defects are
seeded — defects are created only by drone missions through the AI inference pipeline.
Never run this against a production database.
"""

import argparse
import shutil
import sys
from datetime import date

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import SolarPlant, User
from app.models.enums import PlantStatus, UserRole
from app.schemas.plant import PlantCreate
from app.services import plants

DEMO_USERS = [
    ("Demo Administrator", "admin@solar-intelligence.demo", UserRole.ADMIN),
    ("Dilnoza Karimova", "manager@solar-intelligence.demo", UserRole.PLANT_MANAGER),
    ("Timur Rakhimov", "pilot@solar-intelligence.demo", UserRole.DRONE_OPERATOR),
    ("Aziza Yusupova", "engineer@solar-intelligence.demo", UserRole.DIAGNOSTIC_ENGINEER),
    ("Bekzod Aliyev", "om@solar-intelligence.demo", UserRole.OM_SPECIALIST),
]

OPERATIONAL_TABLES = (
    "system_events, activity_logs, inspection_reports, maintenance_tasks, defects, captured_images, "
    "diagnostic_runs, inspection_images, mission_waypoints, inspections, drone_missions, drones, "
    "solar_panels, solar_plants"
)


def _rect(lat: float, lon: float, dlat: float, dlon: float) -> dict:
    ring = [
        [lon - dlon, lat - dlat], [lon + dlon, lat - dlat], [lon + dlon, lat + dlat],
        [lon - dlon, lat + dlat], [lon - dlon, lat - dlat],
    ]
    return {"type": "Polygon", "coordinates": [ring]}


DEMO_PLANTS = [
    PlantCreate(
        name="Demo Site A — Kyzylkum Array (Demo)",
        description="Fictional demonstration plant. The 3D twin shows 6 inspection rows × 12 modules; "
        "module conditions are simulated (seed 42).",
        location_name="Navoi Region, Uzbekistan",
        latitude=40.1015, longitude=65.3715,
        installed_capacity_mw=100, panel_count=220_000, panel_manufacturer="Demo Panel Co.",
        commissioning_date=date(2023, 9, 1), status=PlantStatus.OPERATIONAL,
        boundary=_rect(40.1015, 65.3715, 0.00025, 0.00012),
        layout_rows=6, layout_panels_per_row=12, sim_seed=42, sim_defect_rate=0.18,
    ),
    PlantCreate(
        name="Demo Site B — Bukhara Field (Demo)",
        description="Fictional demonstration plant (4 rows × 10 modules, seed 7).",
        location_name="Bukhara Region, Uzbekistan",
        latitude=39.7745, longitude=64.4286,
        installed_capacity_mw=45.5, panel_count=98_000, panel_manufacturer="Demo Panel Co.",
        commissioning_date=date(2024, 4, 15), status=PlantStatus.OPERATIONAL,
        layout_rows=4, layout_panels_per_row=10, sim_seed=7, sim_defect_rate=0.2,
    ),
]


def _clear_storage() -> None:
    root = get_settings().storage_root_path
    for sub in ("inspections", "reports", "captures"):
        shutil.rmtree(root / sub, ignore_errors=True)


def reset_operational_data(db: Session) -> None:
    """Remove plants, twins, missions, inspections, defects, tasks, reports and events. Keeps users."""
    db.execute(text(f"TRUNCATE {OPERATIONAL_TABLES} RESTART IDENTITY CASCADE"))
    db.commit()
    _clear_storage()


def reset_all(db: Session) -> None:
    db.execute(text(f"TRUNCATE {OPERATIONAL_TABLES}, users, ai_models RESTART IDENTITY CASCADE"))
    db.commit()
    _clear_storage()


def seed_users(db: Session) -> None:
    pw = hash_password(get_settings().seed_demo_password)
    for full_name, email, role in DEMO_USERS:
        db.add(User(full_name=full_name, email=email, password_hash=pw, role=role))
    db.commit()


def seed_demo_plants(db: Session) -> list[SolarPlant]:
    admin = db.scalar(select(User).where(User.role == UserRole.ADMIN).order_by(User.id).limit(1))
    created = []
    for data in DEMO_PLANTS:
        plant = plants.create_plant(db, data, admin)  # also generates panels + simulated drone
        plant.is_demo = True
        db.commit()
        created.append(plant)
    return created


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reset", action="store_true", help="truncate application tables (incl. users) before seeding")
    args = parser.parse_args()
    if get_settings().environment == "production":
        sys.exit("Refusing to seed demo data in production.")
    with SessionLocal() as db:
        if args.reset:
            reset_all(db)
        elif db.scalar(select(User.id).limit(1)) is not None:
            print("Database already contains users; skipping seed (use --reset to recreate demo data).")
            return
        seed_users(db)
        seed_demo_plants(db)
    print("Demo data created. Accounts (password from SEED_DEMO_PASSWORD):")
    for _, email, role in DEMO_USERS:
        print(f"  {role.value:<20} {email}")


if __name__ == "__main__":
    main()
