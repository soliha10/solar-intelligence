"""DEMO data: services/mock fixtures, 12-month history seed, analytics endpoints and the 60 s scenario."""

import json
import subprocess
import sys
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from sqlalchemy import func, select

from app.demo import scenario
from app.models import Defect, MaintenanceTask, SolarPlant
from app.models.enums import DetectionSource, UserRole
from app.seed import seed_demo_plants
from app.websocket import events

ROOT = Path(__file__).resolve().parents[3]
SCHEMA = json.loads((ROOT / "packages/contracts/schema/events.schema.json").read_text())


@pytest.fixture
def demo_plants(db, users):
    return [p.id for p in seed_demo_plants(db)]


@pytest.mark.skipif(not (ROOT / "services/mock").exists(), reason="generator not available (container)")
def test_mock_fixtures_are_deterministic_and_up_to_date():
    out = subprocess.run([sys.executable, "-m", "solar_mock", "--check"], cwd=ROOT / "services/mock", capture_output=True, text=True)
    assert out.returncode == 0, out.stderr


def test_history_is_demo_and_has_no_confidence(db, demo_plants):
    assert db.scalar(select(func.count(SolarPlant.id))) == 3
    defects = db.scalars(select(Defect)).all()
    assert len(defects) > 30
    assert {d.detection_source for d in defects} == {DetectionSource.DEMO}
    assert all(d.confidence_score is None for d in defects)
    tasks = db.scalars(select(MaintenanceTask)).all()
    assert len(tasks) == len(defects) and all(t.crew for t in tasks)
    # The demo panel is left clean: the scenario's drone finds its hotspot.
    assert not any(d.panel_identifier == "PANEL-C06" and d.plant_id == demo_plants[0] and d.status.value != "RESOLVED" for d in defects)


def test_portfolio_and_scada_endpoints(client, auth, demo_plants):
    h = auth(UserRole.PLANT_MANAGER)
    p = client.get("/api/v1/analytics/portfolio", headers=h).json()
    assert p["is_demo"] and p["totals"]["plants"] == 3 and len(p["monthly"]) == 12
    assert 0.5 < p["totals"]["pr_30d"] < 1 and p["totals"]["losses_30d"]["total_sum"] > 0
    s = client.get(f"/api/v1/scada/series?plant_id={demo_plants[0]}", headers=h).json()
    assert len(s["rows"]) == 96 and s["demo_fault"]["inverter"] == "INV-C"
    assert client.get(f"/api/v1/analytics/plants/{demo_plants[1]}", headers=h).json()["summary"]["key"] == "ses-2"
    assert len(client.get("/api/v1/crews", headers=h).json()) == 4
    assert client.post("/api/v1/demo/scenario", headers=auth(UserRole.DRONE_OPERATOR)).status_code == 403


def test_scenario_plays_full_chain(db, users, demo_plants, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(events.broadcaster, "publish", lambda channel, message: sent.append(message))
    from app.models import User

    manager = db.get(User, users[UserRole.PLANT_MANAGER])
    scenario.start(db, manager, speed=600, background=False)
    st = scenario.status()
    assert st["error"] is None and st["step"] == "done", st
    r = st["result"]
    assert r["drop_pct"] >= 8 and r["defects"][0]["panel_code"] == "PANEL-C06" and r["task_ids"] and r["report_id"]
    assert r["estimate"]["unrepaired_30d_sum"] > 0
    types = [m["type"] for m in sent]
    for t in ("scada.anomaly", "mission.assigned", "mission.telemetry", "defect.created", "task.created", "task.updated", "report.created"):
        assert t in types, t
    steps = [m["data"]["step"] for m in sent if m["type"] == "demo.step"]
    assert steps == [s[1] for s in scenario.STEPS]
    validator = Draft202012Validator(SCHEMA)
    for m in sent:
        assert not list(validator.iter_errors(json.loads(json.dumps(m, default=str))))
    assigned = next(m for m in sent if m["type"] == "mission.assigned")
    assert assigned["data"]["flown_by_server"] is True  # the drone simulator must not fly it too
    defect = db.get(Defect, r["defects"][0]["id"])
    assert defect.detection_source is DetectionSource.DEMO and defect.confidence_score is None
