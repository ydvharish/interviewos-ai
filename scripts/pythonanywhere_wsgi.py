"""PythonAnywhere manual WSGI entry. Copy this file to the Web tab's WSGI path."""
import json
import os
import sys
from pathlib import Path


def configure(home):
    home = Path(home)
    project = home / "interviewos-ai"
    settings_file = home / ".config" / "interviewos" / "settings.json"
    allowed = {"INTERVIEWOS_PUBLIC_USERNAMES","APP_ORIGIN","GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","ADMIN_USER_IDS",
               "AI_CLOUD_ENABLED","GROQ_API_KEY","GROQ_MODEL","GEMINI_API_KEY","GEMINI_MODEL"}
    settings = {}
    if settings_file.exists():
        if os.name=="posix" and settings_file.stat().st_mode & 0o077:
            raise RuntimeError("Set permissions on settings.json to 600 before loading the app.")
        settings = json.loads(settings_file.read_text(encoding="utf8"))
        if not isinstance(settings,dict) or any(k not in allowed or not isinstance(v,str) for k,v in settings.items()):
            raise ValueError("Invalid hosting configuration.")
    db = home / ".local" / "share" / "interviewos" / "interviewos.sqlite3"
    env = {"APP_ORIGIN":"https://"+home.name.lower()+".pythonanywhere.com","COOKIE_SECURE":"1",
           "AI_CLOUD_ENABLED":"0","INTERVIEWOS_SQLITE_JOURNAL":"DELETE","INTERVIEWOS_DB":str(db),
           "INTERVIEWOS_PYTHON":str(home/".virtualenvs"/"interviewos"/"bin"/"python"),**settings}
    if not env["APP_ORIGIN"].startswith("https://"):
        raise ValueError("Configure the external HTTPS origin for this host.")
    return project,env


def load_application():
    project,env = configure(Path.home())
    os.environ.update(env)
    sys.path.insert(0,str(project))
    from backend.wsgi import application
    return application


application = load_application()
