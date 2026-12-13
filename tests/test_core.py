import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from backend import core

class InterviewLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "interview.sqlite"
        self.db = core.connect(self.path)
        self.addCleanup(self.db.close)
        core.init_db(self.db)
        self.user = "candidate-a"

    def create(self, **config):
        return core.create_session(self.db, self.user, config)

    def answer(self, session, text="For example, I tested the result because of the constraint.", eid="answer-1", skip=False):
        return core.submit_answer(self.db,self.user,session["id"],{
            "question_id":session["current_question_id"],"text":text,"event_id":eid,"skip":skip})

    def test_language_rotation_persists_and_accepts_mixed_answers(self):
        s = self.create(languages=["hi","en"], skills=["SQL"], max_questions=2)
        self.assertEqual([q["language"] for q in s["questions"]], ["hi","en"])
        self.assertIn("कैसे", s["questions"][0]["text"])
        s = self.answer(s, text="मैं SQL queries test करता हूँ।")
        self.assertEqual(s["questions"][0]["answer"], "मैं SQL queries test करता हूँ।")
        s = self.answer(s, text="I check the execution plan.", eid="second")
        report = core.get_report(self.db, self.user, s["id"])
        self.assertEqual(report["config"]["languages"], ["hi","en"])
        self.assertIsNone(report["overall_score"])

    def test_custom_language_without_local_bank_preserves_original(self):
        s = self.create(mode="custom", languages=["it"], custom_questions=["Come funziona SQL?"])
        self.assertEqual(s["questions"][0]["text"], "Come funziona SQL?")
        self.assertEqual(s["questions"][0]["language"], "it")
        with self.assertRaises(core.DomainError):
            core.validate_config({"languages":[]})

    def test_custom_exact_order_content_and_no_followups(self):
        texts = ["  Keep my exact wording?  ", "Give a second example."]
        session = self.create(mode="custom", custom_questions=texts, followups=True)
        self.assertEqual([q["text"] for q in session["questions"]],texts)
        session = self.answer(session)
        self.assertEqual(session["questions"][1]["text"],texts[1])
        session = self.answer(session,text="",eid="skip",skip=True)
        self.assertEqual(session["status"],"completed")
        report=core.get_report(self.db,self.user,session["id"])
        self.assertEqual((report["answered"],report["skipped"],report["unanswered"]),(1,1,0))
        self.assertTrue(report["partial"])

    def test_hybrid_rounding_and_shortage(self):
        with self.assertRaisesRegex(core.DomainError,"needs 3"):
            self.create(mode="hybrid",max_questions=5,custom_percent=50,custom_questions=["A?","B?"])
        session=self.create(mode="hybrid",max_questions=5,custom_percent=50,
                            custom_questions=["A?","B?","C?"],ordering="interleave",skills=["Python"])
        self.assertEqual([q["text"] for q in session["questions"] if q["source"]=="custom"],["A?","B?","C?"])
        self.assertEqual([q["position"] for q in session["questions"] if q["source"]=="custom"],[1,3,4])

    def test_generated_batch_gaps_use_real_bank(self):
        session=core.create_session(self.db,self.user,{"skills":["SQL"],"max_questions":2},
                                    questions=[{"question":"Which join keeps unmatched left rows?","skill":"SQL"}])
        self.assertEqual([q["source"] for q in session["questions"]],["ai","bank"])
        self.assertTrue(all(q["skill"]=="SQL" for q in session["questions"]))

    def test_followup_uses_only_budgeted_slots(self):
        session=self.create(skills=["Python"],max_questions=4,followups=True,max_followups=1)
        session=self.answer(session)
        self.assertEqual(session["questions"][1]["source"],"followup")
        self.assertEqual(len(session["questions"]),4)
        session=self.answer(session,eid="answer-2")
        self.assertEqual(session["questions"][2]["source"],"bank")

    def test_non_strict_custom_reserves_followups_without_losing_user_questions(self):
        s=self.create(mode="custom",custom_questions=["First question?","Second question?"],strict_custom=False,
                      max_questions=4,followups=True,max_followups=2)
        s=self.answer(s)
        self.assertEqual([q["source"] for q in s["questions"]],["custom","followup","custom"])
        s=self.answer(s,eid="follow-1")
        s=self.answer(s,eid="custom-2")
        s=self.answer(s,eid="follow-2")
        self.assertEqual((s["status"],s["total"]),("completed",4))
        self.assertEqual([q["text"] for q in s["questions"] if q["source"]=="custom"],["First question?","Second question?"])

    def test_duplicate_ai_followup_keeps_local_prompt_and_stale_reply_is_ignored(self):
        s=self.create(skills=["SQL"],max_questions=4,followups=True)
        s=self.answer(s)
        original=s["questions"][0]["text"]
        pending=s["current_question_id"]
        local=s["questions"][1]["text"]
        for candidate in (original, "  "+original.upper().replace(" ", "   ").replace(".", "!")+"?!",
                          s["questions"][2]["text"]):
            saved=core.replace_next_auto(self.db,self.user,s["id"],pending,{"text":candidate,"skill":"SQL"})
            self.assertEqual(saved["questions"][1]["text"],local)
        fresh="Which two metrics would let you distinguish lock contention from a poor query plan?"
        changed=core.replace_next_auto(self.db,self.user,s["id"],pending,{"text":fresh,"skill":"SQL"})
        self.assertEqual(changed["questions"][1]["text"],fresh)
        advanced=self.answer(changed,eid="followup-answer")
        stale=core.replace_next_auto(self.db,self.user,s["id"],pending,{"text":"What changed since then?","skill":"SQL"})
        self.assertEqual(stale,advanced)

    def test_retry_after_completion_is_idempotent(self):
        session=self.create(max_questions=1)
        first=self.answer(session)
        self.assertEqual(self.answer(session), first)
        with self.assertRaisesRegex(core.DomainError,"different answer"): self.answer(session,text="Changed")
        with self.assertRaisesRegex(core.DomainError,"completed"): self.answer(session,eid="new-id")

    def test_only_one_active_or_paused_session_and_owner_isolation(self):
        s=self.create()
        with self.assertRaisesRegex(core.DomainError,"existing interview"): self.create()
        core.transition(self.db,self.user,s["id"],"pause")
        with self.assertRaisesRegex(core.DomainError,"existing interview"): self.create()
        for call in (core.get_session,core.finish_session,core.delete_session,core.get_report):
            with self.assertRaises(core.DomainError) as err: call(self.db,"other",s["id"])
            self.assertEqual(err.exception.status,404)
        self.assertEqual(core.list_sessions(self.db,"other"),[])
        self.assertIsNotNone(core.create_session(self.db,"other",{})["id"])

    def test_server_clock_pause_expiry_and_reopen(self):
        with patch.object(core.time,"time",return_value=1000):
            s=self.create(duration_minutes=1)
        with patch.object(core.time,"time",return_value=1020):
            core.transition(self.db,self.user,s["id"],"pause")
        with patch.object(core.time,"time",return_value=1090):
            self.assertEqual(core.transition(self.db,self.user,s["id"],"resume")["deadline"],1130)
        with patch.object(core.time,"time",return_value=1131):
            with self.assertRaisesRegex(core.DomainError,"completed"): self.answer(s)
            final=core.get_session(self.db,self.user,s["id"])
            self.assertEqual((final["reason"],final["finished_at"]),("time_limit",1130))
            self.assertEqual(core.get_report(self.db,self.user,s["id"])["duration_seconds"],60)
            self.assertNotEqual(self.create()["id"],s["id"])

    def test_recovery_and_delete_cascade(self):
        s=self.create(max_questions=2)
        saved=self.answer(s)
        with core.connect(self.path) as other:
            self.assertEqual(core.get_session(other,self.user,s["id"]),saved)
        other.close()
        core.delete_user_data(self.db,self.user)
        for table in ("interview_answers","interview_questions","interview_sessions"):
            self.assertEqual(self.db.execute(f"SELECT count(*) FROM {table}").fetchone()[0],0)

    def test_advisories_and_correlated_warnings_do_not_double_count(self):
        with patch.object(core.time,"time",return_value=1000):
            s=self.create(strict=True,proctoring=True,max_questions=3)
            s=self.answer(s)
            send=lambda kind,eid:core.record_event(self.db,self.user,s["id"],{"kind":kind,"event_id":eid})
            self.assertEqual(send("multiple_faces","face")["warning_count"],0)
            self.assertEqual(send("tab_hidden","tab")["warning_count"],1)
            self.assertEqual(send("tab_hidden","tab")["warning_count"],1)
            self.assertEqual(send("fullscreen_exit","exit")["warning_count"],1)
        for n in range(1,5):
            with patch.object(core.time,"time",return_value=1000+n*core.COOLDOWN_SECONDS):
                result=send("tab_hidden",str(n))
        self.assertEqual((result["status"],result["reason"],result["warning_count"]),("terminated","five_warnings",5))
        self.assertEqual(core.get_report(self.db,self.user,s["id"])["answered"],1)
        with self.assertRaisesRegex(core.DomainError,"terminated"): self.answer(s,eid="late")

    def test_current_monitoring_counts_sustained_observations_and_keeps_standard_active(self):
        with patch.object(core.time,"time",return_value=1000):
            s=self.create(proctoring=True,strict=False,monitoring_version=2)
            def emit(kind, key, duration):
                return core.record_event(self.db,self.user,s["id"],{"kind":kind,"event_id":key,"duration_ms":duration})
            self.assertEqual(emit("head_down","brief",100)["warning_count"],0)
            self.assertEqual(emit("background_audio","ambient",5000)["warning_count"],0)
            self.assertEqual(emit("head_side","side",4000)["warning_count"],1)
            self.assertEqual(emit("head_side","side",4000)["warning_count"],1)
            self.assertEqual(emit("focus_lost","window",0)["warning_count"],1)
        for i,kind in enumerate(["multiple_faces","face_absent","phone_detected","tab_hidden"],1):
            with patch.object(core.time,"time",return_value=1000+i*10):
                s=emit(kind,"another-"+str(i),5000)
        self.assertEqual((s["status"],s["warning_count"]),("active",5))

    def test_confirmed_phone_has_independent_debounce(self):
        with patch.object(core.time,"time",return_value=1000):
            s=self.create(proctoring=True,strict=True,monitoring_version=2)
            def emit(kind, key, duration):
                return core.record_event(self.db,self.user,s["id"],{"kind":kind,"event_id":key,"duration_ms":duration})["warning_count"]
            self.assertEqual(emit("head_side","side",2200),1)
            self.assertEqual(emit("phone_detected","short",349),1)
            self.assertEqual(emit("phone_detected","phone",350),2)
            self.assertEqual(emit("phone_detected","repeat",600),2)

    def test_open_practice_events_never_terminate(self):
        s=self.create(proctoring=True,strict=False)
        for n in range(7):
            s=core.record_event(self.db,self.user,s["id"],{"kind":"fullscreen_exit","event_id":str(n)})
        self.assertEqual((s["status"],s["warning_count"]),("active",0))

    def test_concurrent_submit_one_winner_and_same_key_replay(self):
        s=self.create(max_questions=2)
        def send(eid):
            con=core.connect(self.path)
            try:
                try:
                    core.submit_answer(con,self.user,s["id"],{"question_id":s["current_question_id"],"text":"Example","event_id":eid})
                    return 200
                except core.DomainError as exc: return exc.status
            finally: con.close()
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(list(pool.map(send,["same","same"])),[200,200])
        self.assertEqual(send("different"),409)
        self.assertEqual(core.get_session(self.db,self.user,s["id"])["answered"],1)

    def test_concurrent_start_and_fifth_warning_with_submission(self):
        def start(_):
            con=core.connect(self.path)
            try:
                try: return core.create_session(con,self.user,{"proctoring":True,"strict":True,"max_questions":3})["id"]
                except core.DomainError as exc: return exc.status
            finally: con.close()
        with ThreadPoolExecutor(max_workers=5) as pool:
            starts=list(pool.map(start,range(5)))
        self.assertEqual(starts.count(409),4)
        sid=next(x for x in starts if isinstance(x,str))
        base=core.time.time()
        for n in range(4):
            with patch.object(core.time,"time",return_value=base-(5-n)*core.COOLDOWN_SECONDS):
                core.record_event(self.db,self.user,sid,{"event_id":str(n),"kind":"tab_hidden"})
        qid=core.get_session(self.db,self.user,sid)["current_question_id"]
        def race(kind):
            con=core.connect(self.path)
            try:
                try:
                    if kind=="answer":
                        core.submit_answer(con,self.user,sid,{"event_id":"race-answer","question_id":qid,"text":"Saved response"})
                    else: core.record_event(con,self.user,sid,{"event_id":"fifth","kind":"fullscreen_exit"})
                    return 200
                except core.DomainError as exc: return exc.status
            finally: con.close()
        with ThreadPoolExecutor(max_workers=2) as pool:
            answer_code,event_code=pool.map(race,["answer","event"])
        self.assertEqual(event_code,200)
        final=core.get_session(self.db,self.user,sid)
        self.assertEqual((final["status"],final["warning_count"]),("terminated",5))
        self.assertEqual(final["answered"],1 if answer_code==200 else 0)

    def test_report_normalizes_available_dimensions_and_rejects_bad_provider_evaluation(self):
        s=self.create(mode="custom",custom_questions=[{"text":"What is a transaction?","criteria":["atomic"]}])
        self.answer(s,text="Atomic because every change commits together.")
        report=core.get_report(self.db,self.user,s["id"])
        self.assertIsNone(report["dimension_scores"]["technical_correctness"])
        self.assertEqual(report["questions"][0]["matched_concepts"],["atomic"])
        scores=dict.fromkeys(core.WEIGHTS,None)
        scores.update(technical_correctness=60,depth=80)
        fb=[{"question_id":s["current_question_id"],"dimension_scores":scores,"feedback":"Explain rollback."}]
        saved=core.save_evaluation(self.db,self.user,s["id"],fb,"verified-provider")
        self.assertEqual(saved["overall_score"],round((60*40+80*25)/65))
        scores["clarity"]=150
        with self.assertRaises(core.DomainError):core.save_evaluation(self.db,self.user,s["id"],fb,"provider")
        self.assertEqual(core.get_report(self.db,self.user,s["id"]),saved)

    def test_unanswered_session_has_no_score(self):
        s=self.create(max_questions=2)
        core.finish_session(self.db,self.user,s["id"])
        r=core.get_report(self.db,self.user,s["id"])
        self.assertIsNone(r["overall_score"])
        self.assertEqual(r["unanswered"],2)
        self.assertEqual(len(r["seven_day_plan"]),7)

    def test_outer_consent_operation_can_rollback_session(self):
        self.db.execute("BEGIN IMMEDIATE")
        s=self.create(max_questions=1)
        self.assertTrue(core.get_session(self.db,self.user,s["id"]))
        self.db.rollback()
        self.assertEqual(core.list_sessions(self.db,self.user),[])

    def test_labeled_development_fixture_can_abstain_from_grading(self):
        s=self.create(max_questions=1)
        self.answer(s)
        fb=[{"question_id":s["current_question_id"],"dimension_scores":dict.fromkeys(core.WEIGHTS),
             "feedback":"Development fixture. No real evaluation was requested."}]
        with self.assertRaises(core.DomainError):core.save_evaluation(self.db,self.user,s["id"],fb,"live-provider")
        report=core.save_evaluation(self.db,self.user,s["id"],fb,"mock")
        self.assertIsNone(report["overall_score"])
        self.assertEqual((report["source"],report["answered"]),("mock",1))

if __name__ == "__main__":
    unittest.main()
