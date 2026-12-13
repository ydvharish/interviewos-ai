import {bankQuestions} from "./practice-bank.js";

import {localizedQuestions, resolveLanguage, sessionLanguages, translateQuestions} from "./languages.js";

const GUEST = "guest";
const ACTIVE = new Set(["active","paused"]);
const COUNTABLE = new Set(["tab_hidden","fullscreen_exit"]);
const ADVISORY = new Set(["face_absent","multiple_faces","head_turn","head_pose","focus_loss","focus_lost",
  "low_light","tracking_uncertain","camera_disconnected","microphone_disconnected"]);
const warningMinMs = new Map(Object.entries({
  tab_hidden:0, fullscreen_exit:0, focus_lost:0, head_side:2200, head_down:2500,
  multiple_faces:2000, face_absent:4000, phone_detected:350
}));
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const key = (...parts) => JSON.stringify(parts);
const unique = () => crypto.randomUUID();
let connection;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}
function ownerId(owner) {
  if (owner === undefined || owner === null || !String(owner).trim()) fail("Select a local profile first.");
  return String(owner);
}
function database() {
  if (connection) return connection;
  connection = new Promise((ok, no) => {
    if (!globalThis.indexedDB) { no(new Error("Browser storage is unavailable. Enable site storage for offline practice.")); return; }
    const req = indexedDB.open("interviewos-device", 1);
    req.onupgradeneeded = () => {
      for (const name of ["sessions","drafts","outbox"]) {
        const store = req.result.createObjectStore(name, {keyPath:"key"});
        store.createIndex("owner","owner");
        if (name === "drafts") store.createIndex("expires","expires");
      }
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); connection = undefined; };
      ok(req.result);
    };
    req.onerror = () => no(req.error);
  }).catch(error => { connection = undefined; throw error; });
  return connection;
}
// Every read-modify-write runs under one IndexedDB write transaction. A second
// tab cannot replace a newer answer, warning or outbox acknowledgement.
async function transaction(names, mode, work) {
  const db = await database();
  return new Promise((ok, no) => {
    const tx = db.transaction(names,mode);
    let value, error;
    function request(req, then) {
      req.onsuccess = () => {
        try { then(req.result); } catch (err) { error = err; tx.abort(); }
      };
    }
    tx.oncomplete = () => ok(value);
    tx.onabort = () => no(error || tx.error || new Error("Browser storage transaction was interrupted."));
    try { work(tx, request, result => { value = result; }); }
    catch (err) { error = err; tx.abort(); }
  });
}
function rows(name, owner) {
  return transaction([name],"readonly",(tx,req,done) => req(tx.objectStore(name).index("owner").getAll(owner),done));
}
function integer(value,min,max,label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail(label + " must be between " + min + " and " + max + ".");
  return n;
}
function promptRow(entry) {
  const item = typeof entry === "string" ? {text:entry} : entry;
  if (!item || typeof item.text !== "string" || !item.text.trim() || item.text.length > 4000) fail("Each custom question needs 1–4,000 characters.");
  return {text:item.text, skill:String(item.skill || "Custom").slice(0,100), expected_answer:String(item.expected_answer || "").slice(0,8000), criteria:Array.isArray(item.criteria) ? item.criteria.map(String).slice(0,20) : String(item.criteria || "").slice(0,2000)};
}
function randomize(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i],result[j]] = [result[j],result[i]];
  }
  return result;
}
export function prepareSession(input = {}, stamp = now(), translateMissing = false) {
  const mode = ({automatic:"auto",resume:"auto"})[input.mode] || input.mode || "auto";
  const difficulty = String(input.difficulty || "intermediate").toLowerCase();
  if (!["custom","auto","hybrid"].includes(mode)) fail("Unknown interview mode.");
  if (!["beginner","intermediate","advanced"].includes(difficulty)) fail("Unknown difficulty.");
  if (input.custom_questions && !Array.isArray(input.custom_questions)) fail("Custom questions must be a list.");
  const custom = (input.custom_questions || []).map(promptRow);
  const normalized = text => text.trim().replace(/\s+/g," ").toLowerCase();
  if (new Set(custom.map(q => normalized(q.text))).size !== custom.length) fail("Remove duplicate custom questions.");
  const count = integer(input.max_questions ?? (mode === "custom" ? Math.min(10,custom.length) : 5),1,50,"Question count");
  const percent = integer(input.custom_percent ?? 50,0,100,"Custom percentage");
  if (input.languages !== undefined && (!Array.isArray(input.languages) || !input.languages.length || input.languages.length > 25)) fail("Choose between one and 25 languages.");
  const languages = [...new Set(sessionLanguages(input).map(resolveLanguage))];
  const config = {
    languages,
    monitoring_version:integer(input.monitoring_version ?? 1,1,2,"Monitoring version"),
    voice_silence_ms:integer(input.voice_silence_ms ?? 2500,1000,10000,"Answer silence interval"),
    voice_answer_seconds:integer(input.voice_answer_seconds ?? 90,15,300,"Answer time limit"),
    mode,difficulty, max_questions:count, custom_percent:percent, category:String(input.category || "technical"),
    title:String(input.title || "Offline practice").slice(0,160),role:String(input.role || "").slice(0,160),
    strict:input.strict === true, strict_custom:input.strict_custom !== false, proctoring:input.proctoring === true,
    duration_minutes:integer(input.duration_minutes ?? 30,1,240,"Duration"),skills:(Array.isArray(input.skills) ? input.skills : []).map(s => String(s).trim().slice(0,100)).filter(Boolean).slice(0,64),
    provider:"offline", followups:false
  };
  const required = mode === "custom" ? count : mode === "hybrid" ? Math.floor((count * percent + 50)/100) : 0;
  if (required > custom.length) fail("Add " + (required-custom.length) + " more custom question(s), or reduce the custom allocation.");
  const ordered = ["random","randomized","shuffle"].includes(input.ordering) ? randomize(custom) : custom;
  const chosen = ordered.slice(0,required);
  const used = new Set(chosen.map(q => normalized(q.text)));
  const english = bankQuestions(config).filter(q => !used.has(normalized(q.text)));
  const auto = localizedQuestions(config, english, count-required, translateMissing).filter(q => !used.has(normalized(q.text))).slice(0,count-required);
  if (auto.length !== count-required) fail("The offline bank has " + auto.length + " matching questions. Reduce the question count or add more confirmed skills.");
  let selected = [...chosen,...auto];
  if (mode === "hybrid" && input.ordering === "interleaved") {
    selected = [];
    let c = 0, a = 0;
    for (let i=0; i<count; i++) {
      if (Math.round((i+1)*required/count) > c) selected.push(chosen[c++]);
      else selected.push(auto[a++]);
    }
  } else if (mode === "hybrid" && ["random","randomized","shuffle"].includes(input.ordering)) {
    selected = randomize(selected);
    if (languages.length > 1) {
      let index = 0;
      selected = selected.map(q => q.language ? auto[index++] : q);
    }
  }
  const questions = selected.map((q,i) => ({...q,language:q.language || languages[i % languages.length],id:"q"+(i+1),answer:null,skipped:false}));
  return {id:"local-"+unique(),status:"active",config,questions,current_question_id:questions[0].id,
    warning_count:0,events:[],created_at:stamp,updated_at:stamp,deadline:stamp+config.duration_minutes*60,
    source:"offline",evaluation_state:"not_started",termination_reason:null};
}
function finalize(s,status,reason,stamp) {
  s.status = status; s.termination_reason = reason; s.current_question_id = null;
  s.completed_at = stamp; s.updated_at = stamp; s.evaluation_state = "evaluated";
}
export function expire(s,stamp) {
  if (s.status === "active" && stamp >= s.deadline) finalize(s,"completed","time_limit",s.deadline);
  return s;
}
function eventKey(payload) {
  if (typeof payload.event_id !== "string" || !payload.event_id.trim() || payload.event_id.length > 160) fail("A stable submission ID is required.");
  return payload.event_id;
}
export function applyAnswer(s,payload,stamp = now()) {
  expire(s,stamp);
  const event = eventKey(payload), skipped = payload.skip === true;
  const text = skipped ? "" : payload.text;
  const prior = s.questions.find(q => q.event_id === event);
  if (prior) {
    if (prior.id !== payload.question_id || prior.answer !== text || prior.skipped !== skipped) fail("Submission ID already used.",409);
    return s;
  }
  if (s.status !== "active") fail("This interview is " + s.status + ".",409);
  if (payload.question_id !== s.current_question_id) fail("The interview has moved to a different question.",409);
  if (typeof text !== "string" || (!skipped && !text.trim()) || text.length > 20000) fail("Use 1–20,000 characters or skip the question.");
  const q = s.questions.find(q => q.id === s.current_question_id);
  Object.assign(q,{event_id:event,answer:text,skipped,answered_at:stamp});
  s.current_question_id = s.questions.find(q => q.answer === null)?.id || null;
  s.updated_at = stamp;
  if (!s.current_question_id) finalize(s,"completed",null,stamp);
  return s;
}
export function applyEvent(s,payload,stamp = now()) {
  expire(s,stamp);
  const id = eventKey(payload), kind = payload.kind;
  if (!COUNTABLE.has(kind) && !ADVISORY.has(kind) && !warningMinMs.has(kind) && kind !== "background_audio" && kind !== "speech_during_quiet_interval") fail("Unknown monitoring event.");
  const prior = s.events.find(e => e.event_id === id);
  if (prior) {
    if (prior.kind !== kind) fail("Event ID already used.",409);
    return s;
  }
  if (s.status !== "active" || !s.config.proctoring) return s;
  const phone = s.config.monitoring_version === 2 && kind === 'phone_detected';
  const previous = s.events.findLast(e => e.countable && (!phone || e.kind === kind));
  const minimum = warningMinMs.get(kind);
  const eligible = s.config.monitoring_version === 2
    ? minimum !== undefined && (Number.isFinite(payload.duration_ms) ? payload.duration_ms : 0) >= minimum
    : s.config.strict && COUNTABLE.has(kind);
  const countable = eligible && (!previous || stamp-previous.received_at >= 8);
  if (!countable && s.events.length >= 500) fail("Monitoring advisory event limit reached.",429);
  s.events.push({event_id:id,kind,countable,counted:countable,received_at:stamp,occurred_at:Number.isFinite(payload.occurred_at) ? payload.occurred_at : stamp,duration_ms:Math.max(0,Math.min(86400000,Number(payload.duration_ms)||0))});
  if (countable) s.warning_count++;
  s.updated_at = stamp;
  if (s.config.strict && s.warning_count >= 5) finalize(s,"terminated","warning_limit",stamp);
  return s;
}
export function makeReport(s) {
  const answered = s.questions.filter(q => q.answer !== null && !q.skipped).length;
  const skipped = s.questions.filter(q => q.skipped).length;
  const questions = s.questions.map(q => ({...q,score:null,feedback:q.skipped ? "Skipped." : q.answer === null ? "Unanswered." :
    q.expected_answer ? "Compare your explanation with the supplied reference answer." : "Review whether your answer states a specific example, explains your reasoning, and identifies a trade-off."}));
  const skills = [...new Set(questions.map(q => q.skill))];
  const weakest = questions.find(q => q.answer === null || q.skipped)?.skill || skills[0] || "your target skill";
  return {id:s.id,session_id:s.id,status:s.status,config:s.config,source:"Offline self-review",overall_score:null,skills:{},
    questions,answered,skipped,unanswered:questions.length-answered-skipped,partial:s.status !== "completed" || answered < questions.length,
    termination_reason:s.termination_reason,duration_seconds:Math.max(0,(s.completed_at || s.updated_at)-s.created_at),
    proctoring:{warning_count:s.warning_count,events:s.events},seven_day_plan:[
      "Review the session transcript and identify one answer to revise.",
      "Read a reference on " + weakest + " and write a concise explanation.",
      "Work through one example involving " + weakest + ".",
      "Explain one alternative and its trade-offs aloud.",
      "Practice two questions under a short time limit.",
      "Compare revised answers against the reference or a trusted reviewer.",
      "Repeat the interview and compare it with the first transcript."
    ]};
}
function scope(owner) {
  owner = ownerId(owner);
  function update(id,action) {
    return transaction(["sessions"],"readwrite",(tx,req,done) => {
      const store = tx.objectStore("sessions");
      req(store.get(key(owner,id)),row => {
        if (!row) fail("Local interview not found for this profile.",404);
        const stamp = now();
        expire(row.session,stamp);
        const result = action(row.session,stamp);
        store.put(row); done(result);
      });
    });
  }
  return {
    forOwner:scope,
    async create(config) {
      const session = prepareSession(config, now(), true);
      await translateQuestions(session.questions);
      return transaction(["sessions"],"readwrite",(tx,req,done) => {
        const store = tx.objectStore("sessions");
        req(store.index("owner").getAll(owner),existing => {
          for (const row of existing) {
            const active = ACTIVE.has(row.session.status);
            expire(row.session,now());
            if (ACTIVE.has(row.session.status)) fail("Resume or finish the existing local interview first.",409);
            if (active) store.put(row);
          }
          store.add({key:key(owner,session.id),owner,session}); done(session);
        });
      });
    },
    get:id => update(id,s => s),
    async list() {
      const data = await rows("sessions",owner);
      return Promise.all(data.map(row => row.session).sort((a,b) => b.created_at-a.created_at).map(s => ACTIVE.has(s.status) ? this.get(s.id) : s));
    },
    answer:(id,payload) => update(id,(s,stamp) => applyAnswer(s,payload,stamp)),
    event:(id,payload) => update(id,(s,stamp) => applyEvent(s,payload,stamp)),
    transition:(id,action) => update(id,(s,stamp) => transition(s,action,stamp)),
    finish(id) { return this.transition(id,"finish"); },
    async report(id) { return makeReport(await this.get(id)); },
    remove:id => transaction(["sessions","drafts"],"readwrite",(tx,req) => {
      tx.objectStore("sessions").delete(key(owner,id));
      const store = tx.objectStore("drafts");
      req(store.index("owner").getAll(owner),all => all.filter(row => row.sid===id).forEach(row => store.delete(row.key)));
    })
  };
}
export function transition(s,action,stamp = now()) {
  if (action === "finish" || action === "complete") {
    if (ACTIVE.has(s.status)) finalize(s,"completed","user_finished",stamp);
  } else if (action === "pause" && s.status === "active") {
    s.status = "paused"; s.remaining_seconds = Math.max(0,s.deadline-stamp); s.updated_at = stamp;
  } else if (action === "resume" && s.status === "paused") {
    s.status = "active"; s.deadline = stamp+s.remaining_seconds; s.updated_at = stamp;
  } else fail("This transition is unavailable.",409);
  return s;
}
export const offline = scope(GUEST);
export async function saveDraft(owner,sid,qid,text) {
  owner = ownerId(owner);
  if (typeof text !== "string" || text.length>20000) fail("Draft exceeds 20,000 characters.");
  const entry = {key:key(owner,sid,qid),owner,sid,qid,text,expires:now()+7*DAY};
  return transaction(["drafts"],"readwrite",tx => {
    const store = tx.objectStore("drafts");
    if (text.length) store.put(entry); else store.delete(entry.key);
  });
}
export function readDraft(owner,sid,qid) {
  return transaction(["drafts"],"readwrite",(tx,req,done) => {
    const k = key(ownerId(owner),sid,qid), store = tx.objectStore("drafts");
    req(store.get(k),entry => {
      if (entry && entry.expires <= now()) store.delete(k);
      done(entry && entry.expires > now() ? entry.text : "");
    });
  });
}
function expireDrafts() {
  return transaction(["drafts"],"readwrite",(tx,req) => {
    const store = tx.objectStore("drafts");
    req(store.index("expires").getAllKeys(IDBKeyRange.upperBound(now())),keys => keys.forEach(k => store.delete(k)));
  });
}
export function queueAnswer(owner,sid,payload) {
  owner = ownerId(owner);
  if (owner === GUEST) fail("Sign in before queuing a server submission.");
  const k = key(owner,sid,eventKey(payload));
  if (!sid || !payload.question_id || typeof payload.text !== "string" || payload.text.length > 20000) fail("Invalid queued submission.");
  return transaction(["outbox"],"readwrite",(tx,req,done) => {
    const store = tx.objectStore("outbox");
    req(store.get(k),prior => {
      if (prior && (prior.payload.question_id!==payload.question_id || prior.payload.text!==payload.text || !!prior.payload.skip!==!!payload.skip)) fail("Submission ID already used.",409);
      if (!prior) store.add({key:k,owner,sid,payload,created:Date.now()});
      done(k);
    });
  });
}
export async function pendingAnswers(owner) {
  return (await rows("outbox",ownerId(owner))).sort((a,b) => a.created-b.created);
}
const flushing = new Map();
export function flushAnswers(owner,send) {
  owner = ownerId(owner);
  if (flushing.has(owner)) return flushing.get(owner);
  const task = (async () => {
    let synced = 0, error = null, status = null;
    const blockedSessions = new Set();
    for (const row of await pendingAnswers(owner)) {
      if (blockedSessions.has(row.sid)) continue;
      try {
        await send(row.sid,row.payload);
        await transaction(["outbox","drafts"],"readwrite",tx => {
          tx.objectStore("outbox").delete(row.key);
          tx.objectStore("drafts").delete(key(owner,row.sid,row.payload.question_id));
        });
        synced++;
      } catch (e) {
        error ||= String(e.message || e); status ||= e.status || null;
        if (!e.status || [401,403,429].includes(e.status) || e.status >= 500) break;
        blockedSessions.add(row.sid);
      }
    }
    return {synced,remaining:(await pendingAnswers(owner)).length,error,status};
  })().finally(() => flushing.delete(owner));
  flushing.set(owner,task);
  return task;
}
// Call only on an explicit request to delete device data. Sign-out must leave
// unsynchronized answers available to the same account on its next sign-in.
export function clearLocalData(owner = GUEST) {
  owner = ownerId(owner);
  return transaction(["sessions","drafts","outbox"],"readwrite",(tx,req) => {
    for (const name of ["sessions","drafts","outbox"]) {
      const store = tx.objectStore(name);
      req(store.index("owner").getAllKeys(owner),keys => keys.forEach(k => store.delete(k)));
    }
  });
}
export async function registerOffline() {
  await expireDrafts();
  if (!globalThis.navigator?.serviceWorker) return false;
  const scopeURL = new URL("./",import.meta.url);
  const registration = await navigator.serviceWorker.register(new URL("sw.js",scopeURL),{scope:scopeURL.pathname,updateViaCache:"none"});
  if (!registration.active) {
    const worker = registration.installing || registration.waiting;
    if (!worker) throw new Error("Offline shell installation did not start.");
    await new Promise((ok,no) => {
      function change() {
        if (worker.state === "activated" || worker.state === "redundant") {
          worker.removeEventListener("statechange",change);
          if (worker.state === "activated") ok();
          else no(new Error("Offline shell installation failed. Reopen the app online to retry."));
        }
      }
      worker.addEventListener("statechange",change); change();
    });
  }
  return true;
}
