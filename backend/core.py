"""Owner-scoped interview lifecycle and local, explainable practice feedback."""
import json
import math
import random
import re
import sqlite3
import time
import unicodedata
import uuid
from collections import defaultdict
from contextlib import contextmanager
from pathlib import Path

from .question_bank import generate

LANGUAGE_PACKS = json.loads((Path(__file__).resolve().parents[1] / 'web' / 'language-bank.json').read_text(encoding='utf-8'))

def language_pack(code):
    return LANGUAGE_PACKS.get(code) or LANGUAGE_PACKS.get(code.split('-')[0])

COUNTABLE = {"tab_hidden", "fullscreen_exit"}
ADVISORY = {"focus_loss", "focus_lost", "face_absent", "multiple_faces", "head_turn", "head_pose",
            "low_light", "tracking_uncertain", "camera_disconnected", "microphone_disconnected"}
# Eligible observations are debounced in the browser and bounded again on receipt.
MONITORED_MIN_MS = {"tab_hidden":0, "fullscreen_exit":0, "focus_lost":0, "head_side":2200,
                    "head_down":2500, "multiple_faces":2000, "face_absent":4000, "phone_detected":350}
CLOSED = {"completed", "terminated"}
WEIGHTS = {"technical_correctness":40,"depth":25,"problem_solving":15,"relevance":10,"clarity":10}
COOLDOWN_SECONDS = 8
MAX_ANSWER = 12000

class DomainError(ValueError):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status = status
        self.detail = detail

def init_db(conn):
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf8"))
    if "language" not in {row[1] for row in conn.execute("PRAGMA table_info(interview_questions)")}:
        conn.execute("ALTER TABLE interview_questions ADD COLUMN language TEXT NOT NULL DEFAULT 'en'")

