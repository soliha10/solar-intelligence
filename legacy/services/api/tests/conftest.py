import io
import os
import tempfile
from collections.abc import Iterator

# Point the app at the test database and a throwaway storage dir *before* app modules load.
from app.core.config import get_settings

_settings = get_settings()
TEST_DB_URL = _settings.test_database_url or _settings.database_url.rsplit("/", 1)[0] + "/solar_intelligence_test"
os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["STORAGE_LOCAL_ROOT"] = tempfile.mkdtemp(prefix="solar-test-storage-")
os.environ["DIAGNOSTICS_PROVIDER"] = "demo"
get_settings.cache_clear()

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402

from app.core.config import BACKEND_DIR  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.enums import UserRole  # noqa: E402

PASSWORD = "Test-Password-123"
TABLES = (
    "system_events, activity_logs, inspection_reports, maintenance_tasks, defects, captured_images, "
    "diagnostic_runs, inspection_images, mission_waypoints, inspections, drone_missions, drones, "
    "solar_panels, solar_plants, ai_models, users"
)


def _ensure_database() -> None:
    url = make_url(TEST_DB_URL)
    admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        exists = conn.scalar(text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": url.database})
        if not exists:
            conn.execute(text(f'CREATE DATABASE "{url.database}"'))
    admin.dispose()


@pytest.fixture(scope="session", autouse=True)
def database() -> Iterator[None]:
    _ensure_database()
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.attributes["database_url"] = TEST_DB_URL
    command.upgrade(cfg, "head")
    yield


@pytest.fixture(autouse=True)
def clean_tables(database) -> Iterator[None]:
    from app.core.database import engine

    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {TABLES} RESTART IDENTITY CASCADE"))
    yield


@pytest.fixture
def db():
    from app.core.database import SessionLocal

    with SessionLocal() as session:
        yield session


@pytest.fixture
def client() -> TestClient:
    from app.main import app

    return TestClient(app)


@pytest.fixture
def users(db) -> dict[UserRole, int]:
    from app.models import User

    created = {}
    pw = hash_password(PASSWORD)
    for role in UserRole:
        user = User(full_name=f"Test {role.value.title()}", email=f"{role.value.lower()}@test.example.com", password_hash=pw, role=role)
        db.add(user)
        db.flush()
        created[role] = user.id
    db.commit()
    return created


@pytest.fixture
def auth(client, users):
    """auth(role) -> headers with a valid bearer token for that role."""
    cache: dict[UserRole, dict[str, str]] = {}

    def headers(role: UserRole = UserRole.ADMIN) -> dict[str, str]:
        if role not in cache:
            r = client.post("/api/v1/auth/login", json={"email": f"{role.value.lower()}@test.example.com", "password": PASSWORD})
            assert r.status_code == 200, r.text
            cache[role] = {"Authorization": f"Bearer {r.json()['access_token']}"}
        return cache[role]

    return headers


PLANT_PAYLOAD = {
    "name": "Test Plant",
    "location_name": "Test Region",
    "latitude": 40.1,
    "longitude": 65.37,
    "installed_capacity_mw": 12.5,
    "panel_count": 25000,
    "status": "OPERATIONAL",
    "layout_rows": 2,
    "layout_panels_per_row": 3,
    "sim_seed": 42,
}


@pytest.fixture
def plant(client, auth) -> dict:
    r = client.post("/api/v1/plants", json=PLANT_PAYLOAD, headers=auth())
    assert r.status_code == 201, r.text
    return r.json()


@pytest.fixture
def inspection(client, auth, plant) -> dict:
    r = client.post(
        "/api/v1/inspections",
        json={"plant_id": plant["id"], "title": "Test inspection", "inspection_type": "RGB_AND_THERMAL", "inspection_date": "2026-06-01"},
        headers=auth(UserRole.DRONE_OPERATOR),
    )
    assert r.status_code == 201, r.text
    return r.json()


def sample_jpeg(kind: str = "thermal", variant: int = 3, gps: tuple[float, float] | None = (40.1015, 65.3712)) -> bytes:
    from scripts.generate_samples import SampleSpec, exif_for, render

    buf = io.BytesIO()
    spec = SampleSpec("x.jpg", kind, variant, gps)
    render(spec).save(buf, format="JPEG", quality=80, exif=exif_for(gps, variant))
    return buf.getvalue()


def upload(client, headers, inspection_id: int, image_type: str, *files: tuple[str, bytes, str]):
    return client.post(
        f"/api/v1/inspections/{inspection_id}/images",
        data={"image_type": image_type},
        files=[("files", f) for f in files],
        headers=headers,
    )


def pdf_text(pdf: bytes) -> str:
    """Extract the text of a PDF (pypdf if installed, else poppler's pdftotext), whitespace-normalised."""
    try:
        from pypdf import PdfReader
    except ImportError:
        import shutil
        import subprocess

        exe = shutil.which("pdftotext")
        if exe is None:
            pytest.skip("neither pypdf nor pdftotext is available for PDF text extraction")
        raw = subprocess.run([exe, "-enc", "UTF-8", "-", "-"], input=pdf, capture_output=True, check=True).stdout.decode()
    else:
        raw = "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(pdf)).pages)
    return " ".join(raw.split())
