"""Development seed: demo users and the deterministic demo plants with their digital twins.

    python -m app.seed            # seed if the database is empty
    python -m app.seed --reset    # wipe all application data (incl. users) first

Everything created here is DEMO data: plants are fictional and flagged ``is_demo``; panel
conditions are SIMULATED ground truth that drives the synthetic 3D scene. The 12-month inspection
history comes from services/mock (data/mock/history.json) and is stored with detection_source=DEMO
and no confidence; new defects come from drone missions through the AI inference pipeline.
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
from app.demo import fixtures
from app.demo.history_seed import load_history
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
    # Service account used by apps/drone-sim (drone-operator role: flies missions, uploads captures)
    ("Drone Simulator (service)", "drone-sim@solar-intelligence.demo", UserRole.DRONE_OPERATOR),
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


def demo_plants() -> list[PlantCreate]:
    """The three fictional plants of the demo portfolio (data/mock/catalog.json)."""
    out = []
    for p in fixtures.catalog()["plants"]:
        out.append(PlantCreate(
            name=p["name"],
            description=f"Демонстрационная СЭС (вымышленная): {p['blocks']} блоков, в цифровом двойнике "
            f"{p['blocks']} рядов x {p['panels_per_row']} модулей; состояние модулей симулировано (seed {p['sim_seed']}).",
            location_name=f"{p['region']}, Узбекистан",
            latitude=p["latitude"], longitude=p["longitude"],
            installed_capacity_mw=p["capacity_mw"], panel_count=round(p["capacity_mw"] * 2200),
            panel_manufacturer="Demo Panel Co.",
            commissioning_date=date.fromisoformat(p["commissioned"]), status=PlantStatus.OPERATIONAL,
            boundary=_rect(p["latitude"], p["longitude"], 0.00025, 0.00012),
            layout_rows=p["blocks"], layout_panels_per_row=p["panels_per_row"],
            sim_seed=p["sim_seed"], sim_defect_rate=p["defect_rate"],
        ))
    return out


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
    """Create demo accounts that do not exist yet (lets new service accounts reach older databases)."""
    pw = hash_password(get_settings().seed_demo_password)
    existing = set(db.scalars(select(User.email)))
    for full_name, email, role in DEMO_USERS:
        if email not in existing:
            db.add(User(full_name=full_name, email=email, password_hash=pw, role=role))
    db.commit()


def seed_demo_plants(db: Session) -> list[SolarPlant]:
    admin = db.scalar(select(User).where(User.role == UserRole.ADMIN).order_by(User.id).limit(1))
    created = []
    for data in demo_plants():
        plant = plants.create_plant(db, data, admin)  # also generates panels + simulated drone
        plant.is_demo = True
        load_history(db, plant, admin.id if admin else None)  # 12 months of DEMO inspections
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
            seed_users(db)
            print("Database already contains users; added missing demo accounts only (use --reset to recreate demo data).")
            return
        seed_users(db)
        seed_demo_plants(db)
    print("Demo data created. Accounts (password from SEED_DEMO_PASSWORD):")
    for _, email, role in DEMO_USERS:
        print(f"  {role.value:<20} {email}")


if __name__ == "__main__":
    main()
