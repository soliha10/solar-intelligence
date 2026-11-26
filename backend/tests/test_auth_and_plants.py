from app.models.enums import UserRole
from tests.conftest import PASSWORD, PLANT_PAYLOAD


def test_login_success_and_me(client, users):
    r = client.post("/api/v1/auth/login", json={"email": "admin@test.example.com", "password": PASSWORD})
    assert r.status_code == 200
    token = r.json()["access_token"]
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    body = me.json()
    assert body["role"] == "ADMIN"
    assert "password_hash" not in body


def test_login_rejects_wrong_password(client, users):
    r = client.post("/api/v1/auth/login", json={"email": "admin@test.example.com", "password": "nope"})
    assert r.status_code == 401


def test_protected_endpoint_requires_token(client):
    assert client.get("/api/v1/plants").status_code == 401
    assert client.get("/api/v1/plants", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_create_plant_and_get_detail(client, auth):
    r = client.post("/api/v1/plants", json=PLANT_PAYLOAD, headers=auth(UserRole.PLANT_MANAGER))
    assert r.status_code == 201, r.text
    plant = r.json()
    assert plant["name"] == "Test Plant"
    assert plant["is_demo"] is False
    assert plant["has_boundary"] is False
    detail = client.get(f"/api/v1/plants/{plant['id']}", headers=auth()).json()
    assert detail["stats"]["inspection_count"] == 0

    listing = client.get("/api/v1/plants?search=test", headers=auth()).json()
    assert listing["total"] == 1


def test_create_plant_with_boundary(client, auth):
    ring = [[65.36, 40.09], [65.38, 40.09], [65.38, 40.11], [65.36, 40.11], [65.36, 40.09]]
    payload = {**PLANT_PAYLOAD, "boundary": {"type": "Polygon", "coordinates": [ring]}}
    r = client.post("/api/v1/plants", json=payload, headers=auth())
    assert r.status_code == 201, r.text
    assert r.json()["has_boundary"] is True
    assert r.json()["boundary"]["type"] == "Polygon"


def test_plant_validation(client, auth):
    bad = {**PLANT_PAYLOAD, "latitude": 120, "panel_count": -1}
    r = client.post("/api/v1/plants", json=bad, headers=auth())
    assert r.status_code == 422
    open_ring = {**PLANT_PAYLOAD, "boundary": {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1]]]}}
    assert client.post("/api/v1/plants", json=open_ring, headers=auth()).status_code == 422


def test_rbac_blocks_plant_creation_for_om_specialist(client, auth):
    r = client.post("/api/v1/plants", json=PLANT_PAYLOAD, headers=auth(UserRole.OM_SPECIALIST))
    assert r.status_code == 403


def test_update_and_delete_plant(client, auth, plant):
    r = client.patch(f"/api/v1/plants/{plant['id']}", json={"panel_count": 30000, "latitude": 41.0}, headers=auth())
    assert r.status_code == 200
    assert r.json()["panel_count"] == 30000
    assert client.delete(f"/api/v1/plants/{plant['id']}", headers=auth(UserRole.DRONE_OPERATOR)).status_code == 403
    assert client.delete(f"/api/v1/plants/{plant['id']}", headers=auth()).status_code == 204
    assert client.get(f"/api/v1/plants/{plant['id']}", headers=auth()).status_code == 404


def test_invalid_sort_field_is_rejected(client, auth):
    assert client.get("/api/v1/plants?sort=password", headers=auth()).status_code == 422
