"""Optional Google server-side login. Local accounts are never linked by claimed email."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time
import uuid
from http.cookies import SimpleCookie
from urllib.error import URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from .auth import ApiError, digest_token, string, throttle, transaction


SCHEMA = """
CREATE TABLE IF NOT EXISTS google_accounts (
    subject TEXT PRIMARY KEY, owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS oauth_attempts (
    state_hash TEXT PRIMARY KEY, verifier TEXT NOT NULL, expires_at INTEGER NOT NULL
);
"""


def configured():
    return all(os.getenv(key) for key in ("GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","APP_ORIGIN"))


def start(db):
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    now = int(time.time())
    with transaction(db):
        db.execute("DELETE FROM oauth_attempts WHERE expires_at<=?",(now,))
        db.execute("INSERT INTO oauth_attempts VALUES (?,?,?)",(digest_token(state),verifier,now+600))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    params = {"client_id":os.environ["GOOGLE_CLIENT_ID"],"response_type":"code","state":state,
              "redirect_uri":redirect_uri(),"scope":"openid email profile",
              "code_challenge":challenge,"code_challenge_method":"S256"}
    return state, "https://accounts.google.com/o/oauth2/v2/auth?"+urlencode(params)


def redirect_uri():
    return os.environ["APP_ORIGIN"].rstrip("/")+"/api/auth/google/callback"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def fetch_json(url, *, body=None, token=None):
    headers = {"Accept":"application/json"}
    if body:
        headers["Content-Type"]="application/x-www-form-urlencoded"
    if token:
        headers["Authorization"]="Bearer "+token
    req = Request(url,data=urlencode(body).encode() if body else None,headers=headers)
    try:
        with build_opener(NoRedirect()).open(req,timeout=10) as res:
            payload = res.read(32769)
        if len(payload)>32768:
            raise ValueError()
        data = json.loads(payload)
        if not isinstance(data,dict):
            raise ValueError()
        return data
    except (URLError,OSError,ValueError):
        raise ApiError(502,"Google sign-in could not complete. Start sign-in again.") from None


def complete(db,query,cookie_state):
    state = query.get("state",[""])[0]
    if (not isinstance(cookie_state,str) or not state or not state.isascii()
        or not hmac.compare_digest(cookie_state,state)):
        raise ApiError(403,"This sign-in attempt does not match this browser.")
    now = int(time.time())
    with transaction(db):
        row=db.execute("SELECT verifier FROM oauth_attempts WHERE state_hash=? AND expires_at>?",(digest_token(state),now)).fetchone()
        if not row:
            raise ApiError(403,"This sign-in attempt has expired. Start again.")
        db.execute("DELETE FROM oauth_attempts WHERE state_hash=?",(digest_token(state),))
    code = string(query.get("code",[""])[0],"Authorization code",4000,1)
    result = fetch_json("https://oauth2.googleapis.com/token",body={
        "code":code,"client_id":os.environ["GOOGLE_CLIENT_ID"],"client_secret":os.environ["GOOGLE_CLIENT_SECRET"],
        "redirect_uri":redirect_uri(),"grant_type":"authorization_code","code_verifier":row["verifier"]})
    access = result.get("access_token")
    if not isinstance(access,str) or not access or result.get("token_type","").lower()!="bearer":
        raise ApiError(502,"Google did not provide a valid access token.")
    identity = fetch_json("https://openidconnect.googleapis.com/v1/userinfo",token=access)
    if identity.get("email_verified") is not True:
        raise ApiError(403,"Google must verify this account's email.")
    email = string(identity.get("email"),"Email",254,3).casefold()
    subject = string(identity.get("sub"),"Google subject",255,1)
    name = string(identity.get("name") or email.split("@")[0],"Name",100,1)
    token = secrets.token_urlsafe(36)
    with transaction(db):
        matched = db.execute("SELECT owner_id FROM google_accounts WHERE subject=?", (subject,)).fetchone()
        if matched:
            owner = matched["owner_id"]
        else:
            if db.execute("SELECT 1 FROM users WHERE email=?",(email,)).fetchone():
                raise ApiError(409,"This email already has another sign-in method. Use that method.")
            owner = str(uuid.uuid4())
            # A random opaque password verifier prevents password-based access.
            db.execute("INSERT INTO users VALUES (?,?,?,?,?)",
                       (owner,email,name,base64.b64encode(secrets.token_bytes(80)).decode(),now))
            db.execute("INSERT INTO google_accounts VALUES (?,?)",(subject,owner))
        db.execute("INSERT INTO user_tokens VALUES (?,?,?)",(digest_token(token),owner,now+7*86400))
    return token
