"""Exercise the installed face and phone models on blank and labelled images."""
import argparse
import hashlib
import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import tempfile
from threading import Event, Thread
from time import monotonic
from urllib.request import Request, urlopen

if __package__:
    from .install_vision import DEFAULT_DEST, MODEL_HASH, PHONE_HASH, REQUIRED, VERSION
else:
    from install_vision import DEFAULT_DEST, MODEL_HASH, PHONE_HASH, REQUIRED, VERSION

# "IPhone 4 - front.jpg" by K2025, CC0 1.0, supplied as an unmodified test fixture.
# https://commons.wikimedia.org/wiki/File:IPhone_4_-_front.jpg
PHONE_PHOTO = "https://upload.wikimedia.org/wikipedia/commons/9/95/IPhone_4_-_front.jpg"
# COCO validation photograph 168974 has a person and a labeled phone in view.
HELD_PHONE = "https://s3.amazonaws.com/images.cocodataset.org/val2017/000000168974.jpg"

PAGE = b"""<!doctype html><meta charset="utf-8"><title>Local vision test</title>
<canvas width="256" height="256"></canvas><script type="module" src="/check.js"></script>"""

CHECK = b"""
import {createCameraTracker,loadPhoneDetector} from './vision-runtime.js';
let detector;
const violations = [];
addEventListener('securitypolicyviolation', e => violations.push(e.blockedURI));
const started = performance.now();
let result;
try {
  detector = await createCameraTracker(true);
  if (!detector.phoneReady) throw Error('EfficientDet-Lite0 did not load.');
  const canvas = document.querySelector('canvas');
  const context = canvas.getContext('2d');
  context.fillStyle = '#808080';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const first=performance.now();
  const blank=detector.detect(canvas,first);
  const image=new Image();
  image.src='/phone.jpg';
  await image.decode();
  // Scale with original aspect ratio to the same class of frame as webcam input.
  canvas.width=480;
  canvas.height=Math.round(canvas.width*image.height/image.width);
  context.drawImage(image,0,0,canvas.width,canvas.height);
  // Include the complete phone with surrounding space as it would appear in a webcam.
  const sizes=[1,0.72,0.48,0.30];
  const observed=[];
  canvas.width=640; canvas.height=480;
  for (const [i,size] of sizes.entries()) {
    const scale=size*Math.min(canvas.width/image.width,canvas.height/image.height);
    const w=scale*image.width,h=scale*image.height;
    context.fillStyle='#a0a0a0';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
    observed.push(detector.detect(canvas,first+(i+1)*550).phone);
  }
  const held=new Image();
  held.src='/held.jpg'; await held.decode();
  const ratio=Math.min(canvas.width/held.width,canvas.height/held.height);
  context.fillStyle='#808080';context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(held,(canvas.width-held.width*ratio)/2,(canvas.height-held.height*ratio)/2,held.width*ratio,held.height*ratio);
  const heldPhone=detector.detect(canvas,first+3500).phone;
  const raw=await loadPhoneDetector();
  let labels;
  try {
    await raw.setOptions({categoryAllowlist:[],scoreThreshold:0.1,maxResults:6});
    labels=raw.detectForVideo(canvas,performance.now()).detections.map(d=>d.categories.map(c=>[c.categoryName,c.score]));
  } finally {raw.close();}
  result={faces:blank.count,blankPhone:blank.phone,photoPhone:heldPhone || observed.includes(true),heldPhone,observed,labels,
    elapsed_ms:Math.round(performance.now()-started)};
} catch (e) { result = {error:e.message || String(e)}; }
finally { detector?.close(); }
await new Promise(resolve => setTimeout(resolve, 30));
await fetch('/result', {method:'POST', headers:{'Content-Type':'application/json'},
  body:JSON.stringify({...result,violations})});
"""


def validate(assets):
    manifest = json.loads((assets / "versions.json").read_text(encoding="utf-8"))
    if manifest.get("sdk") != VERSION or manifest.get("model_sha256") != MODEL_HASH:
        raise ValueError("Asset manifest does not match the pinned runtime")
    data = (assets / "face_landmarker.task").read_bytes()
    if len(data) != 3_758_596 or hashlib.sha256(data).hexdigest() != MODEL_HASH:
        raise ValueError("Installed model bytes do not match the pinned Google model")
    phone = (assets / "efficientdet_lite0_int8.tflite").read_bytes()
    if len(phone) != 4_602_795 or hashlib.sha256(phone).hexdigest() != PHONE_HASH:
        raise ValueError("Installed phone model differs from the pinned version")
    for filename in REQUIRED:
        path = assets / filename
        if not path.is_file() or path.stat().st_size < 100:
            raise ValueError(f"Missing or empty SDK asset: {filename}")
        if filename.endswith(".wasm"):
            with path.open("rb") as binary:
                if binary.read(8) != b"\x00asm\x01\x00\x00\x00":
                    raise ValueError(f"Invalid WebAssembly header: {filename}")


