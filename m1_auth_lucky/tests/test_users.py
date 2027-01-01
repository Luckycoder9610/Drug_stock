"""Admin user management: list, create, and link supplier accounts."""
from .helpers import auth, login, oid_of


def test_admin_can_list_users(client, hdr):
    res = client.get("/users", headers=hdr["admin"])
    assert res.status_code == 200
    emails = {u["email"] for u in res.get_json()["items"]}
    assert "admin@demo.com" in emails
    assert all("password_hash" not in u for u in res.get_json()["items"])


def test_pharmacist_cannot_list_users(client, hdr):
    assert client.get("/users", headers=hdr["pharmacist"]).status_code == 403


def test_admin_can_create_admin_account(client, hdr):
    res = client.post("/users", headers=hdr["admin"], json={
        "name": "Second Admin", "email": "admin2@demo.com", "password": "Strong@123", "role": "admin",
    })
    assert res.status_code == 201
    assert res.get_json()["user"]["role"] == "admin"
    login(client, "admin2@demo.com", "Strong@123")


def test_admin_created_supplier_is_linked(client, db, hdr):
    sid = oid_of(db, "suppliers", "MedLine Wholesale")
    res = client.post("/users", headers=hdr["admin"], json={
        "name": "Linked Supplier", "email": "linked.supplier@demo.com", "password": "Strong@123",
        "role": "supplier", "supplier_id": sid,
    })
    assert res.status_code == 201
    assert res.get_json()["user"]["supplier_id"] == sid


def test_admin_links_pending_supplier(client, db, hdr):
    sid = oid_of(db, "suppliers", "MedLine Wholesale")
    created = client.post("/auth/register", json={
        "name": "Pending Supplier", "email": "pending.supplier@demo.com", "password": "Strong@123",
        "role": "supplier", "supplier_id": sid,
    })
    assert created.status_code == 201
    user_id = created.get_json()["user"]["id"]
    token = login(client, "pending.supplier@demo.com", "Strong@123")
    blocked = client.get("/purchase-orders", headers=auth(token))
    assert blocked.status_code == 403

    linked = client.put(f"/users/{user_id}/link-supplier", headers=hdr["admin"], json={"supplier_id": sid})
    assert linked.status_code == 200
    assert linked.get_json()["user"]["supplier_id"] == sid
    assert linked.get_json()["user"]["requested_supplier_id"] is None

    allowed = client.get("/purchase-orders", headers=auth(token))
    assert allowed.status_code == 200
