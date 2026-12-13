"""Offline contract and accounting tests. No credentials or model server required."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import socket
import sqlite3
import tempfile
import threading
import unittest
from unittest.mock import patch
import wave

from backend import providers


class ProviderTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = str(Path(temp.name) / "ledger.sqlite")
        self.service = providers.ProviderService(self.path)
        settings = patch.dict(os.environ, {"AI_CLOUD_ENABLED":"1", "GROQ_API_KEY":"unit-fixture",
                                           "GEMINI_API_KEY":"fixture", "GEMINI_MODEL":"test-model"})
        settings.start()
        self.addCleanup(settings.stop)
        self.real_probe=providers._probe_model
        probe=patch.object(providers,"_probe_model",return_value=None)
        self.probe=probe.start()
        self.addCleanup(probe.stop)
        self.question = {"question":"How do you test it?","skill":"Testing"}
        self.payload = {"role":"Developer","skills":["Python"],"count":1}

    def test_missing_configuration_falls_back_without_http(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(providers,"_http") as http:
            for mode in ["cloud","local","gemini","mock"]:
                self.assertEqual(self.service.admit("a",mode,mode,5)["mode"],"offline")
            http.assert_not_called()

    def test_cloud_requires_explicit_operator_opt_in(self):
        with patch.dict(os.environ,{"AI_CLOUD_ENABLED":"0"}):
            result = self.service.admit("u","s","cloud",5)
            self.assertEqual(result["mode"],"offline")

    def test_atomic_admission_with_competing_owners(self):
        with patch.dict(os.environ,{"GROQ_TPD":"10000"}), ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda n: self.service.admit(str(n),str(n),"cloud",10),[1,2]))
        self.assertEqual(sorted(r["mode"] for r in results),["cloud","offline"])
        self.assertEqual(sum(i["tokens"] for i in self.service.admin_status()["reservations"]),8000)

    def test_admission_expiry_and_explicit_release(self):
        with patch.dict(os.environ,{"GROQ_TPD":"10000"}):
            self.service.admit("a","s1","cloud",10)
            self.service.finish("a","s1")
            self.assertEqual(self.service.admit("b","s2","cloud",10)["mode"],"cloud")
            with closing(sqlite3.connect(self.path)) as db, db:
                db.execute("UPDATE provider_sessions SET expires=1")
            self.assertEqual(self.service.admit("c","s3","cloud",10)["mode"],"cloud")

    def test_persistent_replay_and_usage_reconciliation(self):
        self.service.admit("a","s","cloud",10)
        response = json.dumps({"questions":[self.question]})
        with patch.object(providers,"_invoke",return_value=(response,(42,20,3),{})) as invoke:
            one = self.service.generate("a","s","plan","questions",self.payload)
            self.assertTrue(one["available"])
            restarted = providers.ProviderService(self.path)
            self.assertEqual(one,restarted.generate("a","s","plan","questions",self.payload))
            self.assertFalse(restarted.generate("a","s","plan","questions",{"count":2})["available"])
            self.assertFalse(restarted.generate("b","s","plan","questions",self.payload)["available"])
            self.assertEqual(invoke.call_count,1)
        usage = self.service.status("a")["usage"][0]
        self.assertEqual((usage["requests"],usage["charged_tokens"],usage["reasoning_tokens"]),(1,62,3))
        self.assertEqual(self.service.status("b")["usage"],[])

    def test_parallel_replay_dispatches_once(self):
        self.service.admit("a","s","cloud",10)
        with patch.object(providers,"_invoke",return_value=(json.dumps(self.question),(3,4,None),{})) as invoke:
            with ThreadPoolExecutor(4) as pool:
                results=list(pool.map(lambda _:self.service.generate("a","s","follow1","followup",{}),range(4)))
        self.assertTrue(any(r["available"] for r in results))
        self.assertEqual(invoke.call_count,1)

    def test_rate_limit_persists_and_no_cross_provider_data_transfer(self):
        self.service.admit("a","s","cloud",10)
        error = providers.ProviderError("Provider rate limit reached.",37,{"retry-after":"37"})
        with patch.object(providers,"_invoke",side_effect=error) as invoke:
            self.assertFalse(self.service.generate("a","s","p","questions",self.payload)["available"])
            restarted=providers.ProviderService(self.path)
            self.assertFalse(restarted.generate("a","s","other","questions",self.payload)["available"])
            self.assertEqual(restarted.admit("b","s2","cloud",10)["mode"],"offline")
            self.assertEqual(invoke.call_count,1)
        self.assertEqual(self.service.admin_status()["health"][0]["headers"]["retry-after"],"37")

    def test_reserved_evaluation_call_and_invalid_model_outputs(self):
        self.service.admit("a","s","cloud",1)
        with patch.object(providers,"_invoke",return_value=(json.dumps(self.question),(10,8,None),{})) as invoke:
            self.assertTrue(self.service.generate("a","s","f1","followup",{})["available"])
            self.assertFalse(self.service.generate("a","s","f2","followup",{})["available"])
            bad={"answers":[{"question_id":"q1","question":"Explain","answer":"Example"}]}
            self.assertFalse(self.service.generate("a","s","ev","evaluation",bad)["available"])
            self.assertEqual(invoke.call_count,2)

    def test_question_and_evaluation_schema(self):
        with self.assertRaises(ValueError):
            providers._validated("questions",{"questions":[self.question]*2},{"count":2})
        evaluation={"feedback":[{"question_id":"q1","feedback":"Explain the outcome.",
                                 "dimension_scores":dict.fromkeys(providers._DIMENSIONS,65)}],"summary":"Practice summary"}
        expected={"answers":[{"question_id":"q1"}]}
        self.assertEqual(providers._validated("evaluation",evaluation,expected),evaluation)
        evaluation["feedback"][0]["dimension_scores"]["clarity"]=True
        with self.assertRaises(ValueError):
            providers._validated("evaluation",evaluation,expected)

    def test_mock_mode_requires_development(self):
        with patch.dict(os.environ,{"ENABLE_MOCK_PROVIDER":"1","APP_ENV":"production"}):
            self.assertEqual(self.service.admit("a","s","mock",2)["mode"],"offline")
        with patch.dict(os.environ,{"ENABLE_MOCK_PROVIDER":"1","APP_ENV":"development"}):
            self.assertEqual(self.service.admit("a","s2","mock",2)["mode"],"mock")
            self.assertEqual(self.service.generate("a","s2","plan","questions",self.payload)["provider"],"mock")

    def test_real_loopback_ollama_http_contract(self):
        outer=self
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                outer.assertEqual(self.path,"/api/chat")
                data=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                outer.assertFalse(data["stream"])
                outer.assertNotIn("Authorization",self.headers)
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({"message":{"content":json.dumps(outer.question)},
                                             "prompt_eval_count":15,"eval_count":6}).encode())
            def log_message(self,*args):
                pass
        with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server:
            thread=threading.Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                try:
                    with socket.create_connection(server.server_address,timeout=2):
                        pass
                except PermissionError as exc:
                    self.skipTest(f"Local TCP connections are forbidden here ({exc.errno})")
                with patch.dict(os.environ,{"OLLAMA_MODEL":"http-fixture","OLLAMA_BASE_URL":
                                           f"http://127.0.0.1:{server.server_port}"}):
                    self.service.admit("a","s","local",3)
                    result=self.service.generate("a","s","follow","followup",{})
                    self.assertEqual(result["data"],self.question,result["reason"])
            finally:
                server.shutdown()
                thread.join()

    def test_ollama_transport_shape_and_usage(self):
        with patch.dict(os.environ,{"OLLAMA_MODEL":"fixture", "OLLAMA_BASE_URL":"http://localhost:11434"}):
            self.service.admit("a","s","local",3)
            response={"message":{"content":json.dumps(self.question)},"prompt_eval_count":12,"eval_count":5}
            with patch.object(providers,"_http",return_value=(response,{})) as http:
                self.assertTrue(self.service.generate("a","s","f","followup",{})["available"])
                url,body,headers=http.call_args.args
                self.assertEqual(url,"http://localhost:11434/api/chat")
                payload=json.loads(body)
                self.assertFalse(payload["stream"])
                self.assertEqual(payload["format"]["required"],["question","skill"])
                self.assertFalse(payload["format"]["additionalProperties"])
                self.assertEqual(payload["options"]["temperature"],0)
                self.assertEqual(payload["options"]["seed"],42)
                self.assertNotIn("Authorization",headers)
        self.assertEqual(self.service.status("a")["usage"][0]["charged_tokens"],17)

    def test_ollama_native_plan_count_and_bound_evaluation_keys(self):
        self.assertEqual(providers._ollama_schema("questions",{"count":3})["properties"]["questions"]["minItems"],3)
        data={"answers":[{"question_id":"qa","answer":"Use examples"},{"question_id":"qb","answer":"Measure first"}]}
        review={"dimension_scores":dict.fromkeys(providers._DIMENSIONS,60),"feedback":"Add one measured result."}
        response={"message":{"content":json.dumps({"feedback_by_id":{"qa":review,"qb":review},"summary":"Keep practising."})},
                  "prompt_eval_count":75,"eval_count":52}
        with patch.dict(os.environ,{"OLLAMA_MODEL":"fixture"}):
            self.service.admit("a","s","local",2)
            with patch.object(providers,"_http",return_value=(response,{})) as http:
                result=self.service.generate("a","s","review","evaluation",data)
                schema=json.loads(http.call_args.args[1])["format"]
                keyed=schema["properties"]["feedback_by_id"]
                self.assertEqual(keyed["required"],["qa","qb"])
                dims=keyed["properties"]["qa"]["properties"]["dimension_scores"]
                self.assertEqual(set(dims["required"]),set(providers._DIMENSIONS))
        self.assertTrue(result["available"])
        self.assertEqual([row["question_id"] for row in result["data"]["feedback"]],["qa","qb"])

    def test_invalid_envelopes_and_responses_preserve_reported_metering(self):
        fixtures=[
            ("groq",{"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":7}}),
            ("gemini",{"candidates":[],"usageMetadata":{"promptTokenCount":11,"totalTokenCount":18}}),
            ("ollama",{"message":{},"prompt_eval_count":11,"eval_count":7}),
            ("ollama",{"message":{"content":'{"feedback_by_id":null}'},"prompt_eval_count":11,"eval_count":7}),
        ]
        for index,(provider,response) in enumerate(fixtures):
            with self.subTest(provider=provider,case=index),patch.dict(os.environ,{"OLLAMA_MODEL":"fixture"}):
                sid=f"case-{index}"
                # Fresh model key per Ollama case keeps breakers independent.
                if provider=="ollama":
                    os.environ["OLLAMA_MODEL"]=sid
                self.service.admit(sid,sid,provider,2)
                with patch.object(providers,"_http",return_value=(response,{"x-ratelimit-limit-tokens":"1234"})):
                    result=self.service.generate(sid,sid,"review","evaluation",{"answers":[{"question_id":"q","answer":"test"}]})
                self.assertFalse(result["available"])
                usage=self.service.status(sid)["usage"][0]
                self.assertEqual((usage["input_tokens"],usage["output_tokens"],usage["charged_tokens"]),(11,7,18))

    def test_failed_http_response_with_usage_keeps_only_metering(self):
        from urllib.error import HTTPError
        from urllib.request import OpenerDirector
        body=io.BytesIO(b'{"error":{"message":"private-content"},"usage":{"prompt_tokens":17,"completion_tokens":8}}')
        exc=HTTPError("https://api.groq.com/openai/v1/chat/completions",400,"bad response",{},body)
        self.service.admit("a","s","groq",3)
        with patch.object(OpenerDirector,"open",side_effect=exc):
            result=self.service.generate("a","s","f","followup",{})
        self.assertFalse(result["available"])
        self.assertNotIn("private-content",str(result))
        self.assertEqual(self.service.status("a")["usage"][0]["charged_tokens"],25)

    def test_gemini_adapter_explicit_model_and_usage(self):
        self.service.admit("a","s","gemini",3)
        response={"candidates":[{"content":{"parts":[{"text":"hidden", "thought":True},
                                                      {"text":json.dumps(self.question)}]}}],
                  "usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":8,"thoughtsTokenCount":4}}
        with patch.object(providers,"_http",return_value=(response,{})) as http:
            self.assertTrue(self.service.generate("a","s","f","followup",{})["available"])
            url,body,headers=http.call_args.args
            self.assertIn("test-model:generateContent",url)
            self.assertIn("x-goog-api-key",headers)
            self.assertNotIn("fixture",body.decode())
        self.assertEqual(self.service.status("a")["usage"][0]["charged_tokens"],24)

    def test_audio_validation_replay_and_budget(self):
        with io.BytesIO() as audio:
            with wave.open(audio,"wb") as output:
                output.setparams((1,2,16000,0,"NONE","not compressed"))
                output.writeframes(bytes(32000))
            clip=audio.getvalue()
        self.service.admit("a","s","cloud",3)
        self.assertFalse(self.service.transcribe("a","s","n",b"invalid","audio/wav")["available"])
        with patch.object(providers,"_http",return_value=({"text":"fixture transcript"},{})) as http:
            with patch.dict(os.environ,{"GROQ_AUDIO_HOURLY_SECONDS":"10"}):
                self.assertEqual(self.service.transcribe("a","s","a1",clip,"audio/wav")["text"],"fixture transcript")
                self.assertTrue(self.service.transcribe("a","s","a1",clip,"audio/wav")["available"])
                self.assertFalse(self.service.transcribe("a","s","a2",clip,"audio/wav")["available"])
                self.assertEqual(http.call_count,1)
        self.service.delete_user_data("a")
        self.assertFalse(self.service.status("a")["usage"])
        self.assertEqual(self.service.admin_status()["usage"][0]["audio_bytes"],32044)

    def test_header_reset_and_summary_redaction(self):
        self.assertEqual(providers._header_cooldown({"x-ratelimit-remaining-tokens":"0",
                                                    "x-ratelimit-reset-tokens":"1m0.5s"}),61)
        context=providers._context("questions",{"role":"intern a@example.test", "resume":"private resume",
                                               "job_description":"address", "skills":["Python"]})
        self.assertNotIn("example.test",str(context))
        self.assertNotIn("private resume",str(context))
        self.assertNotIn("address",str(context))

    def test_fallback_requires_separate_external_consent(self):
        for allow,expected in [(False,"offline"),(True,"gemini")]:
            sid=str(allow)
            self.service.admit("a",sid,"groq",4)
            swapped=self.service.fallback("a",sid,4,"groq",allow)
            self.assertEqual(swapped["provider"],expected)
        with patch.dict(os.environ,{"OLLAMA_MODEL":"model-local"}):
            self.assertEqual(self.service.fallback("a","without",4,"groq",False)["provider"],"ollama")

    def test_session_erasure_unlinks_generated_content_preserving_usage(self):
        self.service.admit("a","s","cloud",4)
        with patch.object(providers,"_invoke",return_value=(json.dumps(self.question),(5,6,None),{})):
            self.service.generate("a","s","f","followup",{})
        self.service.delete_session_data("a","s")
        self.assertEqual(self.service.status("a")["usage"][0]["charged_tokens"],11)
        with closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM provider_ops WHERE sid='s' OR result IS NOT NULL").fetchone()[0],0)
            self.assertEqual(db.execute("SELECT count(*) FROM provider_audio_reservations").fetchone()[0],0)

    def test_shared_app_ceiling_across_cloud_providers(self):
        with patch.dict(os.environ,{"APP_TPD":"8000"}):
            self.assertEqual(self.service.admit("a","s","groq",10)["provider"],"groq")
            self.assertEqual(self.service.admit("b","t","gemini",1)["provider"],"offline")

    def test_audio_shortage_preserves_text_admission(self):
        with patch.dict(os.environ,{"GROQ_AUDIO_HOURLY_SECONDS":"480"}):
            self.assertEqual(self.service.admit("a","s","groq",4)["reserved_audio_seconds"],480)
            second=self.service.admit("b","t","groq",1)
            self.assertEqual(second["reserved_audio_seconds"],0)
            self.assertEqual(second["provider"],"groq")
            self.assertIn("audio_notice",second)
            self.service.finish("a","s")
            self.assertEqual(self.service.admit("c","u","groq",2)["reserved_audio_seconds"],240)

    def test_preflight_cache_and_access_denial(self):
        self.probe.side_effect=providers.ProviderError("Model unavailable.",20)
        self.assertEqual(self.service.admit("a","s","cloud",3)["provider"],"offline")
        self.assertEqual(self.service.admit("b","t","cloud",3)["reason"],"Model unavailable.")
        self.assertEqual(self.probe.call_count,1)
        self.assertEqual(self.service.admin_status()["readiness"][0]["available"],0)

    def test_readiness_metadata_only(self):
        samples=[("groq",{"data":[{"id":"example","active":True}]}),
                 ("gemini",{"supportedGenerationMethods":["generateContent"]}),
                 ("ollama",{"models":[{"name":"example:latest"}]})]
        for provider,data in samples:
            with patch.object(providers,"_http",return_value=(data,{})) as http:
                self.real_probe(provider,"example")
                self.assertIsNone(http.call_args.args[1])
