"""Install the pinned PDF.js text reader and its redistribution notices."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import tarfile
import tempfile
from urllib.request import urlopen


VERSION = "5.6.205"
REGISTRY = "https://registry.npmjs.org/pdfjs-dist"
ARCHIVE = f"{REGISTRY}/-/pdfjs-dist-{VERSION}.tgz"
INTEGRITY = "sha512-tlUj+2IDa7G1SbvBNN74UHRLJybZDWYom+k6p5KIZl7huBvsA4APi6mKL+zCxd3tLjN5hOOEE9Tv7VdzO88pfg=="
OUTPUT_DIGEST = "7d3de99d6b21972e034c261af66e8569c93d7bbd17ed29a875793a1f07bef019"
DEST = Path(__file__).resolve().parents[1] / "web/assets/resume"


def allowed(name):
    return name in {"build/pdf.min.mjs", "build/pdf.worker.min.mjs", "LICENSE", "cmaps/LICENSE"} or bool(
        re.fullmatch(r"cmaps/[a-zA-Z0-9_-]+\.bcmap", name)
    )


def fetch(url, maximum):
    with urlopen(url, timeout=60) as response:
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("Download exceeds the size limit")
    return data


def from_registry(stage):
    metadata = json.loads(fetch(f"{REGISTRY}/{VERSION}", 1_000_000))
    if (metadata["name"], metadata["version"], metadata["dist"]["integrity"], metadata["dist"]["tarball"]) != (
        "pdfjs-dist", VERSION, INTEGRITY, ARCHIVE
    ):
        raise ValueError("The registry does not match the pinned PDF.js release")
    archive = fetch(ARCHIVE, 32_000_000)
    if "sha512-" + base64.b64encode(hashlib.sha512(archive).digest()).decode() != INTEGRITY:
        raise ValueError("PDF.js archive integrity check failed")
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for member in tar:
            if not member.name.startswith("package/"):
                continue
            name = member.name.removeprefix("package/")
            if not allowed(name):
                continue
            if not member.isfile() or member.size > 3_000_000:
                raise ValueError("Unexpected PDF.js archive member")
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(member) as source, target.open("xb") as out:
                shutil.copyfileobj(source, out)


def from_directory(package, stage):
    metadata = json.loads((package / "package.json").read_text(encoding="utf-8"))
    if (metadata["name"], metadata["version"]) != ("pdfjs-dist", VERSION):
        raise ValueError("Local package version does not match the pinned release")
    for path in [package / "LICENSE", *(package / "build").glob("*.min.mjs"), *(package / "cmaps").iterdir()]:
        name = path.relative_to(package).as_posix()
        if allowed(name):
            out = stage / name
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, out)


def install(destination, package=None):
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        if package:
            from_directory(package, stage)
        else:
            from_registry(stage)
        files = sorted(p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_file())
        manifest = hashlib.sha256()
        for name in files:
            digest = hashlib.sha256((stage / name).read_bytes()).hexdigest()
            manifest.update(f"{name} {digest}\n".encode())
        if manifest.hexdigest() != OUTPUT_DIGEST:
            raise ValueError("Published browser files or license notices do not match their pinned digests")
        (stage / "versions.json").write_text(json.dumps({
            "package": "pdfjs-dist", "version": VERSION, "archive": ARCHIVE, "integrity": INTEGRITY,
            "files_sha256": OUTPUT_DIGEST, "files": len(files),
            "license_files": ["LICENSE", "cmaps/LICENSE"]
        }, indent=2) + "\n", encoding="utf-8")
        shutil.copytree(stage, destination, dirs_exist_ok=True)
    print(f"Installed PDF.js {VERSION} ({len(files)} verified files and notices) in {destination}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dest", type=Path, default=DEST)
    parser.add_argument("--package-dir", type=Path, help="Use an already installed, byte-matching pdfjs-dist package")
    args = parser.parse_args()
    try:
        install(args.dest, args.package_dir)
    except (OSError, ValueError, KeyError, tarfile.TarError) as error:
        parser.exit(1, f"PDF.js installation failed: {error}\n")
