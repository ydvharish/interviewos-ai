"""Measure one synthetic interview using a loopback HTTP application and a real local Ollama server."""
from collections import Counter
from contextlib import closing
from http.cookiejar import CookieJar
import json
import os
from pathlib import Path
import secrets
import sqlite3
import tempfile
import threading
import time
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener

from backend.app import create_server


ANSWERS = (
    "I would write unit tests for typical values and boundary cases, then run them before changing the implementation.",
    "I would reproduce the observed result with a small failing example, inspect the cause, and add a regression test.",
    "I would measure the behavior against a baseline, explain the tradeoff, and verify the result using an independent test.",
)


def measure_session(request, database):
    started = time.monotonic()
    request("POST", "auth/register", {"name":"Synthetic benchmark","email":"benchmark@example.invalid",
                                      "password":secrets.token_urlsafe(24)})
    initial = request("POST", "sessions", {
        "title":"Synthetic Python interview","role":"Junior Python developer","skills":["Python","Testing"],
        "difficulty":"beginner","category":"technical","mode":"auto","provider_mode":"local",
        "consent_cloud":False,"consent_secondary":False,"consent_camera":False,"max_questions":3,
        "duration_minutes":10,"followups":False,"proctoring":False,
    })
    sid = initial["id"]
    path = "sessions/"+sid
    state = initial
    submitted = {}
    for index, answer in enumerate(ANSWERS, start=1):
        question_id = state["current_question_id"]
        if not question_id or question_id in submitted:
            raise RuntimeError("The benchmark lost its current question before all answers were saved.")
        submitted[question_id] = answer
        state = request("POST", path+"/answers", {"question_id":question_id, "text":answer,
                                                  "event_id":f"synthetic-answer-{index}"})
    restored = request("GET",path)
    report = request("GET",path+"/report")
    elapsed = round(time.monotonic()-started,3)
    saved_answers = {q["id"]:q.get("answer") for q in restored["questions"]}
    reported_answers = {q["question_id"]:q.get("answer") for q in report["questions"]}
    persisted = (restored["status"]=="completed" and report["answered"]==3 and report["total"]==3
                 and saved_answers==submitted and reported_answers==submitted)

    with closing(sqlite3.connect(database)) as db:
        db.row_factory = sqlite3.Row
        # A fresh app database isolates this interview from the preceding single-call smoke.
        rows = db.execute("""SELECT op,provider,model,input_tokens,output_tokens,reasoning_tokens,budget,
                             finished,result FROM provider_ops WHERE sid=? ORDER BY started,op""",(sid,)).fetchall()
    operations = []
    for row in rows:
        outcome = json.loads(row["result"]) if row["result"] else {}
        operations.append({"operation":row["op"],"provider":row["provider"],"model":row["model"],
                           "input_tokens":row["input_tokens"],"output_tokens":row["output_tokens"],
                           "reasoning_tokens":row["reasoning_tokens"],"accounted_tokens":row["budget"],
                           "finished":bool(row["finished"]),"schema_accepted":outcome.get("available"),
                           "failure_reason":outcome.get("reason","")})
    measured = [op for op in operations if type(op["input_tokens"]) is int and type(op["output_tokens"]) is int]
    all_metered = bool(operations) and len(measured)==len(operations)
    inputs = [op["input_tokens"] for op in operations if type(op["input_tokens"]) is int]
    outputs = [op["output_tokens"] for op in operations if type(op["output_tokens"]) is int]
    known_input = sum(inputs)
    known_output = sum(outputs)
    model_called = any(op["provider"]=="ollama" and op["finished"]
                       and op["input_tokens"]>0 and op["output_tokens"]>0 for op in measured)
    passed = persisted and model_called
    return {
        "status":"passed" if passed else "failed","requested_mode":"auto","requested_provider":"ollama",
        "question_count":3,"answered":report["answered"],"answers_verified_from_session_and_report":persisted,
        "admitted_provider":initial["admission"]["provider"],"admission_notice":initial["admission"].get("reason",""),
        "plan_question_sources":dict(Counter(q["source"] for q in initial["questions"])),
        "evaluation_source":report["source"],"evaluation_notice":state.get("evaluation_notice",""),
        "practice_score":report.get("overall_score"),"elapsed_seconds":elapsed,
        "model_operations":len(operations),"metered_operations":len(measured),"all_operations_metered":all_metered,
        "interview_input_tokens":known_input if operations and len(inputs)==len(operations) else None,
        "interview_output_tokens":known_output if operations and len(outputs)==len(operations) else None,
        "interview_total_tokens":known_input+known_output if all_metered else None,
        "measured_input_subtotal":known_input,"measured_output_subtotal":known_output,
        "measured_subtotal_tokens":known_input+known_output,"operations":operations,
    }


def main():
    if not os.getenv("OLLAMA_MODEL"):
        raise SystemExit("Set OLLAMA_MODEL to an installed local model before running this benchmark.")
    os.environ.update(AI_CLOUD_ENABLED="0",APP_ORIGIN="",COOKIE_SECURE="0")
    with tempfile.TemporaryDirectory(prefix="interviewos-model-run-") as directory:
        db = Path(directory)/"interview.sqlite"
        with create_server("127.0.0.1",0,db) as server:
            worker = threading.Thread(target=server.serve_forever,kwargs={"poll_interval":0.1},daemon=True)
            worker.start()
            origin = f"http://127.0.0.1:{server.server_port}"
            http = build_opener(ProxyHandler({}),HTTPCookieProcessor(CookieJar()))

            def request(method, path, payload=None):
                data = None if payload is None else json.dumps(payload).encode()
                req = Request(origin+"/api/"+path, data=data, method=method,
                              headers={"Origin":origin,"Content-Type":"application/json"})
                with http.open(req,timeout=60) as response:
                    return json.load(response)

            try:
                result = measure_session(request,db)
            finally:
                server.shutdown()
                worker.join(timeout=2)
    print("CI_LOCAL_INTERVIEW_RESULT="+json.dumps(result,ensure_ascii=True,sort_keys=True),flush=True)
    return 0 if result["status"]=="passed" else 1


if __name__=="__main__":
    raise SystemExit(main())
