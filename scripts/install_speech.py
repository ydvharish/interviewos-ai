"""Package pinned browser WASM and an English ASR model as same-origin static assets."""
import argparse
import base64
import gzip
import hashlib
import io
import json
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path, PurePosixPath
from urllib.request import urlopen

VERSION = "0.0.8"
MODEL = "vosk-model-small-en-us-0.15"
MODEL_SHA = "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498"
MODEL_URLS = (
    f"https://alphacephei.com/vosk/models/{MODEL}.zip",
    f"https://huggingface.co/rhasspy/vosk-models/resolve/e7ac2109d134b5f2404ba95389b2fb51916d4cab/en/{MODEL}.zip",
)
REGISTRY = "https://registry.npmjs.org/vosk-browser"
DEFAULT_DEST = Path(__file__).resolve().parents[1] / "web" / "assets" / "speech"


def fetch(url, limit):
    with urlopen(url, timeout=65) as response:
        value = response.read(limit+1)
    if len(value)>limit:
        raise ValueError("Downloaded speech asset exceeds its expected size")
    return value


def model_bytes():
    for url in MODEL_URLS:
        try:
            data=fetch(url,48_000_000)
            if hashlib.sha256(data).hexdigest()!=MODEL_SHA:
                raise ValueError("English ASR model failed checksum verification")
            return data
        except (OSError,ValueError):
            if url==MODEL_URLS[-1]:
                raise


def package_model(data, target):
    with zipfile.ZipFile(io.BytesIO(data)) as source, target.open("wb") as outfile:
        with gzip.GzipFile(fileobj=outfile,mode="wb",filename="",mtime=0,compresslevel=5) as gz:
            with tarfile.open(fileobj=gz,mode="w|",format=tarfile.USTAR_FORMAT) as output:
                directories = set()
                for entry in sorted(source.infolist(),key=lambda item:item.filename):
                    old=PurePosixPath(entry.filename)
                    if old.parts[0]!=MODEL or ".." in old.parts or old.is_absolute():
                        raise ValueError("Unexpected Vosk archive structure")
                    if entry.is_dir():
                        continue
                    name=PurePosixPath("model",*old.parts[1:])
                    for parent in reversed(name.parents):
                        if str(parent)=="." or parent in directories:
                            continue
                        directory=tarfile.TarInfo(str(parent)+"/")
                        directory.type=tarfile.DIRTYPE
                        directory.mode=0o755
                        output.addfile(directory)
                        directories.add(parent)
                    info=tarfile.TarInfo(str(name))
                    info.size=entry.file_size
                    info.mode=0o644
                    with source.open(entry) as input_file:
                        output.addfile(info,input_file)


def install(dest):
    meta=json.loads(fetch(f"{REGISTRY}/{VERSION}",500_000))
    sdk=fetch(f"{REGISTRY}/-/vosk-browser-{VERSION}.tgz",12_000_000)
    digest="sha512-"+base64.b64encode(hashlib.sha512(sdk).digest()).decode()
    if meta["version"]!=VERSION or meta["dist"]["integrity"]!=digest:
        raise ValueError("Vosk browser package failed integrity verification")
    with tempfile.TemporaryDirectory() as temp:
        stage=Path(temp)
        with tarfile.open(fileobj=io.BytesIO(sdk),mode="r:gz") as package:
            js=package.getmember("package/dist/vosk.js")
            if not js.isfile() or not 1_000_000<js.size<10_000_000:
                raise ValueError("Unexpected WASM runtime")
            with package.extractfile(js) as source:
                (stage/"vosk.js").write_bytes(source.read())
            for name in ("LICENSE","LICENSE.txt","NOTICE","README.md"):
                if "package/"+name in package.getnames():
                    with package.extractfile("package/"+name) as source:
                        (stage/name).write_bytes(source.read())
        if not any((stage/name).is_file() for name in ("LICENSE","LICENSE.txt")):
            (stage/"LICENSE.txt").write_bytes(fetch("https://www.apache.org/licenses/LICENSE-2.0.txt",25_000))
        subprocess.run(['node',str(Path(__file__).with_name('package_speech_worker.cjs')),str(stage)],check=True)
        archive=stage/"english-0.15.tar.gz"
        package_model(model_bytes(),archive)
        manifest={"sdk":"vosk-browser","sdk_version":VERSION,"sdk_integrity":digest,
                  "model":MODEL,"language":"en-US","license":"Apache-2.0",
                  "model_source":MODEL_URLS[0],"source_sha256":MODEL_SHA,"archive_bytes":archive.stat().st_size,
                  "archive_sha256":hashlib.sha256(archive.read_bytes()).hexdigest()}
        (stage/"manifest.json").write_text(json.dumps(manifest,indent=2),encoding="utf-8")
        dest.mkdir(parents=True,exist_ok=True)
        for path in sorted(stage.iterdir(),key=lambda path:path.name=="manifest.json"):
            shutil.copy2(path,dest/path.name)
        print(f"Installed {MODEL} ({manifest['archive_bytes']:,} bytes) and browser WASM {VERSION}")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dest",type=Path,default=DEFAULT_DEST)
    try:
        install(parser.parse_args().dest)
    except (OSError,KeyError,ValueError,zipfile.BadZipFile,tarfile.TarError) as exc:
        parser.exit(1,f"Speech asset installation failed: {exc}\n")
