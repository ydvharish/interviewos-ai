"""Evaluate a configured provider with synthetic interview answers and report measured tokens."""
import argparse
import json
import os
from pathlib import Path
import time
import uuid

from backend.providers import ProviderService


QUESTION = "How would you diagnose and improve a slow database query without changing its result?"
EXAMPLES = {
    "strong": ("Record representative latency and inspect EXPLAIN ANALYZE on a safe copy. Compare estimated "
               "and actual rows and identify scans or joins doing unnecessary work. Compare a selective "
               "composite index against a rewrite. Measure p95 before and after on the same workload, "
               "verify row counts and results, and consider write overhead before rollout."),
    "partial": "Inspect the SQL query and its plan, then consider an index for the columns in filters.",
    "off_topic": "The company organized a picnic last week. We played badminton and had lunch.",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--provider", choices=["local","groq","gemini"], default="local")
    parser.add_argument("--db", default=os.getenv("INTERVIEWOS_DB",str(Path(os.getenv("DATA_DIR","data"))/"interviewos.sqlite3")))
    args = parser.parse_args()
    Path(args.db).parent.mkdir(parents=True,exist_ok=True)
    service = ProviderService(args.db)
    owner, sid = "system:synthetic-benchmark", uuid.uuid4().hex
    plan = service.admit(owner,sid,args.provider,3)
    if plan["provider"] == "offline":
        print(json.dumps({"status":"blocked","reason":plan["reason"],"live_model_calls":0},indent=2))
        return 2
    # Use random opaque IDs. The language model never receives the expected labels or ordering.
    ids = {label:uuid.uuid4().hex for label in EXAMPLES}
    answers = sorted([{"question_id":ids[label],"question":QUESTION,"answer":answer,"skill":"SQL"}
                      for label,answer in EXAMPLES.items()],key=lambda row:row["question_id"])
    started=time.monotonic()
    try:
        result = service.generate(owner,sid,"rank-test","evaluation",{"answers":answers,"role":"Data engineer",
                                                                      "difficulty":"Intermediate"})
    finally:
        service.finish(owner,sid)
    if not result["available"]:
        print(json.dumps({"status":"unavailable","provider":plan["provider"],"reason":result["reason"]},indent=2))
        return 2
    feedback = result["data"]["feedback"]
    scores = {}
    for label, qid in ids.items():
        item = next(row for row in feedback if row["question_id"] == qid)
        values = [v for v in item["dimension_scores"].values() if v is not None]
        scores[label] = round(sum(values)/len(values),2) if values else None
    ordered = all(v is not None for v in scores.values()) and scores["strong"] > scores["partial"] > scores["off_topic"]
    with service._open() as db:
        metering = dict(db.execute("""SELECT model,input_tokens,output_tokens,reasoning_tokens FROM provider_ops
            WHERE owner=? AND sid=?""",(owner,sid)).fetchone())
    print(json.dumps({"status":"completed","provider":result["provider"],"model_metering":metering,
                      "latency_seconds":round(time.monotonic()-started,3),"scores":scores,
                      "expected_order_observed":ordered,"sample_size":3},indent=2))
    return 0 if ordered else 1


if __name__ == "__main__":
    raise SystemExit(main())
