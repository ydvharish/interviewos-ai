"""InterviewOS local HTTP application. Launch from the project root with python -m backend.app."""
import contextlib
import email.policy
import json
import logging
import mimetypes
import os
import threading
import time
import uuid
from email.parser import BytesParser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, unquote, urlsplit

from . import auth, core, google_auth, pdf_report, providers, resume, workspace
from .auth import ApiError, string

ROOT = Path(__file__).resolve().parents[1]
JSON_LIMIT = 512 * 1024
UPLOAD_LIMIT = 8 * 1024 * 1024
LOG = logging.getLogger("interviewos")
TERMINAL = {"completed","terminated","expired"}
COOKIE = "interviewos_session"


def list_strings(value, label, count=40, length=100):
    if not isinstance(value,list) or len(value)>count:
        raise ApiError(422, f"{label} must be a list of at most {count} items.")
    return list(dict.fromkeys(string(v,label,length,1) for v in value))


class Handler(BaseHTTPRequestHandler):
    server_version = "InterviewOS"
    sys_version = ""
    timeout = 25

    def log_message(self, fmt, *args):
        # Keep tokens, query strings, uploaded names and answers out of logs.
        pass

    def do_GET(self): self.handle_request("GET")
    def do_POST(self): self.handle_request("POST")
    def do_PATCH(self): self.handle_request("PATCH")
    def do_DELETE(self): self.handle_request("DELETE")
    def do_HEAD(self): self.handle_request("HEAD")

    def send_data(self, status, value, mime=None):
        data = value if isinstance(value, bytes) else json.dumps(value, ensure_ascii=False,allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime or "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Cache-Control","no-store" if self.is_api else "no-cache")
        self.send_header("Referrer-Policy","same-origin")
        self.send_header("Permissions-Policy","camera=(self), microphone=(self), geolocation=()")
        if urlsplit(self.path).path == "/assets/speech/vosk-worker.js" and status == 200:
            # Emscripten's generated decoder bindings compile functions inside this static worker.
            self.send_header("Content-Security-Policy","default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self' data:; worker-src 'none'")
        else:
            self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'")
        for key,val in self.extra_headers:
            self.send_header(key,val)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def cookie(self, token, ttl):
        value = f"{COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={ttl}"
        if self.server.secure_cookie:
            value += "; Secure"
        self.extra_headers.append(("Set-Cookie",value))

    def read_body(self):
        if self.headers.get("Transfer-Encoding"):
            raise ApiError(400,"Use a Content-Length for the request.")
        try:
            size = int(self.headers.get("Content-Length","0"))
        except ValueError:
            raise ApiError(400,"Invalid request size.") from None
        ctype = self.headers.get("Content-Type","")
        multipart = ctype.split(";",1)[0].lower() == "multipart/form-data"
        if not 0 <= size <= (UPLOAD_LIMIT+16_384 if multipart else JSON_LIMIT):
            raise ApiError(413,"Request body exceeds the limit.")
        if not size:
            return {}
        raw = self.rfile.read(size)
        if len(raw) != size:
            raise ApiError(400,"Incomplete request body.")
        if multipart:
            if len(ctype)>256:
                raise ApiError(400,"Invalid multipart header.")
            packet = BytesParser(policy=email.policy.default).parsebytes(
                b"Content-Type: "+ctype.encode("ascii")+b"\r\nMIME-Version: 1.0\r\n\r\n"+raw)
            if not packet.is_multipart() or len(packet.get_payload())>12:
                raise ApiError(400,"Invalid multipart form.")
            result = {}
            for part in packet.iter_parts():
                name = part.get_param("name", header="content-disposition")
                value = part.get_payload(decode=True)
                if not name or not isinstance(value,bytes) or name in result:
                    raise ApiError(400,"Invalid multipart field.")
                result[name] = (part.get_filename(),part.get_content_type(),value) if part.get_filename() else value.decode()
            return result
        if ctype.split(";",1)[0].strip().lower() != "application/json":
            raise ApiError(415,"Use application/json or a multipart upload.")
        try:
            value = json.loads(raw)
        except (ValueError,UnicodeError,RecursionError):
            raise ApiError(400,"Invalid JSON request.") from None
        if not isinstance(value,dict):
            raise ApiError(422,"Expected a JSON object.")
        return value

    def check_origin(self):
        host = (self.headers.get("Host") or "").lower()
        if host not in self.server.hosts:
            raise ApiError(403,"Unrecognized host. Configure APP_ORIGIN for this deployment.")
        if self.command in ("GET","HEAD"):
            return
        origin = self.headers.get("Origin")
        allowed = self.server.origins
        if self.headers.get("Sec-Fetch-Site") == "cross-site" or (origin and origin.rstrip("/").lower() not in allowed):
            raise ApiError(403,"Use the application on the same origin.")

    def handle_request(self, method):
        self.extra_headers = []
        path = unquote(urlsplit(self.path).path)
        parts = [p for p in path.split("/") if p]
        self.is_api = parts[:1] == ["api"]
        try:
            self.check_origin()
            if not self.is_api:
                if method not in ("GET","HEAD"):
                    raise ApiError(405,"Method not allowed.")
                web = ROOT / "web"
                target = (web / (path.lstrip("/") or "index.html")).resolve()
                if not target.is_relative_to(web) or any(p.startswith(".") for p in parts):
                    raise ApiError(404,"File not found.")
                if not target.is_file() and not target.suffix:
                    target = web / "index.html"
                if not target.is_file():
                    raise ApiError(404,"File not found.")
                mime = {".js":"application/javascript",".mjs":"application/javascript",".wasm":"application/wasm",".task":"application/octet-stream"}.get(target.suffix) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                self.send_data(200,target.read_bytes(),mime)
                return
            with contextlib.closing(auth.connect(self.server.db_path)) as db:
                result = self.api(db, method, parts[1:])
                self.send_data(*result)
        except (ApiError,core.DomainError) as exc:
            self.send_data(exc.status,{"detail":exc.detail})
        except (UnicodeError, RecursionError):
            self.send_data(400,{"detail":"Invalid input encoding or nesting."})
        except (BrokenPipeError,ConnectionResetError,TimeoutError):
            return
        except Exception:
            LOG.exception("Local API request failed")
            self.send_data(500,{"detail":"The server could not complete the request. Saved answers are retained."})

    def api(self, db, method, parts):
        if method == "GET" and parts == ["health"]:
            db.execute("SELECT 1")
            return 200,{"status":"ok","storage":"sqlite","service":"interviewos-ai"}
        cookies = SimpleCookie()
        cookies.load(self.headers.get("Cookie",""))
        token = cookies[COOKIE].value if COOKIE in cookies else ""
        if method=="GET" and parts==["auth","options"]:
            return 200,{"google":google_auth.configured(),"local_registration":self.server.allow_registration,
                        "registration_identifier":"username" if self.server.public_usernames else "email"}
        if method=="GET" and parts[:2]==["auth","google"]:
            if not google_auth.configured():
                raise ApiError(503,"Google login has not been configured.")
            suffix = "; Secure" if self.server.secure_cookie else ""
            if parts==["auth","google"]:
                canonical = os.environ["APP_ORIGIN"].rstrip("/")
                if self.headers.get("Host","").lower() != urlsplit(canonical).netloc.lower():
                    self.extra_headers.append(("Location",canonical+"/api/auth/google"))
                    return 303,b"","text/plain"
                auth.throttle(db,"google/"+self.client_address[0],30,900)
                state, location = google_auth.start(db)
                self.extra_headers.append(("Set-Cookie","interviewos_oauth="+state+"; Path=/api/auth/google; SameSite=Lax; HttpOnly; Max-Age=600"+suffix))
            elif parts==["auth","google","callback"]:
                state = cookies["interviewos_oauth"].value if "interviewos_oauth" in cookies else ""
                token = google_auth.complete(db,parse_qs(urlsplit(self.path).query),state)
                self.cookie(token,7*86400)
                self.extra_headers.append(("Set-Cookie","interviewos_oauth=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0"+suffix))
                location = "/"
            else:
                raise ApiError(404,"Unknown login route.")
            self.extra_headers.append(("Location",location))
            return 303,b"","text/plain"
        if method == "POST" and parts in (["auth","login"],["auth","register"]):
            register = parts[-1] == "register"
            if register and not self.server.allow_registration:
                raise ApiError(403,"Local registration is disabled for this deployment. Use Google sign-in.")
            user, token = auth.authenticate(db,self.read_body(),register,self.client_address[0],self.server.public_usernames)
            self.cookie(token,7*86400)
            return (201 if register else 200), {"user":user}
        user = auth.identify(db,token)
        owner = user["id"]
        # Serialize mutations for the same local account. This also prevents deletion
        # racing a slow integration request for that account on this single-node server.
        if method not in ("GET","HEAD"):
            lock = self.server.user_locks[hash(owner) % len(self.server.user_locks)]
            with lock:
                auth.identify(db,token)
                return self.authenticated(db,method,parts,user,token)
        return self.authenticated(db,method,parts,user,token)

    def authenticated(self,db,method,parts,user,token):
        owner = user["id"]
        if method not in ("GET","HEAD"):
            auth.throttle(db,"write/"+owner,360,60)
        body = self.read_body() if method in ("POST","PATCH","DELETE") else {}
        if parts == ["auth","me"] and method=="GET":
            return 200,{"user":user}
        if parts == ["auth","logout"] and method=="POST":
            db.execute("DELETE FROM user_tokens WHERE digest=?", (auth.digest_token(token),))
            self.cookie("",0)
            return 200,{"ok":True}
        if parts == ["account","password"] and method=="PATCH":
            token = auth.change_password(db,owner,body)
            self.cookie(token,7*86400)
            return 200,{"updated":True}
        if parts == ["account"]:
            if method=="PATCH":
                user["name"] = string(body.get("name"),"Display name",100,1)
                db.execute("UPDATE users SET name=? WHERE id=?", (user["name"],owner))
                return 200,{"user":user}
            if method=="DELETE":
                self.server.provider.delete_user_data(owner)
                with auth.transaction(db):
                    core.delete_user_data(db,owner)
                    db.execute("DELETE FROM users WHERE id=?", (owner,))
                self.cookie("",0)
                return 200,{"deleted":True}
        if parts == ["usage"] and method=="GET":
            return 200,self.server.provider.status(owner)
        if parts[:1]==["resumes"]:
            return self.resumes(db,method,parts,body,owner)
        if parts[:1]==["sessions"]:
            return self.sessions(db,method,parts,body,owner)
        if parts[:1]==["question-banks"]:
            parts = ["banks",*parts[1:]]
        result = workspace.dispatch(method,parts,user,db,body,self.server.provider)
        if result is not None:
            if parts==["account","export"]:
                self.extra_headers.append(("Content-Disposition",'attachment; filename="interviewos-export.json"'))
            return result
        raise ApiError(404,"API endpoint not found.")

    def resumes(self,db,method,parts,body,owner):
        if len(parts)==1:
            if method=="GET":
                rows = db.execute("SELECT * FROM resumes WHERE owner_id=? ORDER BY created_at DESC", (owner,))
                return 200,[resume.resume_dict(row) for row in rows]
            if method=="POST":
                uploaded = body.get("file")
                if not isinstance(uploaded,tuple):
                    raise ApiError(422,"Choose a resume file.")
                auth.throttle(db,"resume/"+owner,30,3600)
                return 201,resume.save(db,owner,uploaded[2],uploaded[0],uploaded[1])
        if len(parts)==2:
            row = db.execute("SELECT * FROM resumes WHERE id=? AND owner_id=?", (parts[1],owner)).fetchone()
            if not row:
                raise ApiError(404,"Resume not found.")
            data = resume.resume_dict(row)
            if method=="GET":
                return 200,data
            if method=="DELETE":
                db.execute("DELETE FROM resumes WHERE id=? AND owner_id=?", (parts[1],owner))
                return 200,{"deleted":True}
            if method=="PATCH":
                skills = list_strings(body.get("skills",data["skills"]),"Skills")
                summary = string(body.get("summary",data["summary"]),"Summary",1500)
                db.execute("UPDATE resumes SET skills=?,summary=? WHERE id=? AND owner_id=?", (json.dumps(skills),summary,parts[1],owner))
                return 200,{**data,"skills":skills,"summary":summary}
        raise ApiError(405,"Unsupported resume operation.")

    def new_session(self,db,owner,body):
        mode = body.get("provider_mode","offline")
        if mode not in ("offline","cloud","groq","gemini","mock","local","ollama"):
            raise ApiError(422,"Unknown provider mode.")
        if mode in ("cloud","groq","gemini") and body.get("consent_cloud") is not True:
            raise ApiError(422,"Cloud processing requires your consent.")
        if mode == "gemini" and body.get("consent_secondary") is not True:
            raise ApiError(422,"Confirm that Gemini may receive this interview content.")
        if body.get("proctoring") and body.get("consent_camera") is not True:
            raise ApiError(422,"Proctoring requires consent before the session starts.")
        config = {k:v for k,v in body.items() if k not in {"provider","engine","admission_reason"}}
        if body.get("resume_id"):
            rid = string(body["resume_id"],"Resume ID",128,1)
            row = db.execute("SELECT skills FROM resumes WHERE owner_id=? AND id=?", (owner,rid)).fetchone()
            if not row:
                raise ApiError(404,"Resume not found.")
            config["skills"] = list_strings(body["skills"],"Skills") if "skills" in body else json.loads(row["skills"])
        if body.get("job_description"):
            desc = string(body["job_description"],"Job description",8000)
            if body.get("include_job_skills") is True or (not config.get("skills") and not body.get("resume_id")):
                config["skills"] = list(dict.fromkeys(list_strings(config.get("skills",[]),"Skills")+resume.infer_skills(desc)))[:40]
        clean, custom, custom_count = core.validate_config(config)
        if any(s["status"] in ("active","paused") for s in core.list_sessions(db,owner)):
            raise ApiError(409,"Finish or resume your existing interview first.")
        sid = str(uuid.uuid4())
        count = clean["max_questions"]
        engine = self.server.provider
        admission = engine.admit(owner,sid,mode,count)
        try:
            generated = None
            needed = 0 if clean["mode"]=="custom" else count-custom_count
            while needed and admission["provider"]!="offline":
                selected = admission["provider"]
                plan = engine.generate(owner,sid,"plan:"+selected,"questions",{**clean,"count":needed})
                if plan["available"]:
                    generated = plan["data"]["questions"]
                    break
                admission = engine.fallback(owner,sid,count,selected,body.get("consent_secondary") is True)
            config.update(provider=admission["provider"],provider_mode=admission["mode"],
                          engine=admission["provider"],admission_reason=admission["reason"])
            settings = {"provider_mode":mode,"admitted_provider":admission["provider"],
                        "cloud":body.get("consent_cloud") is True,"secondary":body.get("consent_secondary") is True,
                        "proctoring":body.get("consent_camera") is True}
            with auth.transaction(db):
                snapshot = core.create_session(db,owner,config,questions=generated,session_id=sid)
                db.execute("INSERT INTO interview_consents VALUES(?,?,?,?)", (sid,owner,json.dumps(settings),int(time.time())))
            return {**snapshot,"admission":admission}
        except Exception:
            engine.finish(owner,sid)
            raise

    def evaluate_session(self,db,owner,snapshot,attempt):
        sid = snapshot["id"]
        report = core.get_report(db,owner,sid)
        config = snapshot["config"]
        provider = config.get("provider","offline")
        if provider=="offline" or snapshot["status"] not in TERMINAL or not snapshot["answered"]:
            return report
        if report.get("source") == provider:
            return report
        answers = [{"question_id":q["id"],"question":q["text"],"skill":q["skill"],"answer":q["answer"],
                    "expected_answer":q.get("expected_answer",""),"criteria":q.get("criteria",[])}
                   for q in report["questions"] if q["status"]=="answered"]
        engine = self.server.provider
        try:
            # Retries for an existing interview must keep its previously consented provider.
            admission = engine.admit(owner,sid,provider,config["max_questions"],reserve_audio=False)
            if admission["provider"]!=provider:
                return {**report,"evaluation_notice":admission["reason"]}
            result = engine.generate(owner,sid,"evaluate:"+attempt,"evaluation",{**config,"answers":answers})
            if not result["available"]:
                return {**report,"evaluation_notice":result["reason"]}
            return core.save_evaluation(db,owner,sid,result["data"]["feedback"],provider)
        finally:
            engine.finish(owner,sid)

    def sessions(self,db,method,parts,body,owner):
        if len(parts)==1:
            if method=="POST":
                auth.throttle(db,"create/"+owner,30,3600)
                return 201,self.new_session(db,owner,body)
            if method=="GET":
                return 200,core.list_sessions(db,owner)
        if len(parts) not in (2,3):
            raise ApiError(404,"Interview route not found.")
        sid = parts[1]
        snapshot = core.get_session(db,owner,sid)
        engine = self.server.provider
        if len(parts)==2 and method=="GET":
            return 200,snapshot
        if len(parts)==2 and method=="DELETE":
            engine.delete_session_data(owner,sid)
            with auth.transaction(db):
                core.delete_session(db,owner,sid)
                db.execute("DELETE FROM interview_consents WHERE owner_id=? AND sid=?", (owner,sid))
            return 200,{"deleted":True}
        action = parts[-1]
        if action in ("report","report.pdf","transcript") and method=="GET":
            report = core.get_report(db,owner,sid)
            if action=="report.pdf":
                self.extra_headers.append(("Content-Disposition",'attachment; filename="interview-report.pdf"'))
                return 200,pdf_report.render(report,snapshot),"application/pdf"
            if action=="transcript":
                content = "\n\n".join(q["text"]+"\n"+(q["answer"] or "[Unanswered]") for q in snapshot["questions"])
                self.extra_headers.append(("Content-Disposition",'attachment; filename="interview-transcript.txt"'))
                return 200,content.encode(),"text/plain; charset=utf-8"
            return 200,report
        if method!="POST":
            raise ApiError(405,"Unsupported session operation.")
        if action=="evaluate":
            if snapshot["status"] not in TERMINAL:
                raise ApiError(409,"Finish your interview before requesting a final evaluation.")
            attempt = string(body.get("operation_id","first"),"Operation ID",100,1)
            return 200,self.evaluate_session(db,owner,snapshot,attempt)
        if action in ("pause","resume"):
            return 200,core.transition(db,owner,sid,action)
        if action=="transcribe":
            if snapshot["status"]!="active":
                raise ApiError(409,"Transcription requires an active interview.")
            uploaded = body.get("file")
            if not isinstance(uploaded,tuple):
                raise ApiError(422,"Choose a WAV audio file.")
            op_id = string(body.get("operation_id"),"Operation ID",100,1)
            if snapshot["config"].get("provider")=="ollama" or body.get("local")=="true":
                from .local_stt import transcribe
                local = transcribe(uploaded[2])
                return 200,{"available":True,"provider":"faster-whisper","reason":"",**local}
            return 200,engine.transcribe(owner,sid,"asr:"+op_id,uploaded[2],uploaded[1])
        if action=="events":
            updated = core.record_event(db,owner,sid,body)
        elif action=="finish":
            updated = core.finish_session(db,owner,sid)
        elif action=="answers":
            updated = core.submit_answer(db,owner,sid,body)
            current = next((q for q in updated["questions"] if q["id"]==updated["current_question_id"]),None)
            previous = next((q for q in updated["questions"] if q["id"]==body.get("question_id")),None)
            if (current and previous and current["source"]=="followup" and
                previous["position"]+1==current["position"] and updated["config"].get("provider")!="offline"):
                prompt = {**updated["config"],"question":previous["text"],"answer":previous["answer"],"skill":previous["skill"],"question_language":current["language"]}
                generated = engine.generate(owner,sid,"followup:"+previous["id"],"followup",prompt)
                if generated["available"]:
                    updated = core.replace_next_auto(db,owner,sid,current["id"],generated["data"])
        else:
            raise ApiError(404,"Interview route not found.")
        if updated["status"] in TERMINAL and snapshot["status"] not in TERMINAL:
            try:
                report = self.evaluate_session(db,owner,updated,"first")
                if report.get("evaluation_notice"):
                    updated["evaluation_notice"] = report["evaluation_notice"]
            except (core.DomainError,ValueError,RuntimeError,OSError):
                LOG.warning("Provider evaluation unavailable; saved answers and local report retained")
                updated["evaluation_notice"] = "Provider evaluation is unavailable. The practice report is ready."
            finally:
                engine.finish(owner,sid)
        return 200,updated


