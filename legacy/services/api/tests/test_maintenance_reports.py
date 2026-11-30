import pytest

from app.models.enums import UserRole
from tests.conftest import pdf_text, sample_jpeg, upload


@pytest.fixture
def defect(client, auth, inspection) -> dict:
    h = auth()
    upload(client, h, inspection["id"], "THERMAL", ("t.jpg", sample_jpeg("thermal", 3), "image/jpeg"))
    upload(client, h, inspection["id"], "RGB", ("r.jpg", sample_jpeg("rgb", 2), "image/jpeg"))
    client.post(f"/api/v1/inspections/{inspection['id']}/diagnostics", headers=h)
    items = client.get(f"/api/v1/defects?inspection_id={inspection['id']}", headers=h).json()["items"]
    assert items
    return items[0]


def test_create_task_from_defect_defaults_priority(client, auth, users, defect):
    r = client.post(
        "/api/v1/maintenance",
        json={"defect_id": defect["id"], "title": "Check module", "assigned_to": users[UserRole.OM_SPECIALIST]},
        headers=auth(UserRole.DIAGNOSTIC_ENGINEER),
    )
    assert r.status_code == 201, r.text
    task = r.json()
    assert task["plant_id"] == defect["plant_id"]
    assert task["status"] == "ASSIGNED"
    expected = {"CRITICAL": "URGENT", "HIGH": "HIGH", "MEDIUM": "MEDIUM", "LOW": "LOW"}[defect["severity"]]
    assert task["priority"] == expected
    assert task["assignee"]["role"] == "OM_SPECIALIST"


def test_task_must_be_assigned_to_om_specialist(client, auth, users, defect):
    r = client.post(
        "/api/v1/maintenance",
        json={"defect_id": defect["id"], "title": "Check", "assigned_to": users[UserRole.DRONE_OPERATOR]},
        headers=auth(),
    )
    assert r.status_code == 422


def test_om_specialist_workflow_updates_defect_status(client, auth, users, defect):
    task = client.post(
        "/api/v1/maintenance",
        json={"defect_id": defect["id"], "title": "Clean panel", "assigned_to": users[UserRole.OM_SPECIALIST]},
        headers=auth(UserRole.PLANT_MANAGER),
    ).json()
    om = auth(UserRole.OM_SPECIALIST)

    # Specialist cannot reassign or reprioritise.
    assert client.patch(f"/api/v1/maintenance/{task['id']}", json={"priority": "LOW"}, headers=om).status_code == 403

    r = client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "IN_PROGRESS"}, headers=om)
    assert r.status_code == 200
    assert client.get(f"/api/v1/defects/{defect['id']}", headers=om).json()["status"] == "IN_REPAIR"

    # Completing without notes fails; with notes succeeds and resolves the defect.
    assert client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "COMPLETED"}, headers=om).status_code == 422
    r = client.patch(
        f"/api/v1/maintenance/{task['id']}", json={"status": "COMPLETED", "resolution_notes": "Cleaned and verified."}, headers=om
    )
    assert r.status_code == 200
    assert r.json()["completed_at"] is not None
    assert client.get(f"/api/v1/defects/{defect['id']}", headers=om).json()["status"] == "RESOLVED"

    # Completed tasks are read-only.
    assert client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "IN_PROGRESS"}, headers=auth()).status_code == 409

    history = client.get(f"/api/v1/activity?entity_type=MAINTENANCE_TASK&entity_id={task['id']}", headers=om).json()
    assert [h["action"] for h in history][:2] == ["status_changed", "status_changed"]


def test_unassigned_specialist_cannot_update_task(client, auth, defect):
    task = client.post("/api/v1/maintenance", json={"defect_id": defect["id"], "title": "Unassigned"}, headers=auth()).json()
    assert task["status"] == "OPEN"
    r = client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "IN_PROGRESS"}, headers=auth(UserRole.OM_SPECIALIST))
    assert r.status_code == 403
    # Manager cannot start an unassigned task either.
    assert client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "IN_PROGRESS"}, headers=auth()).status_code == 422


def test_assigning_moves_task_to_assigned_and_invalid_transition(client, auth, users, defect):
    task = client.post("/api/v1/maintenance", json={"defect_id": defect["id"], "title": "Assign me"}, headers=auth()).json()
    r = client.patch(f"/api/v1/maintenance/{task['id']}", json={"assigned_to": users[UserRole.OM_SPECIALIST]}, headers=auth())
    assert r.json()["status"] == "ASSIGNED"
    assert client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "COMPLETED", "resolution_notes": "x"}, headers=auth()).status_code == 409


def test_generate_and_download_report(client, auth, users, defect, inspection):
    client.post(
        "/api/v1/maintenance",
        json={"defect_id": defect["id"], "title": "Check", "assigned_to": users[UserRole.OM_SPECIALIST]},
        headers=auth(),
    )
    r = client.post(f"/api/v1/inspections/{inspection['id']}/reports", headers=auth(UserRole.DIAGNOSTIC_ENGINEER))
    assert r.status_code == 201, r.text
    report = r.json()
    assert report["contains_simulated_results"] is True
    assert report["report_number"].startswith("SIP-")
    assert "file_path" not in report

    dl = client.get(f"/api/v1/reports/{report['id']}/download", headers=auth(UserRole.OM_SPECIALIST))
    assert dl.status_code == 200
    assert dl.headers["content-type"] == "application/pdf"
    assert dl.content.startswith(b"%PDF")
    assert len(dl.content) > 5000
    # Cyrillic must survive the round trip (embedded DejaVu fonts, not glyph-less Helvetica).
    text = pdf_text(dl.content)
    for heading in ("Отчёт об инспекции", "Сведения о СЭС", "Сводка по дефектам", "Перечень дефектов", "Рекомендации"):
        assert heading in text, heading
    assert "СМОДЕЛИРОВАННАЯ ДИАГНОСТИКА" in text and "Критичность" in text

    second = client.post(f"/api/v1/inspections/{inspection['id']}/reports", headers=auth()).json()
    assert second["report_number"] != report["report_number"]
    listing = client.get(f"/api/v1/reports?inspection_id={inspection['id']}", headers=auth()).json()
    assert listing["total"] == 2

    assert client.post(f"/api/v1/inspections/{inspection['id']}/reports", headers=auth(UserRole.OM_SPECIALIST)).status_code == 403


def test_dashboard_and_map(client, auth, defect, plant):
    h = auth()
    overview = client.get("/api/v1/dashboard/overview", headers=h).json()
    assert overview["total_plants"] == 1
    assert overview["total_defects"] >= 1
    assert overview["contains_demo_data"] is True  # DEMO defects exist

    stats = client.get("/api/v1/dashboard/defect-statistics", headers=h).json()
    assert sum(stats["by_severity"].values()) == overview["total_defects"]
    trends = client.get("/api/v1/dashboard/inspection-trends?months=6", headers=h).json()
    assert len(trends) == 6

    pm = client.get(f"/api/v1/plants/{plant['id']}/map", headers=h).json()
    assert pm["boundary"] is None
    assert len(pm["defects"]) == overview["total_defects"]
    assert all(p["latitude"] is not None for p in pm["image_points"])
    filtered = client.get(f"/api/v1/map/defects?severity={defect['severity']}", headers=h).json()
    assert all(f["severity"] == defect["severity"] for f in filtered)


def test_storage_rejects_path_traversal(tmp_path):
    from app.core.storage import LocalStorage, StorageError

    storage = LocalStorage(tmp_path)
    for key in ("../escape.txt", "/etc/passwd", "a/../../b"):
        with pytest.raises(StorageError):
            storage.save(key, b"x")
