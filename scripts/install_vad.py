"""Install the pinned WebRTC VAD package as same-origin, read-only browser assets."""
import argparse
import base64
import hashlib
import io
import json
import shutil
import tarfile
import tempfile
from pathlib import Path, PurePosixPath
from urllib.request import urlopen

VERSION = "2.0.7"
NAME = "@ozymandiasthegreat/vad"
REGISTRY = f"https://registry.npmjs.org/{NAME}"
TARBALL = f"{REGISTRY}/-/vad-{VERSION}.tgz"
DEST = Path(__file__).resolve().parents[1] / "web/assets/vad"


def fetch(url, maximum):
    with urlopen(url, timeout=30) as response:
        payload = response.read(maximum + 1)
    if len(payload) > maximum:
        raise ValueError("VAD asset exceeds its expected size")
    return payload


def install(destination):
    metadata = json.loads(fetch(f"{REGISTRY}/{VERSION}", 160_000))
    if metadata["name"] != NAME or metadata["version"] != VERSION:
        raise ValueError("Unexpected VAD package")
    payload = fetch(TARBALL, 2_000_000)
    integrity = "sha512-" + base64.b64encode(hashlib.sha512(payload).digest()).decode()
    if metadata["dist"]["integrity"] != integrity:
        raise ValueError("VAD package integrity mismatch")
    with tempfile.TemporaryDirectory() as scratch:
        stage = Path(scratch) / "vad"
        stage.mkdir()
        with tarfile.open(fileobj=io.BytesIO(payload), mode="r:gz") as archive:
            for entry in archive:
                parts = PurePosixPath(entry.name).parts
                if not entry.isfile() or not parts or parts[0] != "package" or ".." in parts:
                    continue
                relative = PurePosixPath(*parts[1:])
                legal = len(parts) == 2 and relative.name.upper().startswith(("LICENSE", "COPYING", "PATENTS", "AUTHORS", "NOTICE"))
                module = len(parts) > 2 and parts[1] in {"lib", "dist"} and relative.suffix in {".js", ".mjs", ".wasm", ".json"}
                if not (legal or module or str(relative) == "package.json"):
                    continue
                if entry.size > 2_000_000:
                    raise ValueError("Unexpectedly large VAD package member")
                target = stage / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(entry) as source:
                    target.write_bytes(source.read())
        if not (stage / "lib/embedded.js").is_file() or not any(p.name.upper().startswith("LICENSE") for p in stage.iterdir()):
            raise ValueError("VAD package is missing its embedded runtime or license")
        (stage / "versions.json").write_text(json.dumps({"package":NAME,"version":VERSION,"integrity":integrity,
                                                        "tarball":TARBALL}, indent=2) + "\n", encoding="utf8")
        destination.mkdir(parents=True, exist_ok=True)
        shutil.copytree(stage, destination, dirs_exist_ok=True)
        print(f"Installed {NAME}@{VERSION}: {sum(p.stat().st_size for p in stage.rglob('*') if p.is_file())} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dest", type=Path, default=DEST)
    install(parser.parse_args().dest)