def build_runtime(port,db_path=None):
    db_path = Path(db_path or os.getenv("INTERVIEWOS_DB") or Path(os.getenv("DATA_DIR",str(ROOT/"data")))/"interviewos.sqlite3")
    db_path.parent.mkdir(parents=True,exist_ok=True)
    with contextlib.closing(auth.connect(db_path)) as db:
        journal_mode = os.getenv("INTERVIEWOS_SQLITE_JOURNAL","WAL").upper()
        if journal_mode not in {"WAL","DELETE"}:
            raise ValueError("INTERVIEWOS_SQLITE_JOURNAL must be WAL or DELETE.")
        actual = db.execute("PRAGMA journal_mode="+journal_mode).fetchone()[0]
        if actual.upper() != journal_mode:
            raise RuntimeError(f"Storage does not support the requested SQLite journal mode {journal_mode}.")
        db.executescript(auth.SCHEMA)
        db.executescript(google_auth.SCHEMA)
        core.init_db(db)
        workspace.init_db(db)
    svc = providers.ProviderService(str(db_path))
    server = SimpleNamespace()
    server.db_path = str(db_path)
    server.provider = svc
    app_origin = os.getenv("APP_ORIGIN","").lower().rstrip("/")
    server.user_locks = [threading.RLock() for _ in range(64)]
    local_origin = not app_origin or urlsplit(app_origin).hostname in {"127.0.0.1","localhost","::1"}
    server.public_usernames = os.getenv("INTERVIEWOS_PUBLIC_USERNAMES")=="1"
    if server.public_usernames and not app_origin.startswith("https://"):
        raise ValueError("Public username registration requires an explicit HTTPS APP_ORIGIN.")
    server.allow_registration = local_origin or server.public_usernames
    server.origins = {f"http://localhost:{port}",f"http://127.0.0.1:{port}"}
    if app_origin:
        parsed = urlsplit(app_origin)
        if parsed.scheme not in ("http","https") or not parsed.netloc or parsed.path or parsed.query or parsed.fragment or parsed.username:
            raise ValueError("APP_ORIGIN must be an HTTP(S) origin.")
        server.origins.add(app_origin)
    server.hosts = {urlsplit(origin).netloc for origin in server.origins}
    server.secure_cookie = os.getenv("COOKIE_SECURE","").lower() in ("1","true") or app_origin.startswith("https://")
    return server


def create_server(host="127.0.0.1",port=8000,db_path=None):
    server = ThreadingHTTPServer((host,port),Handler)
    try:
        runtime = build_runtime(server.server_address[1],db_path)
        server.__dict__.update(vars(runtime))
        return server
    except BaseException:
        server.server_close()
        raise


def main():
    logging.basicConfig(level=logging.INFO)
    server = create_server(os.getenv("HOST","127.0.0.1"),int(os.getenv("PORT","8000")))
    LOG.info("InterviewOS listening on %s:%d",*server.server_address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__=="__main__":
    main()
