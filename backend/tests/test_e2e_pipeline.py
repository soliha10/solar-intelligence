"""End-to-end: mission starts → capture uploaded → REAL ai-service inference → defect stored →
WebSocket events → digital twin reflects the new panel condition.

Requires the AI service to be running (``cd ai-service && .venv/bin/uvicorn inference.app:app --port 8100``)
with trained weights, and a generated synthetic dataset in ``data/synthetic``. Skipped otherwise.
The browser-side camera is replaced by synthetic validation images from the same generator family
(the browser capture path is covered by frontend tests and the manual demo walkthrough).
"""

import json
from pathlib import Path

import httpx
import pytest

from app.core.config import PROJECT_ROOT, get_settings
from app.services.ai_client import set_ai_client

DATA = PROJECT_ROOT / "data" / "synthetic"


def _ai_ready() -> bool:
    try:
        health = httpx.get(f"{get_settings().ai_service_url}/health", timeout=3).json()
    except Exception:  # noqa: BLE001
        return False
    models = health.get("models", {})
    return all(models.get(m, {}).get("loaded") or models.get(m, {}).get("available") for m in ("rgb", "thermal"))


pytestmark = pytest.mark.skipif(not (_ai_ready() and DATA.exists()), reason="AI service or synthetic dataset not available")


def _pick(modality: str, wanted_class: int | None) -> Path:
    """A validation image whose label file contains `wanted_class` (or is empty for None)."""
    for img in sorted((DATA / modality / "images" / "val").glob("*")):
        label = DATA / modality / "labels" / "val" / f"{img.stem}.txt"
        rows = [r.split() for r in label.read_text().splitlines() if r.strip()] if label.exists() else []
        classes = {int(r[0]) for r in rows}
        if (wanted_class is None and not classes) or (wanted_class is not None and classes == {wanted_class}):
            return img
    raise AssertionError(f"no {modality} val image with class {wanted_class}")


def test_full_pipeline_with_real_model(auth, plant):
    from fastapi.testclient import TestClient

    from app.main import app

    set_ai_client(None)  # real HTTP client to ai-service
    h = auth()
    token = h["Authorization"].split()[1]
    rgb = _pick("rgb", 0).read_bytes()  # soiling
    thermal = _pick("thermal", 0).read_bytes()  # hotspot
    with TestClient(app) as tc:
        m = tc.post("/api/v1/missions", json={"plant_id": plant["id"], "rows": ["A"]}, headers=h).json()
        wp = next(w for w in m["waypoints"] if w["kind"] == "INSPECT")
        with tc.websocket_connect(f"/api/v1/ws/plants/{plant['id']}?token={token}") as ws:
            assert ws.receive_json()["type"] == "connected"
            assert tc.post(f"/api/v1/missions/{m['id']}/start", headers=h).status_code == 200
            assert ws.receive_json()["type"] == "mission.status"
            # Whole image as the target panel so every detection is attributed to it.
            r = tc.post(
                f"/api/v1/missions/{m['id']}/captures",
                data={"waypoint_id": str(wp["id"]), "panel_bbox": "0,0,640,640"},
                files={"rgb": ("rgb.jpg", rgb, "image/jpeg"), "thermal": ("t.jpg", thermal, "image/jpeg")},
                headers=h,
            )
            assert r.status_code == 200, r.text
            result = r.json()
            event = ws.receive_json()
            assert event["type"] == "capture.processed"
            assert event["data"]["capture_id"] == result["capture_id"]

        found = {d["defect_type"] for d in result["detections"]}
        print("detections:", json.dumps(result["detections"], indent=1))
        assert found, "the model detected nothing on labelled synthetic images"
        assert found <= {"SOILING", "PARTIAL_SHADING", "VISIBLE_MECHANICAL_DAMAGE", "HOTSPOT"}
        twin = tc.get(f"/api/v1/plants/{plant['id']}/twin", headers=h).json()
        panel = next(p for p in twin["panels"] if p["id"] == result["panel_id"])
        assert panel["inspection_status"] == "INSPECTED" and panel["condition"] not in ("NOT_INSPECTED", "NORMAL")
        assert {d["panel_id"] for d in twin["defects"]} == {result["panel_id"]}
        models = {c["model_name"] for c in tc.get(f"/api/v1/captures?mission_id={m['id']}", headers=h).json()["items"]}
        assert all(models) and len(models) == 2  # separate RGB and thermal models
