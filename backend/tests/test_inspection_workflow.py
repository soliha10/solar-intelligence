import io

from PIL import Image

from app.models.enums import UserRole
from tests.conftest import sample_jpeg, upload


def test_create_inspection_and_list(client, auth, inspection):
    assert inspection["status"] == "PLANNED"
    assert inspection["total_images"] == 0
    r = client.get(f"/api/v1/inspections?plant_id={inspection['plant_id']}&status=PLANNED", headers=auth())
    assert r.json()["total"] == 1


def test_create_inspection_validation(client, auth, plant):
    r = client.post(
        "/api/v1/inspections",
        json={"plant_id": plant["id"], "title": "x", "inspection_type": "LIDAR", "inspection_date": "2026-01-01"},
        headers=auth(),
    )
    assert r.status_code == 422
    r = client.post(
        "/api/v1/inspections",
        json={"plant_id": 9999, "title": "Valid", "inspection_type": "RGB", "inspection_date": "2026-01-01"},
        headers=auth(),
    )
    assert r.status_code == 404


def test_upload_images_moves_inspection_in_progress(client, auth, inspection):
    h = auth(UserRole.DRONE_OPERATOR)
    r = upload(client, h, inspection["id"], "THERMAL", ("t.jpg", sample_jpeg("thermal"), "image/jpeg"))
    assert r.status_code == 201, r.text
    img = r.json()[0]
    assert img["latitude"] == 40.1015
    assert "file_path" not in img and "file_name" not in img
    assert img["url"].startswith("/api/v1/images/")

    detail = client.get(f"/api/v1/inspections/{inspection['id']}", headers=h).json()
    assert detail["status"] == "IN_PROGRESS"
    assert detail["total_images"] == 1

    # Signed URL serves the file; tampered signature is rejected.
    assert client.get(img["url"]).status_code == 200
    assert client.get(img["url"][:-4] + "beef").status_code == 403


def test_upload_rejects_non_images_even_with_image_extension(client, auth, inspection):
    h = auth(UserRole.DRONE_OPERATOR)
    r = upload(client, h, inspection["id"], "RGB", ("evil.jpg", b"#!/bin/sh\necho pwned\n", "image/jpeg"))
    assert r.status_code == 422
    r = upload(client, h, inspection["id"], "RGB", ("truncated.jpg", b"\xff\xd8\xff\xe0" + b"\x00" * 50, "image/jpeg"))
    assert r.status_code == 422


def test_upload_rejects_unsupported_format_and_modality(client, auth, plant):
    h = auth()
    gif = io.BytesIO()
    Image.new("RGB", (10, 10)).save(gif, format="GIF")
    insp = client.post(
        "/api/v1/inspections",
        json={"plant_id": plant["id"], "title": "RGB only", "inspection_type": "RGB", "inspection_date": "2026-01-01"},
        headers=h,
    ).json()
    assert upload(client, h, insp["id"], "RGB", ("a.gif", gif.getvalue(), "image/gif")).status_code == 422
    # Thermal image into an RGB-only inspection
    assert upload(client, h, insp["id"], "THERMAL", ("t.jpg", sample_jpeg(), "image/jpeg")).status_code == 422


def test_upload_rejects_oversized_file(client, auth, inspection, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "max_upload_size_mb", 0)
    r = upload(client, auth(), inspection["id"], "RGB", ("big.jpg", sample_jpeg("rgb"), "image/jpeg"))
    assert r.status_code == 422
    assert "limit" in r.json()["detail"]


def test_upload_forbidden_for_om_specialist(client, auth, inspection):
    r = upload(client, auth(UserRole.OM_SPECIALIST), inspection["id"], "RGB", ("a.jpg", sample_jpeg("rgb"), "image/jpeg"))
    assert r.status_code == 403


def test_diagnostics_requires_images(client, auth, inspection):
    r = client.post(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=auth())
    assert r.status_code == 422


def test_run_demo_diagnostics_creates_labelled_defects(client, auth, inspection):
    h = auth()
    upload(
        client, h, inspection["id"], "THERMAL",
        ("t1.jpg", sample_jpeg("thermal", 3), "image/jpeg"),
        ("t2.jpg", sample_jpeg("thermal", 1, gps=None), "image/jpeg"),
    )
    upload(client, h, inspection["id"], "RGB", ("r1.jpg", sample_jpeg("rgb", 2), "image/jpeg"))

    r = client.post(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=auth(UserRole.DIAGNOSTIC_ENGINEER))
    assert r.status_code == 201, r.text
    run = r.json()
    assert run["status"] == "SUCCEEDED"
    assert run["is_simulated"] is True
    assert run["images_processed"] == 3

    detail = client.get(f"/api/v1/inspections/{inspection['id']}", headers=h).json()
    assert detail["status"] == "COMPLETED"
    assert detail["has_simulated_results"] is True
    assert detail["total_defects"] == run["defects_created"] > 0

    defects = client.get(f"/api/v1/defects?inspection_id={inspection['id']}&page_size=100", headers=h).json()["items"]
    thermal_types = {"HOTSPOT", "UNEVEN_HEATING", "ABNORMAL_THERMAL_ZONE"}
    images = {i["id"]: i for i in client.get(f"/api/v1/inspections/{inspection['id']}/images", headers=h).json()}
    for d in defects:
        assert d["detection_source"] == "DEMO"
        assert d["confidence_score"] is None
        img = images[d["image_id"]]
        # Modality consistency: thermal categories only on thermal images.
        assert (d["defect_type"] in thermal_types) == (img["image_type"] == "THERMAL")
        # Coordinates only when the source image had GPS.
        assert (d["latitude"] is None) == (img["latitude"] is None)


