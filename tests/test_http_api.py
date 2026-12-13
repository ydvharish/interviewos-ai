"""Exercise the HTTP parser, handler and SQLite. Set INTERVIEWOS_TEST_TCP=1 for loopback transport."""
import http.client
import io
import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import uuid
import zipfile
from http.cookiejar import CookieJar
from pathlib import Path
from unittest.mock import patch

from backend.app import create_server, Handler
from backend.resume import extract


class Wire:
    """A byte stream transport for environments that deny loopback connections."""
    def __init__(self, data):
        self.input = io.BytesIO(data)
        self.output = bytearray()
    def makefile(self, *args):
        return self.input
    def settimeout(self, *args):
        pass
    def sendall(self, value):
        self.output.extend(value)


class Client:
    def __init__(self, base, server):
        self.base = base
        self.server = server
        self.cookie = ""
        self.jar = CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def request(self, method, route, data=None, headers=None):
        body = data if isinstance(data,bytes) else json.dumps(data).encode() if data is not None else None
        headers = headers or {}
        if body is not None:
            headers.setdefault("Content-Type","application/json")
        if os.getenv("INTERVIEWOS_TEST_TCP") != "1":
            headers = {**headers, "Host": self.base.split("//")[1], "Content-Length":str(len(body or b""))}
            if self.cookie:
                headers["Cookie"] = self.cookie
            htext = "".join(f"{k}: {v}\r\n" for k,v in headers.items())
            wire = Wire(f"{method} /api/{route} HTTP/1.1\r\n{htext}\r\n".encode()+(body or b""))
            Handler(wire, ("127.0.0.1", 51501), self.server)
            response = http.client.HTTPResponse(Wire(bytes(wire.output)))
            response.begin()
            set_cookie = response.getheader("Set-Cookie")
            if set_cookie:
                self.cookie = set_cookie.split(";",1)[0]
            data = response.read()
            if response.headers.get_content_type()=="application/json":
                data = json.loads(data)
            return response.status, data
        req = urllib.request.Request(self.base+"/api/"+route,data=body,headers=headers,method=method)
        try:
            response = self.opener.open(req,timeout=15)
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            data = response.read()
            if response.headers.get_content_type()=="application/json":
                data=json.loads(data)
            return response.status,data

    def upload(self,route,filename,data,filetype):
        boundary = uuid.uuid4().hex
        body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\n"
            f"Content-Type: {filetype}\r\n\r\n").encode()+data+f"\r\n--{boundary}--\r\n".encode()
        return self.request("POST",route,body,{"Content-Type":f"multipart/form-data; boundary={boundary}"})

    def register(self, name="me"):
        return self.request("POST","auth/register",{"email":name+"@example.org","password":"correct long password","name":name})


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.server = create_server("127.0.0.1",0,Path(self.tmp.name)/"interview.sqlite")
        self.addCleanup(self.server.server_close)
        thread = threading.Thread(target=self.server.serve_forever,kwargs={"poll_interval":0.025},daemon=True)
        thread.start()
        self.addCleanup(self.server.shutdown)
        self.base = "http://127.0.0.1:"+str(self.server.server_port)
        self.client = Client(self.base,self.server)

    def test_auth_logout_and_data_delete(self):
        c = self.client
        self.assertEqual(c.request("GET","auth/me")[0],401)
        code, registered = c.register()
        self.assertEqual(code,201,registered)
        self.assertEqual(c.request("GET","auth/me"),(200,registered))
        self.assertEqual(c.request("POST","auth/logout")[0],200)
        self.assertEqual(c.request("GET","auth/me")[0],401)
        self.assertEqual(c.request("POST","auth/login",{"email":"me@example.org","password":"wrong"})[0],401)
        self.assertEqual(c.request("POST","auth/login",{"email":"me@example.org","password":"correct long password"})[0],200)
        self.assertEqual(c.request("GET","account/export")[0],200)
        self.assertEqual(c.request("DELETE","account")[0],200)
        self.assertEqual(c.request("GET","auth/me")[0],401)

    def test_password_change_revokes_old_session(self):
        c = self.client
        c.register()
        other = Client(self.base,self.server)
        other.request("POST","auth/login",{"email":"me@example.org","password":"correct long password"})
        status,result = c.request("PATCH","account/password",{"current_password":"correct long password","new_password":"another long password"})
        self.assertEqual(status,200,result)
        self.assertEqual(other.request("GET","auth/me")[0],401)
        self.assertEqual(c.request("GET","auth/me")[0],200)

    def test_origin_check(self):
        c = self.client
        self.assertEqual(c.request("POST","auth/register",{"email":"x@example.org","password":"correct long password"},
                                   {"Origin":"https://example.com"})[0],403)

    def test_resume_custom_and_pdf(self):
        c = self.client
        self.assertEqual(c.register()[0],201)
        code,prof = c.upload("resumes","profile.txt",b"Docker, Python and SQL developer.", "text/plain")
        self.assertEqual(code,201,prof)
        self.assertIn("Python",prof["skills"])
        code,duplicate = c.upload("resumes","profile.txt",b"Docker, Python and SQL developer.", "text/plain")
        self.assertEqual(prof["id"],duplicate["id"])
        code,session = c.request("POST","sessions",{"mode":"custom","custom_questions":["Explain transaction isolation."],"resume_id":prof["id"]})
        self.assertEqual(code,201,session)
        route = "sessions/"+session["id"]
        outsider = Client(self.base,self.server)
        outsider.register("another")
        for other in [route,route+"/report","resumes/"+prof["id"]]:
            self.assertEqual(outsider.request("GET",other)[0],404,other)
        payload = {"question_id":session["current_question_id"],"text":"Isolation separates simultaneous transactions.","event_id":str(uuid.uuid4())}
        code,saved = c.request("POST",route+"/answers",payload)
        self.assertEqual(code,200,saved)
        self.assertEqual(saved["status"],"completed")
        self.assertEqual(c.request("POST",route+"/answers",payload)[0],200)
        self.assertEqual(c.request("GET",route)[1]["answered"],1)
        code,report = c.request("GET",route+"/report")
        self.assertEqual(code,200,report)
        self.assertIn("overall_score",report)
        code,pdf = c.request("GET",route+"/report.pdf")
        self.assertEqual(code,200)
        self.assertTrue(pdf.startswith(b"%PDF"))
        self.assertEqual(c.request("GET",route+"/transcript")[0],200)

    def test_fallback_and_configuration(self):
        c = self.client
        c.register()
        payload = {"provider_mode":"cloud","mode":"auto","skills":["Python"],"max_questions":3}
        self.assertEqual(c.request("POST","sessions",payload)[0],422)
        with patch.dict(os.environ,{"AI_CLOUD_ENABLED":"0","GROQ_API_KEY":""}):
            code,session = c.request("POST","sessions",{**payload,"consent_cloud":True})
        self.assertEqual(code,201,session)
        self.assertEqual(session["admission"]["provider"],"offline")
        self.assertEqual(len(session["questions"]),3)
        prefix = "sessions/"+session["id"]
        self.assertEqual(c.request("POST",prefix+"/pause")[1]["status"],"paused")
        self.assertEqual(c.request("POST",prefix+"/resume")[1]["status"],"active")
        self.assertEqual(c.request("POST",prefix+"/finish")[0],200)
        self.assertEqual(c.request("GET","usage")[0],200)

    def test_mock_lifecycle_is_labeled(self):
        c = self.client
        c.register()
        with patch.dict(os.environ,{"APP_ENV":"development","ENABLE_MOCK_PROVIDER":"1"}):
            code,session=c.request("POST","sessions",{"mode":"auto","provider_mode":"mock","max_questions":1})
            self.assertEqual(code,201,session)
            self.assertEqual(session["config"]["provider"],"mock")
            route="sessions/"+session["id"]
            code,done=c.request("POST",route+"/answers",{"question_id":session["current_question_id"],
                "event_id":"mock-1","text":"A fixture answer."})
            self.assertEqual(code,200,done)
            status,report=c.request("GET",route+"/report")
            self.assertEqual(status,200,report)
            self.assertEqual(report["source"],"mock")
            self.assertIsNone(report["overall_score"])

    def test_selected_profile_skills_are_respected(self):
        c=self.client
        c.register()
        status,profile=c.upload("resumes","cv.txt",b"Using Docker, Python and SQL.","text/plain")
        self.assertEqual(status,201,profile)
        status,session=c.request("POST","sessions",{"mode":"auto","max_questions":2,"resume_id":profile["id"],"skills":["Docker"]})
        self.assertEqual(status,201,session)
        self.assertEqual(session["config"]["skills"],["Docker"])
        self.assertEqual(c.request("DELETE","sessions/"+session["id"])[0],200)
        self.assertEqual(c.request("GET","sessions/"+session["id"])[0],404)
        self.assertEqual(c.upload("resumes","cv.pdf",b"wrong","text/plain")[0],415)

    def test_bank_is_owner_scoped(self):
        c = self.client
        c.register()
        status,bank = c.request("POST","question-banks",{"name":"Backend","questions":[{"text":"Explain indexes."}]})
        self.assertEqual(status,201,bank)
        outsider = Client(self.base,self.server)
        outsider.register("peer")
        self.assertEqual(outsider.request("GET","question-banks"),(200,[]))
        self.assertEqual(outsider.request("DELETE","question-banks/"+bank["id"])[0],404)
        self.assertEqual(c.request("DELETE","question-banks/"+bank["id"])[0],200)


class FileTests(unittest.TestCase):
    def test_docx(self):
        stream = io.BytesIO()
        with zipfile.ZipFile(stream,"w") as archive:
            archive.writestr("word/document.xml",'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:t>Python and SQL developer</w:t></w:p></w:document>')
        self.assertIn("SQL",extract(stream.getvalue(),"cv.docx")[1])

    def test_pdf(self):
        from reportlab.pdfgen import canvas
        stream = io.BytesIO()
        pdf = canvas.Canvas(stream)
        pdf.drawString(30,60,"Python and SQL developer")
        pdf.save()
        self.assertIn("Python",extract(stream.getvalue(),"cv.pdf")[1])


if __name__=="__main__":
    unittest.main()
