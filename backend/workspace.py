"""Owner-scoped reusable banks, exports and operator-only aggregate metrics."""
import json
import os
import time
import uuid

from .auth import ApiError, string, transaction


def init_db(db):
    db.execute("CREATE INDEX IF NOT EXISTS finished_sessions ON interview_sessions(owner,finished_at)")


def operator(user):
    return user["id"] in {item.strip() for item in os.getenv("ADMIN_USER_IDS", "").split(",") if item.strip()}


def questions_from(body):
    raw = body.get("questions")
    if not isinstance(raw, list) or not 1 <= len(raw) <= 100:
        raise ApiError(422, "A bank must contain 1 to 100 questions.")
    result = []
    for item in raw:
        if not isinstance(item, dict):
            raise ApiError(422, "Each question must be an object.")
        result.append({
            "text": string(item.get("text"), "Question", 1500, 1),
            "skill": string(item.get("skill", ""), "Skill", 100),
            "expected_answer": string(item.get("expected_answer", ""), "Expected answer", 2000),
            "criteria": string(item.get("criteria", ""), "Criteria", 1000),
        })
    return result


def bank(row):
    return {"id": row["id"], "name": row["name"], "questions": json.loads(row["questions"]),
            "updated_at": row["updated_at"]}


def export_account(db, user):
    owner = user["id"]
    result = {"format_version": 1, "profile": {k: user[k] for k in ("id", "email", "name", "username", "login") if k in user}}
    for key, query in {
        "resumes": "SELECT id,filename,summary,skills,created_at FROM resumes WHERE owner_id=?",
        "consents": "SELECT sid,settings,created_at FROM interview_consents WHERE owner_id=?",
        "interviews": "SELECT * FROM interview_sessions WHERE owner=?",
        "answers": "SELECT a.* FROM interview_answers a JOIN interview_sessions s ON s.id=a.session_id WHERE s.owner=?",
        "questions": "SELECT q.* FROM interview_questions q JOIN interview_sessions s ON s.id=q.session_id WHERE s.owner=?",
        "events": "SELECT e.* FROM proctoring_events e JOIN interview_sessions s ON s.id=e.session_id WHERE s.owner=?",
    }.items():
        result[key] = [dict(row) for row in db.execute(query, (owner,))]
    result["banks"] = [bank(row) for row in db.execute("SELECT * FROM question_banks WHERE owner_id=?", (owner,))]
    return result


def dispatch(method, parts, user, db, body, providers):
    owner = user["id"]
    if parts == ["account", "export"] and method == "GET":
        with transaction(db):
            return 200, export_account(db, user)
    if parts == ["workspace"] and method == "GET":
        return 200, {"operator": operator(user), "id": owner}
    if parts == ["admin", "usage"] and method == "GET":
        if not operator(user):
            raise ApiError(403, "This view requires operator access.")
        counts = {row["status"]: row["count"] for row in db.execute(
            "SELECT status,COUNT(*) AS count FROM interview_sessions GROUP BY status")}
        size = db.execute("PRAGMA page_count").fetchone()[0] * db.execute("PRAGMA page_size").fetchone()[0]
        return 200, {"interviews_by_status": counts, "database_bytes": size, "provider_usage": providers.admin_status(),
                     "accounts": db.execute("SELECT COUNT(*) FROM users").fetchone()[0]}
    if not parts or parts[0] != "banks" or len(parts) > 2:
        return None
    if method == "GET" and len(parts) == 1:
        return 200, [bank(row) for row in db.execute(
            "SELECT * FROM question_banks WHERE owner_id=? ORDER BY updated_at DESC", (owner,))]
    if method == "POST" and len(parts) == 1:
        with transaction(db):
            if db.execute("SELECT COUNT(*) FROM question_banks WHERE owner_id=?", (owner,)).fetchone()[0] >= 50:
                raise ApiError(409, "This account already has 50 banks.")
            bid = str(uuid.uuid4())
            db.execute("INSERT INTO question_banks VALUES(?,?,?,?,?)", (bid, owner,
                       string(body.get("name"), "Bank name", 100, 1), json.dumps(questions_from(body)), time.time_ns() // 1000))
            return 201, bank(db.execute("SELECT * FROM question_banks WHERE owner_id=? AND id=?", (owner, bid)).fetchone())
    if len(parts) == 2:
        with transaction(db):
            row = db.execute("SELECT * FROM question_banks WHERE owner_id=? AND id=?", (owner, parts[1])).fetchone()
            if not row:
                raise ApiError(404, "Bank not found.")
            if method == "GET":
                return 200, bank(row)
            if method == "DELETE":
                db.execute("DELETE FROM question_banks WHERE owner_id=? AND id=?", (owner, parts[1]))
                return 200, {"deleted": True}
            if method == "PATCH":
                if body.get("updated_at") != row["updated_at"]:
                    raise ApiError(409, "The bank changed in another tab. Reload before saving.")
                db.execute("UPDATE question_banks SET name=?, questions=?, updated_at=? WHERE owner_id=? AND id=?",
                           (string(body.get("name"), "Bank name", 100, 1), json.dumps(questions_from(body)),
                            max(time.time_ns() // 1000, row["updated_at"] + 1), owner, parts[1]))
                return 200, bank(db.execute("SELECT * FROM question_banks WHERE owner_id=? AND id=?", (owner, parts[1])).fetchone())
    raise ApiError(405, "Method unavailable.")
