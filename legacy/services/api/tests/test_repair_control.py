"""Repair control (storyboard scenario 3): work order done -> re-inspection -> before/after -> verified."""

import pytest

from app.models.enums import UserRole
from tests.test_missions import create_mission, fake_ai, first_inspect, upload_capture  # noqa: F401 (fixture)


def _defect_with_task(client, h, om, plant, users):
    m = create_mission(client, h, plant["id"])
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    res = upload_capture(client, h, m["id"], first_inspect(m)["id"]).json()
    client.post(f"/api/v1/missions/{m['id']}/complete", headers=h)
    ids = [d["defect_id"] for d in res["detections"] if d.get("defect_id")]
    defects = [client.get(f"/api/v1/defects/{i}", headers=h).json() for i in ids]
    defect = next(d for d in defects if d["defect_type"] == "HOTSPOT" and d["tasks"])
    task = defect["tasks"][0]
    client.patch(f"/api/v1/maintenance/{task['id']}", json={"assigned_to": users[UserRole.OM_SPECIALIST]}, headers=h)
    client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "IN_PROGRESS"}, headers=om)
    r = client.patch(f"/api/v1/maintenance/{task['id']}", json={"status": "COMPLETED", "resolution_notes": "Модуль заменён"}, headers=om)
    assert r.status_code == 200, r.text
    return defect


@pytest.mark.usefixtures("fake_ai")
def test_completed_work_waits_for_reinspection_then_persists(client, auth, users, plant):
    h, om = auth(UserRole.PLANT_MANAGER), auth(UserRole.OM_SPECIALIST)
    defect = _defect_with_task(client, h, om, plant, users)
    after_work = client.get(f"/api/v1/defects/{defect['id']}", headers=h).json()
    assert after_work["status"] == "UNDER_REVIEW"  # "проверка", not "устранён" without the drone
    assert after_work["repair"]["can_reinspect"] and after_work["repair"]["before_url"]

    r = client.post(f"/api/v1/defects/{defect['id']}/reinspect", headers=h)
    assert r.status_code == 201, r.text
    m = r.json()
    assert m["purpose"] == "REINSPECTION" and m["total_panels"] == 1 and m["target_defect_ids"] == [defect["id"]]
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    upload_capture(client, h, m["id"], first_inspect(m)["id"])  # fake AI still sees the hotspot
    checked = client.get(f"/api/v1/defects/{defect['id']}", headers=h).json()
    assert checked["status"] == "IN_REPAIR" and checked["repair"]["result"] == "PERSISTS"
    assert checked["repair"]["after_url"] and checked["repair"]["mission_code"] == m["code"]
    assert any("доработка" in t["title"] for t in checked["tasks"])  # rework order


def test_reinspection_without_the_finding_confirms_the_fix(client, auth, users, plant, fake_ai):  # noqa: F811
    h, om = auth(UserRole.PLANT_MANAGER), auth(UserRole.OM_SPECIALIST)
    defect = _defect_with_task(client, h, om, plant, users)
    m = client.post(f"/api/v1/defects/{defect['id']}/reinspect", headers=h).json()
    client.post(f"/api/v1/missions/{m['id']}/start", headers=h)
    original = fake_ai.detect
    fake_ai.detect = lambda image, modality, conf=None: {**original(image, modality, conf), "detections": []}
    upload_capture(client, h, m["id"], first_inspect(m)["id"])
    checked = client.get(f"/api/v1/defects/{defect['id']}", headers=h).json()
    assert checked["status"] == "RESOLVED" and checked["repair"]["result"] == "CLEARED"
    assert not checked["repair"]["can_reinspect"]
    # the repaired panel is clean in the simulated twin
    panel = client.get(f"/api/v1/panels/{checked['repair']['panel_id']}", headers=h).json()
    assert all(d["type"] != "HOTSPOT" for d in panel["sim_condition"]["defects"])


@pytest.mark.usefixtures("fake_ai")
def test_reinspect_refused_while_a_mission_is_active(client, auth, users, plant):
    h, om = auth(UserRole.PLANT_MANAGER), auth(UserRole.OM_SPECIALIST)
    defect = _defect_with_task(client, h, om, plant, users)
    create_mission(client, h, plant["id"])
    assert client.post(f"/api/v1/defects/{defect['id']}/reinspect", headers=h).status_code == 409
