"""PEP 3333 application using the same routes, identity checks and storage as the local server."""
import io
import os
import threading
from email.message import Message
from http import HTTPStatus
from urllib.parse import quote
from .app import Handler, build_runtime


class WsgiHandler(Handler):
    def __init__(self, runtime, environ):
        self.server = runtime
        self.command = environ["REQUEST_METHOD"].upper()
        self.path = quote(environ.get("PATH_INFO","/"), safe="/")
        if environ.get("QUERY_STRING"):
            self.path += "?"+environ["QUERY_STRING"]
        self.client_address = (environ.get("REMOTE_ADDR","local"),0)
        self.headers = Message()
        for key,value in environ.items():
            if key.startswith("HTTP_"):
                self.headers[key[5:].replace("_","-")] = value
        for key,name in (("CONTENT_LENGTH","Content-Length"),("CONTENT_TYPE","Content-Type")):
            if environ.get(key):
                self.headers[name]=environ[key]
        self.rfile = environ["wsgi.input"]
        self.wfile = io.BytesIO()
        self.response_headers = []

    def send_response(self, status, message=None):
        self.status = f"{status} {HTTPStatus(status).phrase}"

    def send_header(self, name, value):
        self.response_headers.append((name,value))

    def end_headers(self):
        pass


def create_application(db_path=None):
    runtime = build_runtime(int(os.getenv("PORT","8000")),db_path)
    def app(environ,start_response):
        handler = WsgiHandler(runtime,environ)
        handler.handle_request(handler.command)
        start_response(handler.status,handler.response_headers)
        return [handler.wfile.getvalue()]
    return app


_instance = None
_lock = threading.Lock()


def application(environ,start_response):
    global _instance
    with _lock:
        if _instance is None:
            _instance = create_application()
    return _instance(environ,start_response)
