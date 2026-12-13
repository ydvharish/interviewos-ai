"""Install the optional, local-only vision runtime from its publishers."""

import argparse
import base64
import hashlib
import io
import json
import shutil
import tarfile
import tempfile
from pathlib import Path
from urllib.request import urlopen

VERSION = "0.10.22-rc.20250304"
REGISTRY = "https://registry.npmjs.org/@mediapipe/tasks-vision"
MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/face_landmarker/"
             "face_landmarker/float16/1/face_landmarker.task")
MODEL_HASH = "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
PHONE_URL = ("https://storage.googleapis.com/mediapipe-models/object_detector/"
             "efficientdet_lite0/int8/1/efficientdet_lite0.tflite")
PHONE_HASH = "0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb"
DEFAULT_DEST = Path(__file__).resolve().parents[1] / "web" / "assets" / "vision"
REQUIRED = ("vision_bundle.mjs", "wasm/vision_wasm_internal.js",
            "wasm/vision_wasm_internal.wasm", "wasm/vision_wasm_nosimd_internal.js",
            "wasm/vision_wasm_nosimd_internal.wasm")


def download(url, maximum):
    with urlopen(url, timeout=60) as response:
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("Downloaded file exceeds its expected limit")
    return data


def install(destination):
    metadata = json.loads(download(f"{REGISTRY}/{VERSION}", 1_000_000))
    archive = download(f"{REGISTRY}/-/tasks-vision-{VERSION}.tgz", 64_000_000)
    checksum = base64.b64encode(hashlib.sha512(archive).digest()).decode("ascii")
    if metadata["version"] != VERSION or metadata["dist"]["integrity"] != f"sha512-{checksum}":
        raise ValueError("SDK integrity verification failed")
    model = download(MODEL_URL, 4_000_000)
    if hashlib.sha256(model).hexdigest() != MODEL_HASH:
        raise ValueError("Model integrity verification failed")
    phone = download(PHONE_URL, 5_000_000)
    if len(phone) != 4_602_795 or hashlib.sha256(phone).hexdigest() != PHONE_HASH:
        raise ValueError("EfficientDet-Lite0 object model integrity verification failed")
    with tempfile.TemporaryDirectory() as temporary:
        stage = Path(temporary)
        with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as package:
            notices = [member.name.removeprefix("package/") for member in package.getmembers()
                       if member.name in {"package/LICENSE", "package/LICENSE.txt", "package/NOTICE", "package/README.md"}]
            for relative in (*REQUIRED, *notices):
                member = package.getmember("package/" + relative)
                if not member.isfile() or member.size > 30_000_000:
                    raise ValueError("Unexpected SDK archive entry")
                path = stage / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                with package.extractfile(member) as source, path.open("wb") as writer:
                    shutil.copyfileobj(source, writer)
        (stage / "face_landmarker.task").write_bytes(model)
        (stage / "efficientdet_lite0_int8.tflite").write_bytes(phone)
        (stage / "versions.json").write_text(json.dumps({
            "sdk": VERSION, "sdk_integrity": metadata["dist"]["integrity"], "model": MODEL_URL,
            "model_sha256": MODEL_HASH, "phone_model": PHONE_URL,
            "phone_sha256": PHONE_HASH, "sdk_license": metadata.get("license")
        }, indent=2), encoding="utf-8")
        shutil.copytree(stage, destination, dirs_exist_ok=True)
    print(f"Installed verified vision assets in {destination}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dest", type=Path, default=DEFAULT_DEST)
    args = parser.parse_args()
    try:
        install(args.dest)
    except (OSError, ValueError, KeyError, tarfile.TarError) as exc:
        parser.exit(1, f"Vision installation failed: {exc}\n")
