#!/usr/bin/env bash
# Opt-in Linux/amd64 smoke and HTTP interview measurement using one model pull.
set -euo pipefail
cd "$(dirname "$0")/.."

readonly image='ollama/ollama:0.6.8@sha256:6697852aa235e8fb4e1e77cfab9bbf70d51d3760cb0d266e9fb43cf2b8e44f66'
readonly model='qwen2.5:0.5b-instruct-q4_K_M'
readonly scratch="$(mktemp -d)"
container_id=''
cleanup() {
  if [[ -n "$container_id" ]]; then
    timeout 15s docker rm --force --volumes "$container_id" >/dev/null 2>&1 || true
  fi
  rm -f -- "$scratch/ledger.sqlite" "$scratch/ledger.sqlite-journal" "$scratch/ledger.sqlite-wal" "$scratch/ledger.sqlite-shm"
  rmdir -- "$scratch"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

timeout --kill-after=5s 240s docker pull --platform linux/amd64 "$image"
container_id="$(timeout 20s docker run --detach --rm --pull never --platform linux/amd64 \
  --cpus 2 --memory 3g --security-opt no-new-privileges --cap-drop ALL \
  --publish 127.0.0.1::11434 --env OLLAMA_NUM_PARALLEL=1 "$image")"
binding="$(timeout 10s docker port "$container_id" 11434/tcp)"
if [[ ! "$binding" =~ ^127\.0\.0\.1:[0-9]+$ ]]; then
  echo 'Expected one loopback-only Ollama listener.' >&2
  exit 2
fi
export OLLAMA_BASE_URL="http://$binding" OLLAMA_MODEL="$model"
export AI_CLOUD_ENABLED=0 AI_TIMEOUT_SECONDS=45
unset GROQ_API_KEY GEMINI_API_KEY ENABLE_MOCK_PROVIDER
for attempt in {1..15}; do
  if curl --noproxy '*' -fsS --max-time 1 "$OLLAMA_BASE_URL/api/version" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
curl --noproxy '*' -fsS --max-time 3 "$OLLAMA_BASE_URL/api/version" >/dev/null
timeout --kill-after=5s 150s docker exec "$container_id" ollama pull "$model"

smoke_status=0
timeout --kill-after=5s 75s python3 - "$scratch/ledger.sqlite" "$image" <<'PY' || smoke_status=$?
import json
import os
from contextlib import closing
from pathlib import Path
import sys
import time
from urllib.request import ProxyHandler, build_opener

from backend.providers import ProviderService

base, model = os.environ["OLLAMA_BASE_URL"], os.environ["OLLAMA_MODEL"]
local = build_opener(ProxyHandler({}))

def metadata(path):
    with local.open(base + path, timeout=3) as response:
        return json.load(response)

tag = next(item for item in metadata("/api/tags")["models"] if item["name"] == model)
digest = tag["digest"].removeprefix("sha256:")
if not digest.startswith("a8b0c5157701"):
    raise SystemExit("Model digest differs from the reviewed Ollama model card.")
if metadata("/api/version")["version"] != "0.6.8":
    raise SystemExit("Unexpected Ollama server version.")

service = ProviderService(Path(sys.argv[1]))
owner, session, operation = "synthetic-ci", "one-session", "followup:synthetic"
admission = service.admit(owner, session, "local", 1, reserve_audio=False)
if admission["provider"] != "ollama":
    raise SystemExit(f"Production adapter preflight failed: {admission['reason']}")
started = time.monotonic()
try:
    result = service.generate(owner, session, operation, "followup", {
        "role":"Software engineer", "difficulty":"beginner", "category":"technical", "skill":"Testing",
        "question":"How would you test a function that adds two integers?",
        "answer":"I would check positive numbers and also test zero.",
    })
finally:
    latency = round(time.monotonic()-started,3)
    service.finish(owner,session)
with closing(service._open()) as db:
    rows = db.execute("""SELECT input_tokens,output_tokens,reasoning_tokens,finished
                          FROM provider_ops WHERE owner=? AND sid=? AND op=?""",
                      (owner,session,operation)).fetchall()
metering=dict(rows[0]) if len(rows)==1 else {}
valid = result.get("available") is True and result["provider"] == "ollama"
measured = all(type(metering.get(k)) is int and metering[k]>0 for k in ("input_tokens","output_tokens"))
passed = valid and measured and metering.get("finished")==1
report = {
    "status":"passed" if passed else "failed", "model":model, "model_sha256":digest,
    "image":sys.argv[2], "provider":"ollama", "operation":"followup", "sample_count":1,
    "structured_output_valid":valid, "latency_seconds":latency, "usage":metering,
    "generated":result.get("data"), "reason":result.get("reason",""),
}
print("CI_LOCAL_MODEL_RESULT="+json.dumps(report,ensure_ascii=True,sort_keys=True),flush=True)
raise SystemExit(0 if passed else 1)
PY

timeout --kill-after=5s 145s python3 -m scripts.benchmark_local_interview
exit "$smoke_status"