def connect(path):
    conn = sqlite3.connect(path, isolation_level=None, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn

@contextmanager
def _transaction(conn):
    if conn.in_transaction:
        # The API may group creation with its consent record. Avoid committing its outer transaction.
        savepoint = "interview_" + uuid.uuid4().hex
        conn.execute(f"SAVEPOINT {savepoint}")
        try:
            yield
        except BaseException:
            conn.execute(f"ROLLBACK TO {savepoint}")
            raise
        finally:
            conn.execute(f"RELEASE {savepoint}")
        return
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield
        conn.commit()
    except BaseException:
        conn.rollback()
        raise

def _text(value, label, limit, required=False):
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise DomainError(422, f"{label} must be text with {1 if required else 0} to {limit} characters.")
    return value

def _integer(value, label, lo, hi):
    if type(value) is not int or not lo <= value <= hi:
        raise DomainError(422, f"{label} must be an integer between {lo} and {hi}.")
    return value

def _choice(value, label, allowed):
    val = _text(value, label, 60).lower()
    if val not in allowed:
        raise DomainError(422, f"Unsupported {label}.")
    return val

def _strings(values, label, max_count, max_length):
    if not isinstance(values,list) or len(values)>max_count:
        raise DomainError(422, f"{label} must be a list with up to {max_count} items.")
    return [_text(v,label,max_length,True).strip() for v in values]

def _question(item, source):
    if isinstance(item,str):
        item = {"text":item}
    if not isinstance(item,dict):
        raise DomainError(422, "Each question needs question text.")
    criteria = item.get("criteria",[])
    if isinstance(criteria,str):
        criteria = [line.strip() for line in criteria.splitlines() if line.strip()]
    return {"text":_text(item.get("text",item.get("question")), "Question", 3000, True),
            "skill":_text(item.get("skill") or "General", "Skill", 100, True).strip(),
            "criteria":_strings(criteria,"Criteria",20,400),
            "expected_answer":_text(item.get("expected_answer",""),"Expected answer",4000),
            "source":source}

def validate_config(data):
    if not isinstance(data,dict):
        raise DomainError(422,"Session configuration must be an object.")
    mode = _choice(data.get("mode","auto"),"mode",{"custom","auto","automatic","hybrid"})
    if mode == "automatic": mode = "auto"
    items = data.get("custom_questions",[])
    if not isinstance(items,list) or len(items)>100:
        raise DomainError(422,"Supply up to 100 custom questions.")
    custom = [_question(q,"custom") for q in items]
    default_count = min(len(custom),10) if mode=="custom" else 10
    count = _integer(data.get("max_questions",default_count),"Question count",1,25)
    percent = _integer(data.get("custom_percent",50),"Custom percentage",0,100)
    required = count if mode=="custom" else (count*percent+50)//100 if mode=="hybrid" else 0
    followup_limit = _integer(data.get("max_followups",3),"Maximum follow-ups",0,5)
    if mode=="custom" and data.get("strict_custom", True) is False and data.get("followups") is True:
        if len(custom) and count <= len(custom) + min(len(custom),followup_limit):
            required = min(count,len(custom))
    if len(custom)<required:
        raise DomainError(422,f"This mix needs {required} custom questions. Supply more or adjust the question count.")
    languages = _strings(data.get("languages", ["en"]), "Languages", 25, 35)
    if not languages or any(not re.fullmatch(r"[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*", code) for code in languages):
        raise DomainError(422,"Choose one or more valid interview language codes.")
    if len({code.lower() for code in languages}) != len(languages):
        raise DomainError(422,"Each interview language must be distinct.")
    result = {
        "languages":languages, "mode":mode, "max_questions":count,"custom_percent":percent,
        "title":_text(data.get("title") or "Practice interview","Title",150,True),
        "role":_text(data.get("role") or "Software engineer","Role",120,True),
        "skills":list(dict.fromkeys(_strings(data.get("skills",[]),"Skills",40,80))),
        "difficulty":_choice(data.get("difficulty","intermediate"),"difficulty",{"beginner","intermediate","advanced"}),
        "category":_choice(data.get("category","technical"),"category",{"technical","behavioral","hr","project-based","resume-based","scenario-based","mixed"}),
        "duration_minutes":_integer(data.get("duration_minutes",30),"Duration",1,180),
        "max_followups":followup_limit,
        "monitoring_version":_integer(data.get("monitoring_version",1),"Monitoring version",1,2),
        "voice_silence_ms":_integer(data.get("voice_silence_ms",2500),"Answer silence interval",1000,10000),
        "voice_answer_seconds":_integer(data.get("voice_answer_seconds",90),"Answer time limit",15,300),
        "ordering":_choice(data.get("ordering","sequential"),"ordering",{"sequential","random","randomized","interleave","custom_first","auto_first"}),
    }
    for key,default in (("strict_custom",True),("followups",False),("proctoring",False),("strict",False)):
        value=data.get(key,default)
        if type(value) is not bool: raise DomainError(422,f"{key} must be true or false.")
        result[key]=value
    for key,limit in (("language",60),("experience",100),("job_description",8000),("provider",100),("engine",100),
                      ("provider_mode",16),("admission_reason",500)):
        if key in data: result[key]=_text(data[key],key,limit)
    return result,custom,required

def _make_questions(config,custom,required,generated):
    count=config["max_questions"]
    n=count-required
    if config["ordering"] in ("random","randomized"):
        random.SystemRandom().shuffle(custom)
    chosen=custom[:required]
    if config["mode"]=="custom":
        return chosen
    bank=generate(config,n)
    if generated is not None:
        if not isinstance(generated,list): raise DomainError(422,"Generated questions must be a list.")
        for idx,q in enumerate(generated[:n]):
            bank[idx]=_question(q,"ai")
    visits=defaultdict(int)
    for index, question in enumerate(bank):
        code=config["languages"][index % len(config["languages"])]
        question["language"]=code
        if question["source"]=="ai" or code.split("-")[0]=="en": continue
        pack=language_pack(code)
        if not pack:
            raise DomainError(422,f"Built-in questions are unavailable for {code}. Use custom questions or an available AI provider.")
        key=(code,question["skill"])
        visit=visits[key]
        visits[key]+=1
        people=config["category"] in {"behavioral","hr","project-based","resume-based"} or (config["category"]=="mixed" and index%2)
        pattern=[5,0,1,2,3,4] if people else [0,1,2,3,4,5]
        ask=pack["questions"][pattern[visit%6]].replace("{s}",question["skill"])
        level=pack["levels"][["beginner","intermediate","advanced"].index(config["difficulty"])]
        context=" ("+pack["contexts"][(visit//6-1)%5]+")" if visit>=6 else ""
        question.update(text=ask+" "+level+context,criteria=[])
    if config["ordering"]=="auto_first": return bank+chosen
    if config["mode"]=="hybrid" and config["ordering"]=="interleave":
        # Distribute the custom quota across exactly count slots, preserving order within each stream.
        items=[]
        for k in range(count):
            take=(k+1)*required//count > k*required//count
            items.append((chosen if take else bank).pop(0))
        return items
    items=chosen+bank
    if config["mode"]=="hybrid" and config["ordering"] in ("random","randomized"):
        random.SystemRandom().shuffle(items)
        if len(config["languages"]) > 1:
            ordered=iter(bank)
            items=[q if q["source"]=="custom" else next(ordered) for q in items]
    return items

def _expire(conn,owner,now):
    conn.execute("""UPDATE interview_sessions SET status='completed',reason='time_limit',finished_at=deadline,
                 updated_at=deadline WHERE owner=? AND status='active' AND deadline<=?""",(owner,now))

def _read(conn,owner,sid):
    row=conn.execute("SELECT * FROM interview_sessions WHERE owner=? AND id=?",(owner,sid)).fetchone()
    if row is None: raise DomainError(404,"Interview not found.")
    return dict(row)

def _question_rows(conn,sid):
    rows=conn.execute("""SELECT q.*,a.body AS answer,a.skipped,a.submitted_at FROM interview_questions q
           LEFT JOIN interview_answers a ON a.question_id=q.id WHERE q.session_id=? ORDER BY q.position""",(sid,)).fetchall()
    return [dict(r) for r in rows]

def _events(conn,sid):
    return [{**dict(row),"counted":bool(row["counted"]),"countable":bool(row["counted"])} for row in conn.execute(
        "SELECT event_id,kind,received_at,occurred_at,duration_ms,counted FROM proctoring_events WHERE session_id=? ORDER BY received_at",(sid,))]

def _snapshot(conn,owner,sid):
    row=_read(conn,owner,sid)
    config=json.loads(row["config"])
    questions=[{"id":q["id"],"text":q["text"],"position":q["position"],"skill":q["skill"],"source":q["source"],
                "language":q["language"],"answer":q["answer"],"skipped":bool(q["skipped"]),"submitted_at":q["submitted_at"]} for q in _question_rows(conn,sid)]
    return {**{key:row[key] for key in ("id","status","created_at","updated_at","deadline","paused_at","finished_at","warning_count","reason")},
            "title":config["title"],"config":config,"questions":questions,"total":len(questions),"termination_reason":row["reason"],
            "answered":sum(q["answer"] is not None and not q["skipped"] for q in questions),
            "evaluation_state":"evaluated" if row["status"] in CLOSED else "not_started",
            "current_question_id":next((q["id"] for q in questions if q["answer"] is None),None) if row["status"] not in CLOSED else None,
            "events":_events(conn,sid)}

def create_session(conn,owner_id,config,questions=None,session_id=None):
    config,custom,required=validate_config(config)
    chosen=_make_questions(config,custom,required,questions)
    sid=session_id or str(uuid.uuid4())
    now=time.time()
    with _transaction(conn):
        _expire(conn,owner_id,now)
        active=conn.execute("SELECT id FROM interview_sessions WHERE owner=? AND status IN ('active','paused')",(owner_id,)).fetchone()
        if active: raise DomainError(409,"Finish or resume your existing interview first.")
        conn.execute("INSERT INTO interview_sessions(id,owner,config,status,created_at,updated_at,deadline) VALUES(?,?,?,'active',?,?,?)",
                     (sid,owner_id,json.dumps(config),now,now,now+config["duration_minutes"]*60))
        conn.executemany("""INSERT INTO interview_questions
            (id,session_id,position,text,skill,expected,criteria,source,language) VALUES (?,?,?,?,?,?,?,?,?)""",
            [(str(uuid.uuid4()),sid,i,q["text"],q["skill"],q["expected_answer"],json.dumps(q["criteria"]),q["source"],
              q.get("language",config["languages"][i % len(config["languages"])])) for i,q in enumerate(chosen)])
        return _snapshot(conn,owner_id,sid)

def get_session(conn,owner_id,sid):
    with _transaction(conn):
        _expire(conn,owner_id,time.time())
        return _snapshot(conn,owner_id,sid)

def list_sessions(conn,owner_id):
    with _transaction(conn):
        _expire(conn,owner_id,time.time())
        rows=conn.execute("""SELECT s.id,s.config,s.status,s.created_at,s.updated_at,s.warning_count,s.reason,s.deadline,
            COUNT(q.id) AS total,COUNT(CASE WHEN a.skipped=0 THEN 1 END) AS answered FROM interview_sessions s
            JOIN interview_questions q ON q.session_id=s.id LEFT JOIN interview_answers a ON a.question_id=q.id
            WHERE s.owner=? GROUP BY s.id ORDER BY s.created_at DESC""",(owner_id,))
        result=[]
        for row in rows:
            item=dict(row)
            item["config"]=json.loads(item["config"])
            item["title"]=item["config"]["title"]
            result.append(item)
        return result

def _active(row):
    if row["status"]!="active": raise DomainError(409,f"Interview is {row['status']}.")

def _finish(conn,sid,now,reason,status="completed"):
    conn.execute("UPDATE interview_sessions SET status=?,reason=?,finished_at=?,updated_at=? WHERE id=? AND status IN ('active','paused')",
                 (status,reason,now,now,sid))

def transition(conn,owner_id,sid,action):
    if action not in {"pause","resume","finish"}: raise DomainError(422,"Unknown interview action.")
    now=time.time()
    with _transaction(conn):
        _expire(conn,owner_id,now)
        row=_read(conn,owner_id,sid)
        if action=="finish":
            _finish(conn,sid,now,"user_finished")
        elif row["status"] in CLOSED:
            raise DomainError(409,"This interview is closed.")
        elif action=="pause" and row["status"]=="active":
            conn.execute("UPDATE interview_sessions SET status='paused',paused_at=?,updated_at=? WHERE id=?",(now,now,sid))
        elif action=="resume" and row["status"]=="paused":
            conn.execute("UPDATE interview_sessions SET status='active',deadline=deadline+(?-paused_at),paused_at=NULL,updated_at=? WHERE id=?",(now,now,sid))
        return _snapshot(conn,owner_id,sid)

def finish_session(conn,owner_id,sid):
    return transition(conn,owner_id,sid,"finish")

def _followup(conn,row,question,text,pending):
    config=json.loads(row["config"])
    if (not config["followups"] or not config["max_followups"] or
        config["mode"]=="custom" and config["strict_custom"] or question["parent_id"]):
        return
    used=conn.execute("SELECT COUNT(*) FROM interview_questions WHERE session_id=? AND parent_id IS NOT NULL",(row["id"],)).fetchone()[0]
    if used >= config["max_followups"]: return
    probe=("Give a concrete example and explain what you observed." if len(text.split())<35 else
           "What evidence would make you revise your approach?")
    if config["difficulty"]=="beginner": probe="Can you demonstrate that idea with one simple example?"
    if config["difficulty"]=="advanced": probe="Which assumption would break at scale, and how would you test it?"
    follow=f"Following your answer about {question['skill']}: {probe}"
    languages=config.get("languages",["en"])
    code=(pending["language"] if pending and config["mode"]!="custom" else languages[(question["position"]+1)%len(languages)])
    if code.split("-")[0]!="en":
        pack=language_pack(code)
        if not pack: return
        follow=pack["questions"][4].replace("{s}",question["skill"])+" "+pack["levels"][1]
    if config["mode"]=="custom":
        allocated=conn.execute("SELECT COUNT(*) FROM interview_questions WHERE session_id=?",(row["id"],)).fetchone()[0]
        if allocated>=config["max_questions"]:
            return
        position=question["position"]+1
        # Temporarily move later indices away from the unique (session,position) range.
        conn.execute("UPDATE interview_questions SET position=-position-1 WHERE session_id=? AND position>=?",(row["id"],position))
        conn.execute("UPDATE interview_questions SET position=-position WHERE session_id=? AND position<0",(row["id"],))
        conn.execute("""INSERT INTO interview_questions(id,session_id,position,text,skill,source,parent_id,expected,criteria,language)
                    VALUES(?,?,?,?,?,'followup',?,'','[]',?)""",
                     (str(uuid.uuid4()),row["id"],position,follow,question["skill"],question["id"],code))
    elif pending and pending["source"]!="custom":
        conn.execute("UPDATE interview_questions SET text=?,skill=?,source='followup',parent_id=?,expected='',criteria='[]' WHERE id=?",
                     (follow,question["skill"],question["id"],pending["id"]))

def submit_answer(conn,owner_id,sid,payload):
    eid=_text(payload.get("event_id"),"Submission ID",128,True)
    qid=_text(payload.get("question_id"),"Question ID",128,True)
    skip=payload.get("skip",False)
    if type(skip) is not bool: raise DomainError(422,"Skip must be true or false.")
    text=_text(payload.get("text",""),"Answer",MAX_ANSWER,not skip)
    if skip and text.strip(): raise DomainError(422,"Skipped answers must be empty.")
    now=time.time()
    with _transaction(conn):
        _expire(conn,owner_id,now)
        row=_read(conn,owner_id,sid)
        saved=conn.execute("SELECT question_id,body,skipped FROM interview_answers WHERE session_id=? AND event_id=?",(sid,eid)).fetchone()
        if saved:
            if tuple(saved)!=(qid,text,int(skip)): raise DomainError(409,"This submission ID already identifies a different answer.")
            return _snapshot(conn,owner_id,sid)
        _active(row)
        pending=conn.execute("""SELECT q.* FROM interview_questions q LEFT JOIN interview_answers a ON q.id=a.question_id
            WHERE q.session_id=? AND a.id IS NULL ORDER BY q.position LIMIT 2""",(sid,)).fetchall()
        if not pending or pending[0]["id"]!=qid: raise DomainError(409,"The selected question is no longer current. Refresh your interview.")
        conn.execute("INSERT INTO interview_answers VALUES (?,?,?,?,?,?,?)",(str(uuid.uuid4()),sid,qid,eid,text,int(skip),now))
        if not skip: _followup(conn,row,pending[0],text,pending[1] if len(pending)>1 else None)
        remaining=conn.execute("""SELECT 1 FROM interview_questions q LEFT JOIN interview_answers a ON q.id=a.question_id
                                  WHERE q.session_id=? AND a.id IS NULL LIMIT 1""",(sid,)).fetchone()
        if remaining is None:
            _finish(conn,sid,now,"all_answered")
        else:
            conn.execute("UPDATE interview_sessions SET updated_at=? WHERE id=?",(now,sid))
        return _snapshot(conn,owner_id,sid)

def _question_words(text):
    return re.findall(r"[^\W_]+", unicodedata.normalize("NFKC", text).casefold())

def replace_next_auto(conn,owner_id,sid,original_id,question):
    """Replace only the pending follow-up, conditional on its ID; never change a custom question."""
    candidate=_question(question,"followup")
    with _transaction(conn):
        _expire(conn,owner_id,time.time())
        snapshot=_snapshot(conn,owner_id,sid)
        if snapshot["status"] != "active" or snapshot["current_question_id"] != original_id:
            return snapshot
        words = _question_words(candidate["text"])
        if not words or any(q["id"] != original_id and _question_words(q["text"]) == words
                            for q in snapshot["questions"]):
            return snapshot
        conn.execute("""UPDATE interview_questions SET text=?,skill=?,criteria=?,expected=?
            WHERE id=? AND session_id=? AND source='followup'""",
            (candidate["text"],candidate["skill"],json.dumps(candidate["criteria"]),candidate["expected_answer"],original_id,sid))
        return _snapshot(conn,owner_id,sid)

def record_event(conn,owner_id,sid,payload):
    eid=_text(payload.get("event_id"),"Event ID",128,True)
    kind=_choice(payload.get("kind"),"event",COUNTABLE|ADVISORY|set(MONITORED_MIN_MS)|{"background_audio","speech_during_quiet_interval"})
    occurred=payload.get("occurred_at")
    if occurred is not None and (type(occurred) not in (float,int) or not math.isfinite(occurred)):
        raise DomainError(422,"Event timestamp must be numeric.")
    duration=payload.get("duration_ms")
    if duration is not None: _integer(duration,"Duration",0,86400000)
    now=time.time()
    with _transaction(conn):
        _expire(conn,owner_id,now)
        row=_read(conn,owner_id,sid)
        old=conn.execute("SELECT kind FROM proctoring_events WHERE session_id=? AND event_id=?",(sid,eid)).fetchone()
        if old:
            if old["kind"]!=kind: raise DomainError(409,"This event ID is already in use.")
            return _snapshot(conn,owner_id,sid)
        _active(row)
        config=json.loads(row["config"])
        if not config["proctoring"]: raise DomainError(409,"Monitoring is off for this interview.")
        phone = config.get("monitoring_version") == 2 and kind == "phone_detected"
        last=conn.execute("SELECT MAX(received_at) FROM proctoring_events WHERE session_id=? AND counted=1 AND (?=0 OR kind=?)",(sid,phone,kind)).fetchone()[0]
        eligible=kind in COUNTABLE and config["strict"]
        if config.get("monitoring_version")==2:
            eligible=kind in MONITORED_MIN_MS and (duration or 0)>=MONITORED_MIN_MS[kind]
        counted=eligible and (last is None or now-last>=COOLDOWN_SECONDS)
        if not counted and conn.execute("SELECT COUNT(*) FROM proctoring_events WHERE session_id=?",(sid,)).fetchone()[0]>=500:
            raise DomainError(429,"Monitoring advisory event limit reached.")
        conn.execute("INSERT INTO proctoring_events VALUES(?,?,?,?,?,?,?)",(sid,eid,kind,now,occurred,duration,int(counted)))
        conn.execute("UPDATE interview_sessions SET warning_count=warning_count+?,updated_at=? WHERE id=?",(int(counted),now,sid))
        if counted and config["strict"] and row["warning_count"]==4: _finish(conn,sid,now,"five_warnings","terminated")
        return _snapshot(conn,owner_id,sid)

def delete_session(conn,owner_id,sid):
    with _transaction(conn):
        _read(conn,owner_id,sid)
        conn.execute("DELETE FROM interview_sessions WHERE owner=? AND id=?",(owner_id,sid))

def delete_user_data(conn,owner_id):
    # Single cascading statement can also participate in the account deletion transaction.
    conn.execute("DELETE FROM interview_sessions WHERE owner=?",(owner_id,))

def _weighted(dimensions):
    active=[(score,WEIGHTS[key]) for key,score in dimensions.items() if key in WEIGHTS and score is not None]
    return round(sum(score*w for score,w in active)/sum(w for _,w in active)) if active else None

def _tokens(text):
    return set(re.findall(r"[\w+#]+",text.casefold()))

FUNCTION_WORDS = set("a an and as at be by for from in into is it of on or that the their then this to with would".split())

def _local_feedback(q, english_rubric=True):
    """Observable practice signals only. A keyword match cannot establish technical correctness."""
    status="skipped" if q["skipped"] else "unanswered" if q["answer"] is None else "answered"
    criteria=json.loads(q["criteria"])
    base={"question_id":q["id"],"id":q["id"],"text":q["text"],"skill":q["skill"],"answer":q["answer"],
          "expected_answer":q["expected"],"criteria":criteria,"status":status,"source":"local rubric",
          "skipped":bool(q["skipped"]),"dimension_scores":{key:None for key in WEIGHTS},
          "score":None,"evidence":[],"matched_concepts":[],"missing_concepts":[]}
    if status!="answered":
        return {**base,"feedback":"Skipped by the candidate." if status=="skipped" else "No answer was submitted."}
    if not english_rubric:
        return {**base,"source":"self-review","feedback":"Review your answer against the question and reference. Automatic local scoring is available for English-only practice."}
    answer=q["answer"].strip()
    tokens=_tokens(answer)
    matched=[c for c in criteria if _tokens(c) and _tokens(c)<=tokens]
    missing=[c for c in criteria if c not in matched]
    evidence=[]
    dimensions=base["dimension_scores"]
    relevance = []
    if criteria:
        # Relevance, not correctness: published anchors may be mentioned in an incorrect claim.
        relevance.append(len(matched)/len(criteria))
        evidence.append(f"Matched {len(matched)} of {len(criteria)} reference phrases.")
    reference_terms = _tokens(q["expected"]) - FUNCTION_WORDS
    if reference_terms:
        covered = reference_terms & tokens
        relevance.append(len(covered)/len(reference_terms))
        evidence.append(f"Used {len(covered)} of {len(reference_terms)} distinct reference-answer terms. Synonyms may be missed.")
    if relevance:
        dimensions["relevance"] = round(100 * sum(relevance) / len(relevance))
    example=bool(re.search(r"\b(example|instance|such as|for instance|e\.g\.|specifically)\b",answer,re.I))
    reasoning=bool(tokens & {"because","since","therefore","however","tradeoff","instead","consequence","whereas"})
    validation=bool(tokens & {"test","tests","tested","measure","validate","verify","measured","checked","observed"})
    if example: evidence.append("Includes an explicit example marker.")
    if reasoning: evidence.append("Includes a reasoning or comparison marker.")
    if validation: evidence.append("Mentions testing, observation, or measurement.")
    dimensions["depth"]=min(100,20+35*example+45*reasoning)
    dimensions["problem_solving"]=min(100,20+35*reasoning+45*validation)
    dimensions["clarity"]=None  # Automated style scoring is unreliable across language and ability.
    if missing: tip="Review these reference concepts and explain how they relate: "+", ".join(missing[:4])+"."
    elif not example: tip="Give one specific example and explain the outcome."
    elif not validation: tip="Describe a test or observation that would validate your explanation."
    else: tip="Compare an alternative approach and describe when you would choose it."
    return {**base,"score":_weighted(dimensions),"evidence":evidence,"feedback":tip,
            "matched_concepts":matched,"missing_concepts":missing}

def _report(conn,owner,sid):
    row=_read(conn,owner,sid)
    config=json.loads(row["config"])
    evaluation={entry["question_id"]:entry for entry in json.loads(row["evaluation"] or "[]")}
    questions=[]
    for q in _question_rows(conn,sid):
        feedback=_local_feedback(q, all(code.split("-")[0]=="en" for code in config.get("languages",["en"])))
        if q["id"] in evaluation:
            entry=evaluation[q["id"]]
            feedback.update(dimension_scores=entry["dimension_scores"],score=_weighted(entry["dimension_scores"]),
                            feedback=entry["feedback"],source=row["evaluation_source"],evidence=entry.get("evidence",[]),
                            matched_concepts=[],missing_concepts=[])
        questions.append(feedback)
    skill_groups=defaultdict(list)
    dimensions=defaultdict(list)
    for q in questions:
        if q["score"] is not None: skill_groups[q["skill"]].append(q["score"])
        for dim,v in q["dimension_scores"].items():
            if v is not None: dimensions[dim].append(v)
    skills={key:round(sum(v)/len(v)) for key,v in skill_groups.items()}
    scores=[q["score"] for q in questions if q["score"] is not None]
    weakest=min(skills,key=skills.get) if skills else next((q["skill"] for q in questions),"your target skill")
    plan=[f"Review one foundational concept in {weakest}.",f"Explain {weakest} using a worked example.",
          f"Compare two approaches involving {weakest}.","Write a test for an edge case from this interview.",
          "Revisit one incomplete answer and add evidence.","Practise explaining the same decision in two minutes.",
          "Repeat the interview and compare the specificity of your examples."]
    return {"id":sid,"session_id":sid,"title":config["title"],"config":config,"status":row["status"],
            "reason":row["reason"],"termination_reason":row["reason"],"created_at":row["created_at"],"finished_at":row["finished_at"],
            "source":row["evaluation_source"] or "Local heuristic rubric",
            "score_note":"Scores average submitted answers only. Local feedback looks for reference language, examples and reasoning cues; technical correctness needs review.",
            "duration_seconds":max(0,round(config["duration_minutes"]*60 - max(0,row["deadline"]-(row["paused_at"] or row["finished_at"] or time.time())))),
            "overall_score":round(sum(scores)/len(scores)) if scores else None,
            "dimension_scores":{d:round(sum(dimensions[d])/len(dimensions[d])) if dimensions[d] else None for d in WEIGHTS},
            "skills":skills,"questions":questions,"answered":sum(q["status"]=="answered" for q in questions),"skipped":sum(q["status"]=="skipped" for q in questions),
            "unanswered":sum(q["status"]=="unanswered" for q in questions),"total":len(questions),
            "partial":row["status"]!="completed" or any(q["status"]!="answered" for q in questions),
            "seven_day_plan":plan,"proctoring":{"warning_count":row["warning_count"],"events":_events(conn,sid)}}

def get_report(conn,owner_id,sid):
    with _transaction(conn):
        _expire(conn,owner_id,time.time())
        if _read(conn,owner_id,sid)["status"] not in CLOSED:
            raise DomainError(409,"Finish the interview to view its report.")
        return _report(conn,owner_id,sid)

def save_evaluation(conn,owner_id,sid,feedback,source):
    source=_text(source,"Evaluation source",120,True)
    with _transaction(conn):
        record=_read(conn,owner_id,sid)
        if record["status"] not in CLOSED: raise DomainError(409,"Interview is still in progress.")
        ids={q["id"] for q in _question_rows(conn,sid) if q["answer"] is not None and not q["skipped"]}
        if not isinstance(feedback,list) or len(feedback)!=len(ids):
            raise DomainError(422,"Evaluation must cover every submitted answer once.")
        entries=[]
        for item in feedback:
            if not isinstance(item,dict) or item.get("question_id") not in ids:
                raise DomainError(422,"Evaluation contains an unknown or repeated question.")
            ids.remove(item["question_id"])
            scores=item.get("dimension_scores")
            if not isinstance(scores,dict) or set(scores)!=set(WEIGHTS):
                raise DomainError(422,"Evaluation dimensions are incomplete.")
            scores={key:None if value is None else _integer(value,"Dimension score",0,100) for key,value in scores.items()}
            if _weighted(scores) is None and source not in {"mock","Development fixture (mock)"}:
                raise DomainError(422,"At least one dimension must have a score.")
            entries.append({"question_id":item["question_id"],"dimension_scores":scores,"feedback":_text(item.get("feedback"),"Feedback",4000,True),
                            "evidence":_strings(item.get("evidence",[]),"Evidence",8,600)})
        conn.execute("UPDATE interview_sessions SET evaluation=?,evaluation_source=? WHERE id=? AND owner=?",
                     (json.dumps(entries),source,sid,owner_id))
        return _report(conn,owner_id,sid)