def run(browser, assets, phone_image=None):
    validate(assets)
    if phone_image:
        photo = Path(phone_image).read_bytes()
    else:
        request = Request(PHONE_PHOTO, headers={"User-Agent":"InterviewOS-vision-test/1.0 (https://github.com/ydvharish/interviewos-ai)"})
        with urlopen(request, timeout=25) as response:
            photo = response.read(2_000_001)
    if len(photo) > 2_000_000 or not photo.startswith(b"\xff\xd8"):
        raise ValueError("The positive fixture must be a labelled JPEG of a cell phone under 2 MB")
    with urlopen(Request(HELD_PHONE,headers={'User-Agent':'InterviewOS-model-test/1.0'}),timeout=25) as response:
        held=response.read(2_000_001)
    if len(held)>2_000_000 or not held.startswith(b'\xff\xd8'):
        raise ValueError('Invalid labeled validation photograph')
    files = {"/"+s: assets.parents[1]/s for s in ("vision-runtime.js", "pose.js")}
    for name in (*REQUIRED, "face_landmarker.task", "efficientdet_lite0_int8.tflite"):
        files["/assets/vision/" + name] = assets / name
    visited = set()
    violations, results = [], []
    completed = Event()
    policy = ("default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; "
              "img-src 'self' data: blob:; worker-src 'none'; form-action 'none'; "
              "base-uri 'none'; report-uri /violation")

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            if self.path == "/":
                data, mime = PAGE, "text/html"
            elif self.path == "/check.js":
                data, mime = CHECK, "text/javascript"
            elif self.path == "/phone.jpg":
                data, mime = photo, "image/jpeg"
            elif self.path == '/held.jpg':
                data, mime = held, 'image/jpeg'
            elif self.path in files:
                source = files[self.path]
                data = source.read_bytes()
                mime = ("text/javascript" if source.suffix in {".js", ".mjs"}
                        else mimetypes.guess_type(source.name)[0] or "application/octet-stream")
                visited.add(self.path)
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Security-Policy", policy)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            if self.path not in {"/violation", "/result"}:
                self.send_error(404)
                return
            raw = self.rfile.read(min(16_384, int(self.headers.get("Content-Length", "0"))))
            if self.path == "/violation":
                violations.append(raw.decode("utf-8", "replace"))
            else:
                results.append(json.loads(raw))
            self.send_response(204)
            self.end_headers()
            if self.path == "/result":
                completed.set()

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
            arguments = [browser, "--headless=new", "--no-first-run", "--disable-background-networking",
                         "--disable-component-update", "--disable-extensions", "--enable-unsafe-swiftshader",
                         "--user-data-dir=" + profile, f"http://127.0.0.1:{server.server_port}/"]
            proc = subprocess.Popen(arguments, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                deadline = monotonic() + 60
                while monotonic() < deadline and not completed.wait(0.25) and proc.poll() is None:
                    pass
            finally:
                if proc.poll() is None:
                    proc.terminate()
                try:
                    proc.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait(timeout=4)
                server.shutdown()
    if not results:
        raise RuntimeError(f"Chromium returned no inference result; requested files: {sorted(visited)}; CSP: {violations}")
    result = results[0]
    if result.get("faces") != 0 or result.get("error"):
        raise RuntimeError(f"Expected zero faces in the blank image: {result}")
    if result.get("blankPhone") is not False or result.get("heldPhone") is not True:
        raise RuntimeError(f"Expected no phone in blank frame and a phone in labelled photograph: {result}")
    if violations or result.get("violations"):
        raise RuntimeError(f"Browser content-security policy blocked a runtime request: {violations or result['violations']}")
    required = {"/vision-runtime.js", "/assets/vision/face_landmarker.task", "/assets/vision/vision_bundle.mjs",
                "/assets/vision/efficientdet_lite0_int8.tflite"}
    if not required <= visited or not any(p.endswith(".wasm") for p in visited):
        raise RuntimeError(f"Missing expected local SDK/model requests: {sorted(visited)}")
    print(f"PASS MediaPipe {VERSION}: zero faces and phones on blank frame; cell phone found in "
          f"labelled handheld photograph. Isolated product image detections: {result['observed']}. Local model test took {result['elapsed_ms']} ms; external runtime requests: 0.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("browser", help="Path to installed Chrome/Chromium")
    parser.add_argument("--phone-image", help="Use a local, rights-cleared JPEG with a visible phone instead of the CC0 fixture download")
    args = parser.parse_args()
    try:
        run(args.browser, DEFAULT_DEST, args.phone_image)
    except (OSError, ValueError, RuntimeError) as exc:
        parser.exit(1, f"Vision smoke test failed: {exc}\n")
