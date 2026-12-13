"""In-process HTTP test transport for machines that cannot open loopback sockets."""
import base64
import io
import json
import sys
from urllib.parse import urlsplit
from backend.wsgi import create_application

app = create_application()
print("8000", flush=True)
for line in sys.stdin:
    req = json.loads(line)
    url = urlsplit(req["url"])
    body = base64.b64decode(req["body"])
    environ = {"REQUEST_METHOD": req["method"], "PATH_INFO": url.path, "QUERY_STRING": url.query,
               "REMOTE_ADDR": "127.0.0.1", "HTTP_HOST": url.netloc, "wsgi.input": io.BytesIO(body),
               "CONTENT_LENGTH": str(len(body))}
    for key,value in req["headers"].items():
        name = key.upper().replace("-", "_")
        if name == "CONTENT_TYPE":
            environ[name] = value
        elif name != "CONTENT_LENGTH":
            environ["HTTP_"+name] = value
    result = {"id": req["id"]}
    def start(status, headers):
        result.update(status=int(status.split()[0]), headers=dict(headers))
    result["body"] = base64.b64encode(b"".join(app(environ,start))).decode()
    print(json.dumps(result), flush=True)

