"""Small hosted site acceptance: account signup, separate identities and persistence over reload."""
import io
import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults

from backend.wsgi import create_application


class PublicAccounts(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db=Path(tmp.name)/"host.sqlite3"
        self.origin="https://pilot.example.org"
        env=patch.dict(os.environ,{"APP_ORIGIN":self.origin,"INTERVIEWOS_PUBLIC_USERNAMES":"1",
                                   "INTERVIEWOS_SQLITE_JOURNAL":"DELETE"})
        env.start()
        self.addCleanup(env.stop)
        self.app=create_application(self.db)

    def call(self,method,path,data=None,cookie=""):
        body=json.dumps(data).encode() if data is not None else b""
        env={}
        setup_testing_defaults(env)
        env.update(REQUEST_METHOD=method,PATH_INFO="/api/"+path,CONTENT_TYPE="application/json",
                   CONTENT_LENGTH=str(len(body)),HTTP_HOST="pilot.example.org",HTTP_ORIGIN=self.origin,
                   HTTP_COOKIE=cookie,REMOTE_ADDR="192.0.2.1")
        env["wsgi.input"]=io.BytesIO(body)
        reply={}
        def start(status,headers):
            reply.update(status=int(status.split()[0]),headers=dict(headers))
        reply["data"]=json.loads(b"".join(self.app(env,start)))
        return reply

    def test_account_persists_while_claiming_no_email(self):
        opts=self.call("GET","auth/options")["data"]
        self.assertEqual((opts["local_registration"],opts["registration_identifier"]),(True,"username"))
        signup={"username":"Pilot_One","password":"long local password"}
        first=self.call("POST","auth/register",signup)
        self.assertEqual(first["status"],201,first)
        self.assertIn("Secure",first["headers"]["Set-Cookie"])
        self.assertIsNone(first["data"]["user"]["email"])
        self.assertEqual(first["data"]["user"]["username"],"pilot_one")
        self.assertEqual(self.call("POST","auth/register",dict(signup,username="owner@example.org"))["status"],422)
        self.assertEqual(self.call("POST","auth/register",dict(signup,username="PILOT_ONE"))["status"],409)
        cookie=first["headers"]["Set-Cookie"].split(";")[0]
        question="Explain one design decision."
        session=self.call("POST","sessions",{"mode":"custom","custom_questions":[question]},cookie)["data"]
        route="sessions/"+session["id"]
        finished=self.call("POST",route+"/answers",{"question_id":session["current_question_id"],
                           "event_id":"one-answer","text":"I indexed the table after timing queries."},cookie)
        self.assertEqual(finished["data"]["status"],"completed")
        self.app=create_application(self.db)
        self.assertEqual(self.call("GET",route+"/report",cookie=cookie)["data"]["answered"],1)
        self.assertEqual(self.call("POST","auth/login",{"login":"Pilot_One","password":signup["password"]})["status"],200)
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0],"delete")
        second=self.call("POST","auth/register",dict(signup,username="other_user"))
        self.assertEqual(self.call("GET",route,cookie=second["headers"]["Set-Cookie"].split(";")[0])["status"],404)

    def test_off_by_default_and_https_required(self):
        with patch.dict(os.environ,{"INTERVIEWOS_PUBLIC_USERNAMES":"0"}):
            self.app=create_application(self.db)
            self.assertFalse(self.call("GET","auth/options")["data"]["local_registration"])
            self.assertEqual(self.call("POST","auth/register",{"username":"newuser","password":"valid long password"})["status"],403)
        with patch.dict(os.environ,{"APP_ORIGIN":"http://pilot.example.org"}):
            with self.assertRaisesRegex(ValueError,"HTTPS"):
                create_application(self.db)

    def test_signup_budget(self):
        with closing(sqlite3.connect(self.db)) as db:
            from backend.auth import throttle
            db.isolation_level=None
            db.row_factory=sqlite3.Row
            for _ in range(8):
                throttle(db,"signup/ip/192.0.2.1",8,86400)
        r=self.call("POST","auth/register",{"username":"pilot_one","password":"long local password"})
        self.assertEqual(r["status"],429)
