import {test} from "node:test";
import assert from "node:assert/strict";
import {prepareSession,applyEvent,applyAnswer,makeReport} from "../web/offline.js";
import {pdfFromPages,reportSections} from "../web/report.js";

test("language selection rotates prompts, retains custom wording and accepts mixed-script answers", () => {
  const s = prepareSession({mode:"auto",skills:["SQL"],languages:["hi","en","hi-Latn"],max_questions:3},0);
  assert.deepEqual(s.questions.map(q=>q.language),["hi","en","hi-Latn"]);
  assert.match(s.questions[0].text,/कैसे/);
  assert.match(s.questions[2].text,/kaise/);
  applyAnswer(s,{question_id:"q1",event_id:"mixed",text:"मैं SQL indexes use करता हूँ।"},1);
  assert.equal(makeReport(s).questions[0].answer,"मैं SQL indexes use करता हूँ।");
  const exact=prepareSession({mode:"custom",languages:["it"],custom_questions:["  Come funziona SQL?  "]},0);
  assert.equal(exact.questions[0].text,"  Come funziona SQL?  ");
  assert.equal(exact.questions[0].language,"it");
  assert.throws(()=>prepareSession({languages:["it"],max_questions:1}),/custom questions/);
});

const custom = {mode:"custom",custom_questions:["  One?","Two?"],strict_custom:true};
test("strict custom preserves exact prompts and stable order, even after short answers", () => {
  const s = prepareSession(custom,0);
  assert.deepEqual(s.questions.map(q=>q.text),custom.custom_questions);
  const answer = {question_id:"q1",text:"Yes.",event_id:"ack-one"};
  applyAnswer(s,answer,1); applyAnswer(s,answer,2);
  assert.equal(s.questions.length,2); assert.equal(s.current_question_id,"q2");
  assert.throws(()=>applyAnswer(s,{...answer,text:"Changed."},3),{status:409});
  applyAnswer(s,{question_id:"q2",text:"",skip:true,event_id:"ack-two"},5);
  assert.equal(s.status,"completed"); assert.equal(makeReport(s).answered,1);
  assert.equal(makeReport(s).skipped,1); assert.equal(makeReport(s).overall_score,null);
});
test("hybrid allocation is deterministic and rejects shortage", () => {
  const cfg = {...custom,mode:"hybrid",skills:["SQL"],custom_percent:50,max_questions:3,ordering:"interleaved"};
  const s = prepareSession(cfg,0);
  assert.deepEqual(s.questions.map(q=>q.skill),["Custom","SQL","Custom"]);
  assert.throws(()=>prepareSession({...cfg,max_questions:5}),/more custom question/);
  assert.throws(()=>prepareSession({...cfg,difficulty:"expert"}),/difficulty/);
  assert.throws(()=>prepareSession({...cfg,custom_questions:["a"," A "]}),/duplicate/);
});
test("level and review-confirmed skills drive deterministic offline questions", () => {
  const base = {mode:"auto",skills:["React","Docker"],max_questions:3};
  const q = x=>prepareSession(x,0).questions.map(q=>q.text);
  assert.deepEqual(q(base),q(base)); assert.notDeepEqual(q({...base,difficulty:"advanced"}),q({...base,difficulty:"beginner"}));
  assert.deepEqual(prepareSession(base,0).questions.map(x=>x.skill),["React","Docker","React"]);
});
test("warning cooldown, idempotency, advisory separation and terminal integrity", () => {
  const s = prepareSession({...custom,strict:true,proctoring:true},0);
  applyAnswer(s,{question_id:"q1",text:"First answer.",event_id:"a1"},1);
  applyEvent(s,{kind:"head_turn",event_id:"pose"},2);
  for (const kind of ["head_pose","focus_lost","camera_disconnected","microphone_disconnected"])
    applyEvent(s,{kind,event_id:kind},3);
  assert.equal(s.warning_count,0);
  applyEvent(s,{kind:"tab_hidden",event_id:"one"},10);
  applyEvent(s,{kind:"tab_hidden",event_id:"one"},20);
  applyEvent(s,{kind:"fullscreen_exit",event_id:"duplicate-incident"},11);
  assert.equal(s.warning_count,1);
  for (let i=2;i<=5;i++) applyEvent(s,{kind:"tab_hidden",event_id:"w"+i},10*i);
  assert.equal(s.status,"terminated");
  assert.equal(s.questions[0].answer,"First answer.");
  assert.throws(()=>applyAnswer(s,{question_id:"q2",text:"Late",event_id:"late"},51),{status:409});
  assert.equal(makeReport(s).partial,true); assert.equal(makeReport(s).proctoring.warning_count,5);
});
test("new monitored practice counts sustained observations and keeps ambiguous sounds separate", () => {
  for (const strict of [false,true]) {
    const s=prepareSession({...custom,strict,proctoring:true,monitoring_version:2},0);
    const warn=(kind,id,t,duration_ms)=>applyEvent(s,{kind,event_id:id,duration_ms},t);
    warn("head_down","brief",1,300);
    warn("background_audio","sound",2,5000);
    assert.equal(s.warning_count,0);
    warn("head_side","side",5,4000);
    warn("head_side","side",17,4000);
    warn("tab_hidden","correlated",6,0);
    assert.equal(s.warning_count,1);
    for (const [i,kind] of ["multiple_faces","head_down","phone_detected","tab_hidden"].entries())
      warn(kind,"next-"+i,20+10*i,5000);
    assert.equal(s.warning_count,5);
    assert.equal(s.status,strict ? "terminated" : "active");
  }
});
test("a confirmed phone after another warning counts promptly but a duplicate phone does not", () => {
  const s=prepareSession({...custom,strict:true,proctoring:true,monitoring_version:2},0);
  const warn=(kind,id,t,duration_ms)=>applyEvent(s,{kind,event_id:id,duration_ms},t);
  warn("head_side","side",2,2200);
  warn("phone_detected","too-short",3,349);
  assert.equal(s.warning_count,1);
  warn("phone_detected","phone",3,350);
  warn("phone_detected","repeat",4,600);
  assert.equal(s.warning_count,2);
});
test("deadline applies before answer acceptance, and advisory practice never increments", () => {
  const s = prepareSession({...custom,proctoring:true,strict:false,duration_minutes:1},100);
  applyEvent(s,{kind:"tab_hidden",event_id:"e"},110); assert.equal(s.warning_count,0);
  assert.throws(()=>applyAnswer(s,{question_id:"q1",text:"Late",event_id:"a"},160),{status:409});
  assert.equal(s.termination_reason,"time_limit");
});
test("reports preserve Unicode content, PDF cross-reference offsets and EOF", async () => {
  const s=prepareSession({mode:"custom",custom_questions:["हिन्दी प्रश्न?"],max_questions:1},1);
  applyAnswer(s,{question_id:"q1",text:"मेरा उत्तर",event_id:"x"},2);
  const sections=reportSections(makeReport(s),s);
  assert.ok(sections.some(x=>x.text.includes("मेरा उत्तर")));
  const blob=pdfFromPages([{image:new Uint8Array([255,216,255,217]),lines:[{text:"हिन्दी",size:12,x:20,y:20}]}],10,10);
  const b=Buffer.from(await blob.arrayBuffer());
  const t=b.toString("latin1"); assert.ok(t.startsWith("%PDF-1.7")); assert.ok(t.endsWith("%%EOF\n"));
  assert.equal(t.slice(Number(t.match(/startxref\n(\d+)/)[1]),-1).slice(0,4),"xref");
  for(const [i,match] of [...t.matchAll(/^(\d{10}) 00000 n /gm)].entries())
    assert.ok(t.slice(Number(match[1])).startsWith(String(i+1)+" 0 obj"));
});
