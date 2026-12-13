"""Smoke test the deployment entry point without opening a TCP connection."""
from io import BytesIO
import json
import os
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults
from backend.wsgi import create_application


class WsgiTests(unittest.TestCase):
    def test_deployment_entry_and_cookie_session(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ,{"PORT":"8000","APP_ORIGIN":"http://localhost:8000"}):
            app=create_application(Path(tmp)/"w.sqlite")
            def call(method,route,body=None,cookie=""):
                payload=json.dumps(body).encode() if body is not None else b""
                env={}
                setup_testing_defaults(env)
                env.update(PATH_INFO=route,REQUEST_METHOD=method,HTTP_HOST="localhost:8000",HTTP_COOKIE=cookie,
                           CONTENT_LENGTH=str(len(payload)),CONTENT_TYPE="application/json")
                env["wsgi.input"]=BytesIO(payload)
                result={}
                def begin(status,headers):
                    result.update(status=status,headers=dict(headers))
                result["data"]=json.loads(b"".join(app(env,begin)))
                return result
            self.assertEqual(call("GET","/api/health")["status"],"200 OK")
            created=call("POST","/api/auth/register",{"email":"test@example.org","password":"long local password"})
            self.assertEqual(created["status"],"201 Created")
            cookie=created["headers"]["Set-Cookie"].split(";",1)[0]
            self.assertEqual(call("GET","/api/auth/me",cookie=cookie)["data"],created["data"])
