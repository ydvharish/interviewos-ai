"""SQLite-backed local account authentication. No SMTP or external identity dependency."""
import base64
import hashlib
import hmac
import json
import math
import re
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager


class ApiError(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status, self.detail = status, detail


SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    password_hash TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_tokens (
    digest TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS token_owner ON user_tokens(owner_id);
CREATE TABLE IF NOT EXISTS rate_windows (
    bucket TEXT PRIMARY KEY, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS resumes (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    digest TEXT NOT NULL, filename TEXT NOT NULL, summary TEXT NOT NULL,
    skills TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(owner_id,digest)
);
CREATE TABLE IF NOT EXISTS question_banks (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, questions TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS banks_owner ON question_banks(owner_id,updated_at);
CREATE TABLE IF NOT EXISTS interview_consents (
    sid TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    settings TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS consent_owner ON interview_consents(owner_id);
"""


def connect(db_path):
    conn = sqlite3.connect(db_path, timeout=12, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


@contextmanager
def transaction(db):
    db.execute("BEGIN IMMEDIATE")
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def string(value, label, maximum, minimum=0):
    if not isinstance(value, str) or not minimum <= len(value.strip()) <= maximum:
        raise ApiError(422, f"{label} must be between {minimum} and {maximum} characters.")
    return value.strip()


def throttle(db, bucket, limit, seconds):
    now = int(time.time())
    key = hashlib.sha256(bucket.encode()).hexdigest()
    with transaction(db):
        db.execute("DELETE FROM rate_windows WHERE window_start < ?", (now-86400,))
        row = db.execute("SELECT * FROM rate_windows WHERE bucket=?", (key,)).fetchone()
        if row and row["window_start"] + seconds > now:
            if row["attempts"] >= limit:
                raise ApiError(429, f"Too many requests. Try again in {max(1, math.ceil((row['window_start']+seconds-now)/60))} minute(s).")
            db.execute("UPDATE rate_windows SET attempts=attempts+1 WHERE bucket=?", (key,))
        else:
            db.execute("INSERT OR REPLACE INTO rate_windows VALUES (?,?,1)", (key,now))


def _hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64*1024**2)


def public_profile(row):
    login = row["email"]  # Existing databases use this unique column for the login identifier.
    has_email = "@" in login
    return {"id":row["id"], "name":row["name"], "login":login,
            "email":login if has_email else None, "username":None if has_email else login}


def authenticate(db, body, register, peer, username_registration=False):
    if register:
        field = "username" if username_registration else "email"
        raw = body.get(field)
    else:
        raw = body.get("login", body.get("username", body.get("email")))
    login = string(raw, "Login", 254, 3).lower()
    handle = re.fullmatch(r"[a-z][a-z0-9_-]{2,31}", login, flags=re.ASCII)
    email = re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", login)
    if register and username_registration and not handle:
        raise ApiError(422, "Use 3–32 letters, digits, underscores or hyphens, starting with a letter.")
    if register and not username_registration and not email:
        raise ApiError(422, "Enter a valid email address.")
    if not register and not (handle or email):
        raise ApiError(422, "Enter a username or email.")
    if email:
        login = login.casefold()
    password = body.get("password")
    if not isinstance(password, str) or not 1 <= len(password) <= 256:
        raise ApiError(422, "Enter a password of up to 256 characters.")
    throttle(db, "auth/ip/"+peer, 40, 900)
    throttle(db, "auth/account/"+login, 12, 600)
    if register:
        if len(password) < 10:
            raise ApiError(422, "Use at least 10 characters for your password.")
        name = string(body.get("name") or login.split("@")[0], "Display name", 100, 1)
        if username_registration:
            throttle(db,"signup/ip/"+peer,8,86400)
            throttle(db,"signup/total",100,86400)
        salt = secrets.token_bytes(16)
        encoded = base64.b64encode(salt + _hash(password, salt)).decode()
        try:
            db.execute("INSERT INTO users VALUES(?,?,?,?,?)",
                       (str(uuid.uuid4()),login,name,encoded,int(time.time())))
        except sqlite3.IntegrityError:
            raise ApiError(409, "This login is unavailable.") from None
    row = db.execute("SELECT * FROM users WHERE email=?", (login,)).fetchone()
    if not register:
        stored = base64.b64decode(row["password_hash"]) if row else bytes(80)
        actual = _hash(password, stored[:16])
        google_only = bool(row and db.execute("SELECT 1 FROM google_accounts WHERE owner_id=?", (row["id"],)).fetchone())
        if not hmac.compare_digest(actual, stored[16:]) or row is None or google_only:
            raise ApiError(401, "Login or password is incorrect.")
    token = secrets.token_urlsafe(36)
    now = int(time.time())
    with transaction(db):
        db.execute("DELETE FROM user_tokens WHERE expires_at <= ?", (now,))
        db.execute("INSERT INTO user_tokens VALUES(?,?,?)", (digest_token(token),row["id"],now+7*86400))
    return public_profile(row), token


def digest_token(value):
    return hashlib.sha256(value.encode()).hexdigest()


def identify(db, token):
    data = db.execute("""SELECT u.id,u.email,u.name FROM user_tokens t JOIN users u ON u.id=t.owner_id
                         WHERE t.digest=? AND t.expires_at>?""", (digest_token(token),int(time.time()))).fetchone()
    if not data:
        raise ApiError(401, "Sign in to access your workspace.")
    return public_profile(data)


def change_password(db,owner,body):
    if db.execute("SELECT 1 FROM google_accounts WHERE owner_id=?", (owner,)).fetchone():
        raise ApiError(403,"This account uses Google sign-in. Manage your credentials with Google.")
    new = body.get("new_password")
    old = body.get("current_password")
    if not isinstance(new,str) or not 10 <= len(new) <= 256 or not isinstance(old,str) or len(old)>256:
        raise ApiError(422,"Provide your current password and a new password of 10–256 characters.")
    throttle(db,"change-password/"+owner,12,600)
    row = db.execute("SELECT password_hash FROM users WHERE id=?", (owner,)).fetchone()
    stored = base64.b64decode(row["password_hash"])
    if not hmac.compare_digest(_hash(old,stored[:16]),stored[16:]):
        raise ApiError(403,"Current password did not match.")
    salt = secrets.token_bytes(16)
    encoded = base64.b64encode(salt+_hash(new,salt)).decode()
    token = secrets.token_urlsafe(36)
    with transaction(db):
        db.execute("UPDATE users SET password_hash=? WHERE id=?", (encoded,owner))
        db.execute("DELETE FROM user_tokens WHERE owner_id=?", (owner,))
        db.execute("INSERT INTO user_tokens VALUES(?,?,?)", (digest_token(token),owner,int(time.time())+7*86400))
    return token
