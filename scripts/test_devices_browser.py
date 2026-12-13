"""Smoke-test device capture in an isolated Chromium profile with synthetic devices."""
import argparse
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import tempfile
from threading import Thread
import time


def run(browser):
    root = Path(__file__).resolve().parents[1]
    received = []

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            if self.path != "/test-result":
                self.send_error(404)
                return
            received.append(self.rfile.read(min(4096, int(self.headers["Content-Length"]))).decode())
            self.send_response(204)
            self.end_headers()

        def do_GET(self):
            if self.path != "/":
                if self.path not in ("/web/devices.js", "/web/pose.js", "/web/vision-runtime.js"):
                    self.send_error(404)
                    return
                return super().do_GET()
            template = (root / "tests" / "device-browser.html").read_text(encoding="utf-8")
            template = template.replace("</script>", "await fetch('/test-result',{method:'POST',body:report.textContent});</script>")
            data = template.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        url = f"http://127.0.0.1:{server.server_port}/"
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
            arguments = [browser, "--headless=new", "--no-first-run", "--disable-extensions",
                         "--disable-background-networking", "--disable-component-update",
                         "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                         "--autoplay-policy=no-user-gesture-required", "--user-data-dir=" + profile, url]
            process = subprocess.Popen(arguments, stdout=subprocess.DEVNULL)
            try:
                deadline = time.monotonic() + 30
                while time.monotonic() < deadline and not received and process.poll() is None:
                    time.sleep(0.2)
            finally:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                server.shutdown()
        result = received[0] if received else f"No browser result (exit {process.returncode})"
        print(result)
        return 0 if result.startswith("PASS ") else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("browser", help="Path to a Chrome/Chromium/Edge executable")
    browser = parser.parse_args().browser
    if os.environ.get("INTERVIEWOS_PLAYWRIGHT"):
        script = Path(__file__).with_name("test_devices_playwright.cjs")
        raise SystemExit(subprocess.call(["node", str(script), browser]))
    raise SystemExit(run(browser))
