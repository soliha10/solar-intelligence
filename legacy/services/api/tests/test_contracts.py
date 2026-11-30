"""Events emitted by the API must match packages/contracts/schema/events.schema.json."""

import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from app.models.enums import UserRole
from app.websocket import events
from tests.test_missions import create_mission, fake_ai, first_inspect, upload_capture  # noqa: F401 (fixture)

SCHEMA = json.loads((Path(__file__).resolve().parents[3] / "packages/contracts/schema/events.schema.json").read_text())
EVENT_CHANNELS = {  # keep in sync with EVENT_CHANNELS in packages/contracts/src/twin.ts
    "mission.assigned": {"plant", "drone-sim"},
    "mission.status": {"plant", "mission", "drone-sim"},
    "mission.telemetry": {"mission"},
    "capture.processed": {"plant", "mission"},
    "defect.created": {"plant"},
    "task.created": {"plant"},
    "panel.updated": {"plant"},
}


def _kind(channel: str) -> str:
    return "drone-sim" if channel == events.DRONE_SIM_CHANNEL else channel.split("/")[0].rstrip("s")


@pytest.fixture
def published(monkeypatch):
    sent: list[tuple[str, dict]] = []
    monkeypatch.setattr(events.broadcaster, "publish", lambda channel, message: sent.append((channel, message)))
    return sent


@pytest.mark.usefixtures("fake_ai")
def test_emitted_events_match_contract(client, auth, plant, published):
    manager, pilot = auth(UserRole.PLANT_MANAGER), auth(UserRole.DRONE_OPERATOR)
    m = create_mission(client, manager, plant["id"])
    client.post(f"/api/v1/missions/{m['id']}/start", headers=pilot)
    wp = first_inspect(m)
    client.post(f"/api/v1/missions/{m['id']}/telemetry", headers=pilot, json={
        "waypoint_seq": wp["seq"], "position": wp["position"], "heading_deg": 90, "altitude": 6,
        "speed": 4, "battery_pct": 97, "scanned_panels": 0,
    })
    assert upload_capture(client, pilot, m["id"], wp["id"]).status_code == 200

    validator = Draft202012Validator(SCHEMA)
    channels: dict[str, set[str]] = {}
    for channel, message in published:
        errors = [e.message for e in validator.iter_errors(json.loads(json.dumps(message)))]
        assert not errors, (message["type"], errors)
        channels.setdefault(message["type"], set()).add(_kind(channel))
    assert set(EVENT_CHANNELS) <= set(channels), set(EVENT_CHANNELS) - set(channels)
    for event_type, expected in EVENT_CHANNELS.items():
        assert channels[event_type] == expected, event_type