def test_diagnostics_are_deterministic(client, auth, plant):
    h = auth()
    results = []
    for _ in range(2):
        insp = client.post(
            "/api/v1/inspections",
            json={"plant_id": plant["id"], "title": "Repeat", "inspection_type": "THERMAL", "inspection_date": "2026-01-01"},
            headers=h,
        ).json()
        upload(client, h, insp["id"], "THERMAL", ("t.jpg", sample_jpeg("thermal", 3), "image/jpeg"))
        client.post(f"/api/v1/inspections/{insp['id']}/diagnostics", headers=h)
        items = client.get(f"/api/v1/defects?inspection_id={insp['id']}&sort=created_at", headers=h).json()["items"]
        results.append([(d["defect_type"], d["severity"], d["bounding_box"]) for d in items])
    assert results[0] == results[1]


def test_duplicate_diagnostics_run_is_rejected(client, auth, inspection):
    h = auth()
    upload(client, h, inspection["id"], "RGB", ("r.jpg", sample_jpeg("rgb", 2), "image/jpeg"))
    assert client.post(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=h).status_code == 201
    second = client.post(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=h)
    assert second.status_code == 409
    count = client.get(f"/api/v1/inspections/{inspection['id']}", headers=h).json()["total_defects"]
    runs = client.get(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=h).json()
    assert len(runs["runs"]) == 1
    assert runs["provider_is_simulated"] is True
    assert "simulated" in runs["disclaimer"].lower()
    assert count == runs["runs"][0]["defects_created"]


def test_failed_provider_marks_inspection_failed_and_can_retry(client, auth, inspection, monkeypatch):
    from app.diagnostics.demo import DemoDiagnosticsProvider

    h = auth()
    upload(client, h, inspection["id"], "RGB", ("r.jpg", sample_jpeg("rgb", 2), "image/jpeg"))

    def boom(self, image):
        raise RuntimeError("provider crashed")

    monkeypatch.setattr(DemoDiagnosticsProvider, "analyze", boom)
    r = client.post(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=h)
    assert r.status_code == 500
    detail = client.get(f"/api/v1/inspections/{inspection['id']}", headers=h).json()
    assert detail["status"] == "FAILED"
    assert detail["total_defects"] == 0
    assert detail["latest_run"]["status"] == "FAILED"

    monkeypatch.undo()
    assert client.post(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=h).status_code == 201


def test_manual_defect_creation(client, auth, inspection):
    h = auth(UserRole.DIAGNOSTIC_ENGINEER)
    img = upload(client, auth(), inspection["id"], "THERMAL", ("t.jpg", sample_jpeg(), "image/jpeg")).json()[0]
    payload = {
        "inspection_id": inspection["id"], "image_id": img["id"], "defect_type": "HOTSPOT",
        "title": "Manual hotspot", "severity": "HIGH", "panel_identifier": "B2-R4-P17",
    }
    r = client.post("/api/v1/defects", json=payload, headers=h)
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["detection_source"] == "MANUAL"
    assert d["latitude"] == img["latitude"]  # inherited from image GPS
    assert d["modality"] == "THERMAL"
    # RGB category on a thermal image is rejected
    bad = {**payload, "defect_type": "SOILING"}
    assert client.post("/api/v1/defects", json=bad, headers=h).status_code == 422
    # Only lat without lon is rejected
    assert client.post("/api/v1/defects", json={**payload, "image_id": None, "latitude": 1.0}, headers=h).status_code == 422


def test_inspection_state_transitions(client, auth, inspection):
    h = auth()
    assert client.post(f"/api/v1/inspections/{inspection['id']}/complete", headers=h).status_code == 409
    assert client.post(f"/api/v1/inspections/{inspection['id']}/start", headers=h).json()["status"] == "IN_PROGRESS"
    assert client.post(f"/api/v1/inspections/{inspection['id']}/start", headers=h).status_code == 409
    done = client.post(f"/api/v1/inspections/{inspection['id']}/complete", headers=h).json()
    assert done["status"] == "COMPLETED" and done["completed_at"]
    assert client.patch(f"/api/v1/inspections/{inspection['id']}", json={"title": "New"}, headers=h).status_code == 409
