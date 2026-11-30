"""Mission lifecycle, capture pipeline (with a fake AI service), idempotency and WebSocket events."""

import io

import pytest
from PIL import Image

from app.models.enums import UserRole
from app.services.ai_client import AIServiceUnavailable, set_ai_client
from app.twin import geometry
from tests.conftest import pdf_text


def jpeg(color=(30, 40, 70), size=(640, 640)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="JPEG")
    return buf.getvalue()


PANEL_BBOX = "173,70,467,570"


class FakeAIClient:
    """Stands in for ai-service. Returns one detection per modality inside the panel bbox,
    plus one detection on a neighbouring panel (must be ignored)."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.fail = False

    def detect(self, image: bytes, modality: str, conf=None) -> dict:
        self.calls.append(modality)
        if self.fail:
            raise AIServiceUnavailable("AI service unreachable (test)")
        if modality == "rgb":
            dets = [
                {"class_name": "soiling", "class_id": 0, "confidence": 0.91, "bbox": [200, 300, 360, 470],
                 "measurements": {"area_px": 27200, "max_temp_c": None, "median_temp_c": None}},
                {"class_name": "soiling", "class_id": 0, "confidence": 0.95, "bbox": [10, 300, 90, 400],
                 "measurements": {"area_px": 8000, "max_temp_c": None, "median_temp_c": None}},
            ]
        else:
            dets = [{"class_name": "hotspot", "class_id": 0, "confidence": 0.42, "bbox": [300, 150, 340, 190],
                     "measurements": {"area_px": 1600, "max_temp_c": 62.0, "median_temp_c": 38.0}}]
        return {"model": {"name": f"yolov8n-{modality}-synthetic", "version": "test"}, "modality": modality,
                "image_size": [640, 640], "inference_ms": 12.5, "detections": dets}

    def health(self):
        return {"status": "ok"}

    def models(self):
        return [{"name": "yolov8n-rgb-synthetic", "version": "test", "modality": "rgb", "classes": ["soiling"], "synthetic": True}]

    def metrics(self):
        return {"rgb": {"map50": 0.5}, "thermal": None}


@pytest.fixture
def fake_ai():
    client = FakeAIClient()
    set_ai_client(client)  # type: ignore[arg-type]
    yield client
    set_ai_client(None)


def create_mission(client, headers, plant_id, rows=None):
    r = client.post("/api/v1/missions", json={"plant_id": plant_id, **({"rows": rows} if rows else {})}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def first_inspect(mission):
    return next(w for w in mission["waypoints"] if w["kind"] == "INSPECT")


def upload_capture(client, headers, mission_id, waypoint_id, bbox=PANEL_BBOX):
    return client.post(
        f"/api/v1/missions/{mission_id}/captures",
        data={"waypoint_id": str(waypoint_id), "panel_bbox": bbox},
        files={"rgb": ("rgb.jpg", jpeg(), "image/jpeg"), "thermal": ("t.jpg", jpeg((120, 20, 60)), "image/jpeg")},
        headers=headers,
    )


def test_plant_creation_generates_twin(client, auth, plant):
    twin = client.get(f"/api/v1/plants/{plant['id']}/twin", headers=auth()).json()
    assert twin["layout"]["rows"] == 2 and twin["layout"]["panels_per_row"] == 3
    codes = [p["code"] for p in twin["panels"]]
    assert codes == ["PANEL-A01", "PANEL-A02", "PANEL-A03", "PANEL-B01", "PANEL-B02", "PANEL-B03"]
    a01 = twin["panels"][0]
    assert a01["position"] == list(geometry.panel_position(0, 0, 2, 3))
    assert all(p["condition"] == "NOT_INSPECTED" for p in twin["panels"])
    assert twin["drone"]["is_simulated"] is True
    # deterministic simulated ground truth
    again = client.get(f"/api/v1/plants/{plant['id']}/panels", headers=auth()).json()
    assert [p["sim_condition"] for p in again] == [p["sim_condition"] for p in twin["panels"]]


def test_route_geometry_matches_spec():
    route = geometry.plan_route(2, 3, [0, 1], altitude=8)
    kinds = [w.kind for w in route]
    assert kinds[:2] == ["HOME", "TAKEOFF"] and kinds[-2:] == ["RETURN", "LAND"]
    inspects = [w for w in route if w.kind == "INSPECT"]
    assert [w.panel_key for w in inspects] == [(0, 0), (0, 1), (0, 2), (1, 2), (1, 1), (1, 0)]  # serpentine
    w = inspects[0]
    dist = sum((w.position[i] - w.look_at[i]) ** 2 for i in range(3)) ** 0.5
    assert abs(dist - geometry.CAPTURE_DISTANCE) < 1e-3


def test_mission_lifecycle(client, auth, plant):
    h = auth(UserRole.DRONE_OPERATOR)
    m = create_mission(client, h, plant["id"], rows=["a"])
    assert m["status"] == "PLANNED" and m["rows"] == ["A"] and m["total_panels"] == 3
    assert client.post(f"/api/v1/missions/{m['id']}/pause", headers=h).status_code == 409
    started = client.post(f"/api/v1/missions/{m['id']}/start", headers=h).json()
    assert started["status"] == "RUNNING" and started["inspection_id"]
    # second mission for the same plant cannot start while one is active
    other = create_mission(client, h, plant["id"])
    assert client.post(f"/api/v1/missions/{other['id']}/start", headers=h).status_code == 409
    assert client.post(f"/api/v1/missions/{m['id']}/pause", headers=h).json()["status"] == "PAUSED"
    assert client.post(f"/api/v1/missions/{m['id']}/resume", headers=h).json()["status"] == "RUNNING"
    tel = {"waypoint_seq": 3, "position": [1, 8, 2], "heading_deg": 90, "altitude": 8, "speed": 4, "battery_pct": 97, "scanned_panels": 0}
    assert client.post(f"/api/v1/missions/{m['id']}/telemetry", json=tel, headers=h).status_code == 204
    rth = client.post(f"/api/v1/missions/{m['id']}/return-home", headers=h).json()
    assert rth["status"] == "RETURNING"
    assert all(w["status"] == "SKIPPED" for w in rth["waypoints"] if w["kind"] == "INSPECT")
    done = client.post(f"/api/v1/missions/{m['id']}/complete", headers=h).json()
    assert done["status"] == "COMPLETED" and done["completed_at"]
    insp = client.get(f"/api/v1/inspections/{done['inspection_id']}", headers=h).json()
    assert insp["status"] == "COMPLETED"
    restarted = client.post(f"/api/v1/missions/{m['id']}/restart", headers=h).json()
    assert restarted["id"] != m["id"] and restarted["status"] == "PLANNED" and restarted["rows"] == ["A"]


def test_mission_rbac_and_validation(client, auth, plant):
    r = client.post("/api/v1/missions", json={"plant_id": plant["id"]}, headers=auth(UserRole.OM_SPECIALIST))
    assert r.status_code == 403
    r = client.post("/api/v1/missions", json={"plant_id": plant["id"], "rows": ["Z"]}, headers=auth())
    assert r.status_code == 422


def test_capture_pipeline_creates_defects_and_updates_panel(client, auth, plant, fake_ai):
    h = auth(UserRole.DRONE_OPERATOR)
    m = create_mission(client, h, plant["id"], rows=["A"])
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    wp = first_inspect(m)
    r = upload_capture(client, h, m["id"], wp["id"])
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["status"] == "PROCESSED" and res["panel_code"] == "PANEL-A01"
    assert fake_ai.calls == ["rgb", "thermal"]
    types = {d["defect_type"]: d for d in res["detections"]}
    # neighbour detection (centre outside panel bbox) was dropped
    assert set(types) == {"SOILING", "HOTSPOT"}
    soil = types["SOILING"]
    assert 0 <= soil["panel_u"] <= 1 and 0 <= soil["panel_v"] <= 1
    # severity from rules, not confidence: hotspot ΔT = 24 °C ⇒ CRITICAL
    assert types["HOTSPOT"]["severity"] == "CRITICAL"
    assert res["panel"]["condition"] == "CRITICAL" and res["panel"]["inspection_status"] == "INSPECTED"

    defects = client.get(f"/api/v1/defects?inspection_id={m['id'] and res and client.get(f'/api/v1/missions/{m['id']}', headers=h).json()['inspection_id']}", headers=h).json()["items"]
    assert len(defects) == 2
    hot = next(d for d in defects if d["defect_type"] == "HOTSPOT")
    assert hot["detection_source"] == "AI_MODEL" and hot["confidence_score"] == 0.42
    assert hot["status"] == "UNDER_REVIEW"  # low confidence ⇒ engineer review
    assert hot["panel_identifier"] == "PANEL-A01"

    # Idempotent replay: same waypoint again → same result, no new AI calls, no duplicates
    again = upload_capture(client, h, m["id"], wp["id"]).json()
    assert again["capture_id"] == res["capture_id"] and fake_ai.calls == ["rgb", "thermal"]
    mission = client.get(f"/api/v1/missions/{m['id']}", headers=h).json()
    assert mission["scanned_panels"] == 1 and mission["defects_found"] == 2
    assert next(w for w in mission["waypoints"] if w["id"] == wp["id"])["status"] == "CAPTURED"

    caps = client.get(f"/api/v1/captures?mission_id={m['id']}", headers=h).json()
    assert caps["total"] == 2
    assert client.get(caps["items"][0]["url"]).status_code == 200

    panel = client.get(f"/api/v1/panels/{res['panel_id']}", headers=h).json()
    assert len(panel["defects"]) == 2 and len(panel["history"]) == 1


def test_capture_rejected_outside_active_mission_and_bad_input(client, auth, plant, fake_ai):
    h = auth()
    m = create_mission(client, h, plant["id"])
    wp = first_inspect(m)
    assert upload_capture(client, h, m["id"], wp["id"]).status_code == 409  # not started
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    home = m["waypoints"][0]
    assert upload_capture(client, h, m["id"], home["id"]).status_code == 422  # not an INSPECT waypoint
    assert upload_capture(client, h, m["id"], wp["id"], bbox="1,2,3").status_code == 422
    bad = client.post(
        f"/api/v1/missions/{m['id']}/captures",
        data={"waypoint_id": str(wp["id"]), "panel_bbox": PANEL_BBOX},
        files={"rgb": ("x.jpg", b"not an image", "image/jpeg"), "thermal": ("t.jpg", jpeg(), "image/jpeg")},
        headers=h,
    )
    assert bad.status_code == 422


def test_ai_unavailable_marks_capture_failed_then_retry_succeeds(client, auth, plant, fake_ai):
    h = auth()
    m = create_mission(client, h, plant["id"])
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    wp = first_inspect(m)
    fake_ai.fail = True
    r = upload_capture(client, h, m["id"], wp["id"])
    assert r.status_code == 503
    caps = client.get(f"/api/v1/captures?mission_id={m['id']}&status=FAILED", headers=h).json()
    assert caps["total"] == 2
    fake_ai.fail = False
    ok = upload_capture(client, h, m["id"], wp["id"])
    assert ok.status_code == 200 and ok.json()["status"] == "PROCESSED"
    assert client.get(f"/api/v1/captures?mission_id={m['id']}", headers=h).json()["total"] == 2  # replaced, not duplicated


def test_resolving_defect_updates_panel_condition(client, auth, users, plant, fake_ai):
    h = auth()
    m = create_mission(client, h, plant["id"])
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    res = upload_capture(client, h, m["id"], first_inspect(m)["id"]).json()
    for d in res["detections"]:
        client.patch(f"/api/v1/defects/{d['defect_id']}", json={"status": "RESOLVED"}, headers=h)
    panel = client.get(f"/api/v1/panels/{res['panel_id']}", headers=h).json()
    assert panel["condition"] == "NORMAL" and panel["open_defects"] == 0


def test_websocket_receives_pipeline_events(auth, plant, fake_ai):
    from fastapi.testclient import TestClient

    from app.main import app

    h = auth()
    token = h["Authorization"].split()[1]
    with TestClient(app) as tc:
        m = create_mission(tc, h, plant["id"])
        with tc.websocket_connect(f"/api/v1/ws/plants/{plant['id']}?token={token}") as ws:
            assert ws.receive_json()["type"] == "connected"
            tc.post(f"/api/v1/missions/{m['id']}/start", headers=h)
            assert ws.receive_json()["type"] == "mission.status"
            upload_capture(tc, h, m["id"], first_inspect(m)["id"])
            types = [ws.receive_json()["type"] for _ in range(5)]
            assert types[0] == "capture.processed"
            assert types.count("defect.created") == 2 and types[-1] == "panel.updated"
            # the HIGH/CRITICAL defect gets an automatic O&M work order
            assert types.count("task.created") == 1
        tasks = tc.get("/api/v1/maintenance", headers=h).json()["items"]
        assert len(tasks) == 1 and tasks[0]["priority"] in {"HIGH", "URGENT"}


def test_drone_sim_channel_receives_assignment_and_status(auth, plant):
    """Dashboard plans a mission; the drone simulator learns about it over /ws/drone-sim."""
    from fastapi.testclient import TestClient

    from app.main import app

    manager, pilot = auth(UserRole.PLANT_MANAGER), auth(UserRole.DRONE_OPERATOR)
    token = pilot["Authorization"].split()[1]
    with TestClient(app) as tc:
        with tc.websocket_connect(f"/api/v1/ws/drone-sim?token={token}") as ws:
            assert ws.receive_json()["data"]["channel"] == "drone-sim"
            m = create_mission(tc, manager, plant["id"])
            assigned = ws.receive_json()
            assert assigned["type"] == "mission.assigned"
            assert assigned["data"]["id"] == m["id"] and len(assigned["data"]["waypoints"]) == len(m["waypoints"])
            tc.post(f"/api/v1/missions/{m['id']}/start", headers=pilot)
            status = ws.receive_json()
            assert status["type"] == "mission.status" and status["data"]["status"] == "RUNNING"


def test_drone_sim_channel_requires_mission_role(auth):
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect

    from app.main import app

    token = auth(UserRole.OM_SPECIALIST)["Authorization"].split()[1]
    with TestClient(app) as tc, pytest.raises(WebSocketDisconnect) as exc:
        with tc.websocket_connect(f"/api/v1/ws/drone-sim?token={token}") as ws:
            ws.receive_json()
    assert exc.value.code == 4401


def test_websocket_rejects_missing_token(plant):
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect

    from app.main import app

    with TestClient(app) as tc, pytest.raises(WebSocketDisconnect) as exc:
        with tc.websocket_connect(f"/api/v1/ws/plants/{plant['id']}") as ws:
            ws.receive_json()
    assert exc.value.code == 4401


def test_mission_report_contains_mission_section(client, auth, plant, fake_ai):
    h = auth()
    m = create_mission(client, h, plant["id"], rows=["A"])
    m = client.post(f"/api/v1/missions/{m['id']}/start", headers=h).json()
    upload_capture(client, h, m["id"], first_inspect(m)["id"])
    client.post(f"/api/v1/missions/{m['id']}/stop", headers=h)
    r = client.post(f"/api/v1/inspections/{m['inspection_id']}/reports", headers=h)
    assert r.status_code == 201, r.text
    assert r.json()["contains_simulated_results"] is True
    pdf = client.get(f"/api/v1/reports/{r.json()['id']}/download", headers=h).content
    assert pdf.startswith(b"%PDF") and len(pdf) > 8000
    text = pdf_text(pdf)
    assert "Миссия дрона (симуляция)" in text and "СМОДЕЛИРОВАННАЯ ИНСПЕКЦИЯ - СИНТЕТИЧЕСКИЕ ДАННЫЕ" in text
    assert "· PANEL-A01" in text and "Стр. 1" in text


def test_dashboard_counts_panels_and_missions(client, auth, plant):
    o = client.get("/api/v1/dashboard/overview", headers=auth()).json()
    assert o["total_panels"] == 6 and o["active_missions"] == 0


def test_scada_anomaly_plans_mission_for_inverter_rows(auth, plant):
    """Event-driven inspection: an inverter output drop plans a drone mission over its rows."""
    from fastapi.testclient import TestClient

    from app.main import app

    pilot = auth(UserRole.DRONE_OPERATOR)
    token = pilot["Authorization"].split()[1]
    body = {"plant_id": plant["id"], "inverter": "INV-B", "expected_kw": 820.0, "actual_kw": 690.0, "observed_at": "2026-11-27T13:45:00+05:00"}
    with TestClient(app) as tc:
        with tc.websocket_connect(f"/api/v1/ws/drone-sim?token={token}") as ws:
            ws.receive_json()
            r = tc.post("/api/v1/scada/anomaly", json=body, headers=pilot)
            assert r.status_code == 201, r.text
            assert r.json()["drop_pct"] == 15.9 and r.json()["mission"]["rows"] == ["B"]
            assigned = ws.receive_json()
            assert assigned["type"] == "mission.assigned" and assigned["data"]["rows"] == ["B"]
        small = tc.post("/api/v1/scada/anomaly", json={**body, "actual_kw": 800.0}, headers=pilot)
        assert small.status_code == 422
        unknown = tc.post("/api/v1/scada/anomaly", json={**body, "inverter": "INV-Z"}, headers=pilot)
        assert unknown.status_code == 422


def test_stale_telemetry_is_ignored(client, auth, plant):
    """Telemetry requests can overtake each other; an older waypoint_seq must not move the drone back."""
    h = auth()
    m = create_mission(client, h, plant["id"])
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    def send(seq, x):
        return client.post(f"/api/v1/missions/{m['id']}/telemetry", headers=h, json={
            "waypoint_seq": seq, "position": [x, 4, 0], "heading_deg": 0, "altitude": 4, "speed": 1, "battery_pct": 90, "scanned_panels": seq,
        })
    assert send(5, 1.0).status_code == 204
    assert send(4, 9.0).status_code == 204  # late arrival of an older sample
    detail = client.get(f"/api/v1/missions/{m['id']}", headers=h).json()
    assert detail["telemetry"]["waypoint_seq"] == 5 and detail["telemetry"]["position"][0] == 1.0
