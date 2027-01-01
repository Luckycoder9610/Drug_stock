"""GET/PUT /users/me (FR-1.5) and admin user management."""
from datetime import datetime

from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required
from pymongo.errors import DuplicateKeyError

from ..auth.validators import validate_register
from ..errors import ApiError
from ..extensions import bcrypt, get_db
from ..rbac import current_user, roles_required
from ..utils import iso_dt, parse_oid

bp = Blueprint("users", __name__, url_prefix="/users")


def serialize_user(u, resolve_names=False):
    out = {
        "id": str(u["_id"]),
        "name": u.get("name"),
        "email": u.get("email"),
        "role": u.get("role"),
        "branch_id": str(u["branch_id"]) if u.get("branch_id") else None,
        "supplier_id": str(u["supplier_id"]) if u.get("supplier_id") else None,
        "requested_supplier_id": str(u["requested_supplier_id"]) if u.get("requested_supplier_id") else None,
        "created_at": iso_dt(u.get("created_at")),
    }
    if resolve_names:
        db = get_db()
        out["branch_name"] = None
        out["supplier_name"] = None
        out["requested_supplier_name"] = None
        if u.get("branch_id"):
            b = db.branches.find_one({"_id": u["branch_id"]}, {"name": 1})
            out["branch_name"] = b["name"] if b else None
        if u.get("supplier_id"):
            s = db.suppliers.find_one({"_id": u["supplier_id"]}, {"name": 1})
            out["supplier_name"] = s["name"] if s else None
        if u.get("requested_supplier_id"):
            s = db.suppliers.find_one({"_id": u["requested_supplier_id"]}, {"name": 1})
            out["requested_supplier_name"] = s["name"] if s else None
    return out


def _load_me():
    user = current_user().load()
    if not user:
        raise ApiError(401, "UNAUTHORIZED", "User no longer exists")
    return user


@bp.get("/me")
@jwt_required()
def get_me():
    return jsonify({"user": serialize_user(_load_me(), resolve_names=True)})


@bp.put("/me")
@jwt_required()
def update_me():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise ApiError(400, "VALIDATION_ERROR", "Request body must be a JSON object")
    forbidden = [f for f in ("email", "role", "branch_id", "supplier_id", "requested_supplier_id") if f in body]
    if forbidden:
        raise ApiError(400, "VALIDATION_ERROR", "Email and role cannot be changed here",
                       {f: "Not editable" for f in forbidden})
    user = _load_me()
    updates, errors = {}, {}

    if "name" in body:
        name = body["name"].strip() if isinstance(body["name"], str) else ""
        if len(name) < 2:
            errors["name"] = "Name must be at least 2 characters"
        else:
            updates["name"] = name

    new_pw = body.get("new_password")
    if new_pw is not None:
        from ..auth.validators import validate_password  # local import avoids a cycle
        errors.update(validate_password(new_pw, "new_password"))
        cur = body.get("current_password")
        if not isinstance(cur, str) or not bcrypt.check_password_hash(user["password_hash"], cur):
            errors["current_password"] = "Current password is incorrect"
        if not errors:
            updates["password_hash"] = bcrypt.generate_password_hash(new_pw).decode("utf-8")

    if errors:
        raise ApiError(400, "VALIDATION_ERROR", "Please fix the highlighted fields", errors)
    if not updates:
        raise ApiError(400, "VALIDATION_ERROR", "Nothing to update (send name and/or new_password)")
    get_db().users.update_one({"_id": user["_id"]}, {"$set": updates})
    user.update(updates)
    return jsonify({"user": serialize_user(user, resolve_names=True),
                    "password_changed": "password_hash" in updates})


def _json_body():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise ApiError(400, "VALIDATION_ERROR", "Request body must be a JSON object")
    return body


@bp.get("")
@roles_required("admin")
def list_users():
    db = get_db()
    items = [serialize_user(u, resolve_names=True) for u in db.users.find().sort("email", 1)]
    return jsonify({"items": items, "total": len(items)})


@bp.post("")
@roles_required("admin")
def create_user():
    from ..auth.routes import hash_password

    body = _json_body()
    errors, clean = validate_register(body)
    if errors:
        raise ApiError(400, "VALIDATION_ERROR", "Please fix the highlighted fields", errors)

    db = get_db()
    doc = {**clean, "branch_id": None, "supplier_id": None, "requested_supplier_id": None}
    if clean["role"] == "pharmacist":
        bid = parse_oid(body.get("branch_id"), "branch_id")
        if not db.branches.find_one({"_id": bid}):
            raise ApiError(400, "VALIDATION_ERROR", "Unknown branch", {"branch_id": "Branch not found"})
        doc["branch_id"] = bid
    if clean["role"] == "supplier":
        sid = parse_oid(body.get("supplier_id"), "supplier_id")
        if not db.suppliers.find_one({"_id": sid}):
            raise ApiError(400, "VALIDATION_ERROR", "Unknown supplier", {"supplier_id": "Supplier not found"})
        doc["supplier_id"] = sid
    elif body.get("supplier_id"):
        raise ApiError(400, "VALIDATION_ERROR", "Only a supplier account can be linked to a company",
                       {"supplier_id": "Not a supplier"})

    if db.users.find_one({"email": clean["email"]}):
        raise ApiError(409, "EMAIL_EXISTS", "An account with this email already exists",
                       {"email": "Email already registered"})

    doc["password_hash"] = hash_password(body["password"])
    doc["created_at"] = datetime.utcnow()
    try:
        res = db.users.insert_one(doc)
    except DuplicateKeyError:
        raise ApiError(409, "EMAIL_EXISTS", "An account with this email already exists",
                       {"email": "Email already registered"})
    doc["_id"] = res.inserted_id
    return jsonify({"user": serialize_user(doc, resolve_names=True)}), 201


@bp.put("/<user_id>/link-supplier")
@roles_required("admin")
def link_supplier(user_id):
    db = get_db()
    user = db.users.find_one({"_id": parse_oid(user_id, "user_id")})
    if not user:
        raise ApiError(404, "NOT_FOUND", "User not found")
    if user.get("role") != "supplier":
        raise ApiError(400, "VALIDATION_ERROR", "Only a supplier account can be linked to a company",
                       {"role": "Not a supplier"})
    body = _json_body()
    sid = parse_oid(body.get("supplier_id"), "supplier_id")
    if not db.suppliers.find_one({"_id": sid}):
        raise ApiError(400, "VALIDATION_ERROR", "Unknown supplier", {"supplier_id": "Supplier not found"})
    db.users.update_one({"_id": user["_id"]}, {"$set": {"supplier_id": sid, "requested_supplier_id": None}})
    user["supplier_id"] = sid
    user["requested_supplier_id"] = None
    return jsonify({"user": serialize_user(user, resolve_names=True)})
