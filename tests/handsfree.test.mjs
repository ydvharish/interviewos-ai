import test from "node:test";
import assert from "node:assert/strict";
import {HandsFreeSpeech,QuietIntervalGate,BackgroundAudioMonitor} from "../web/handsfree.js";

function native(t,opts={}) {
  t.mock.timers.enable({apis:["setTimeout"]});
  const recs=[], drafts=[], submitted=[], stops=[], statuses=[];
  class Recognition {
    processLocally=false;
    constructor(){recs.push(this);}
    start(){this.onstart?.();}
    stop(){this.stopping=true;}
    abort(){this.aborted=true;}
    result(...segments){
      this.onresult?.({results:segments.map(([text,final=true])=>({isFinal:final,0:{transcript:text}}))});
    }
    end(){this.onend?.();}
  }
  const original=Object.getOwnPropertyDescriptor(globalThis,"SpeechRecognition");
  Object.defineProperty(globalThis,"SpeechRecognition",{value:Recognition,configurable:true});
  const unit=new HandsFreeSpeech({onText:t=>drafts.push(t),onSubmit:t=>submitted.push(t),
    onStop:r=>stops.push(r),onStatus:s=>statuses.push(s),...opts});
  t.after(()=>{unit.stop();if(original)Object.defineProperty(globalThis,"SpeechRecognition",original);else delete globalThis.SpeechRecognition;});
  return {unit,recs,drafts,submitted,stops,statuses,tick:ms=>t.mock.timers.tick(ms)};
}

test("silence endpoint waits for late final words, deduplicates repeated recognition indices and commits once",async t=>{
  const {unit,recs,drafts,submitted,stops,tick}=native(t);
  await unit.start({initialText:"My approach:",silenceMs:1000});
  const r=recs[0], stale=r.onend;
  r.onspeechstart();
  r.result(["use",true],["a que",false]);
  tick(1200);assert.equal(r.stopping,undefined);
  r.result(["use",true],["a queue",false]);r.onspeechend();
  tick(1000);assert.equal(r.stopping,true);assert.deepEqual(submitted,[]);
  r.result(["use",true],["a queue.",true]);r.end();
  stale();tick(2000);
  assert.deepEqual(submitted,["My approach: use a queue."]);
  assert.equal(drafts.at(-1),submitted[0]);assert.deepEqual(stops,["submitted"]);
});
test("normal recognizer endpoint restarts within a pause and preserves earlier finals",async t=>{
  const {unit,recs,submitted,tick}=native(t);
  await unit.start({silenceMs:1800});
  recs[0].result(["First argument."]);recs[0].end();
  tick(300);assert.equal(recs.length,2);
  recs[1].onspeechstart();
  tick(1900);assert.deepEqual(submitted,[]);
  recs[1].result(["Second argument."]);recs[1].onspeechend();tick(1800);recs[1].end();
  assert.deepEqual(submitted,["First argument. Second argument."]);
});
test("replayed identical result arrays do not perpetually postpone silence submission",async t=>{
  const {unit,recs,submitted,tick}=native(t);
  await unit.start({silenceMs:800});
  const r=recs[0];r.result(["Final answer"]);tick(400);r.result(["Final answer"]);tick(400);
  assert.equal(r.stopping,true);r.end();
  assert.deepEqual(submitted,["Final answer"]);
});
test("max answer duration stops an active recording and preserves final speech",async t=>{
  const {unit,recs,submitted,tick}=native(t);
  await unit.start({maxAnswerMs:5000});
  recs[0].onspeechstart();recs[0].result(["An example"]);tick(5000);
  assert.equal(recs[0].stopping,true);
  recs[0].result(["An example with detail."]);recs[0].end();
  assert.deepEqual(submitted,["An example with detail."]);
});
test("never auto-submit existing text, empty audio or unfinished interim words",async t=>{
  const {unit,recs,submitted,stops,drafts,tick}=native(t);
  await unit.start({initialText:"Existing typed note.",maxAnswerMs:5000});
  tick(5000);recs[0].end();assert.deepEqual(submitted,[]);assert.equal(stops.at(-1),"empty");
  await unit.start({silenceMs:800});
  recs[1].result(["Partial",true],["unfinished thought",false]);
  tick(800);recs[1].end();assert.deepEqual(submitted,[]);
  assert.equal(drafts.at(-1),"Partial unfinished thought");assert.equal(stops.at(-1),"error");
});
test("old callbacks and permission errors do not write text into the next question",async t=>{
  const {unit,recs,drafts,submitted,stops,tick}=native(t);
  await unit.start();const lateResult=recs[0].onresult, lateEnd=recs[0].onend;
  unit.stop();await unit.start();
  lateResult({results:[{isFinal:true,0:{transcript:"wrong question"}}]});lateEnd();
  assert.deepEqual(drafts,[]);assert.equal(recs.length,2);
  recs[1].result(["Retain my transcript"]);recs[1].onerror({error:"audio-capture"});
  tick(10000);
  assert.equal(drafts.at(-1),"Retain my transcript");assert.deepEqual(submitted,[]);
  assert.deepEqual(stops,["stopped","mic-loss"]);
});
test("local recognition stays local and handles an unavailable language pack without cloud fallback",async t=>{
  const {unit,recs,stops}=native(t);
  globalThis.SpeechRecognition.available=async()=>"downloadable";
  await assert.rejects(unit.start({language:"hi-IN",localOnly:true,allowLocalModel:true}),/On-device speech/);
  assert.equal(recs[0].processLocally,true);assert.equal(recs[0].onresult,undefined);assert.deepEqual(stops,["error"]);
});
test("opted-in on-device English fallback flushes final words before auto-submission",async t=>{
  let callbacks,stopped=false;
  const {unit,submitted,drafts,tick}=native(t,{startLocalSpeech:async options=>{
    callbacks=options;
    return {stop(){stopped=true;},async finish(){options.onText("final words",true);}};
  }});
  globalThis.SpeechRecognition.available=async()=>"unavailable";
  await unit.start({language:"en-GB",allowLocalModel:true,silenceMs:800});
  callbacks.onText("An answer",true);callbacks.onText("final wor",false);
  assert.equal(drafts.at(-1),"An answer final wor");tick(800);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(submitted,["An answer final words"]);assert.ok(stopped);
});
test("stopping during asynchronous language lookup never opens the microphone",async t=>{
  const {unit,recs,stops}=native(t);
  let done;
  globalThis.SpeechRecognition.available=()=>new Promise(r=>{done=r;});
  const pending=unit.start();unit.stop();done("available");
  assert.equal(await pending,false);assert.equal(recs[0].onresult,undefined);assert.deepEqual(stops,["stopped"]);
});
test("background activity only reports sustained sound in eligible quiet intervals, with recovery and cooldown",()=>{
  const gate=new QuietIntervalGate(), events=[];
  function samples(start,end,level,suppressed=false){
    for(let t=start;t<=end;t+=125){const event=gate.sample(level,t,suppressed);if(event)events.push(event);}
  }
  samples(0,5000,.3,true);assert.equal(events.length,0);
  samples(5125,6500,.3);samples(6625,8000,.001);assert.equal(events.length,0);
  samples(8125,15000,.1);assert.equal(events.length,1);assert.equal(events[0].advisory,true);
  samples(15125,19000,.001);samples(19125,24000,.2);assert.equal(events.length,1);
  samples(24125,40000,.2,true);assert.equal(events.length,1);
  samples(40125,45000,.15);assert.equal(events.length,2);
  assert.deepEqual(Object.keys(events[0]).sort(),["advisory","duration_ms"]);
});
test("delayed samples cannot manufacture two seconds of continuous sound",()=>{
  const gate=new QuietIntervalGate({settleMs:0});
  assert.equal(gate.sample(.5,0),null);assert.equal(gate.sample(.5,5000),null);
  assert.equal(gate.sample(.5,5300),null);
});
test("speech and amplitude share one quiet-interval incident gate",()=>{
  const gate=new QuietIntervalGate();
  for(let t=0;t<=1000;t+=125)gate.sample(.2,t);
  assert.deepEqual(gate.claim(1000,900),{advisory:true,duration_ms:900});
  for(let t=1125;t<=5000;t+=125)assert.equal(gate.sample(.2,t),null);
  assert.equal(gate.claim(5000,2000),null);
  gate.sample(.2,6000,true);assert.equal(gate.claim(50000,2000),null);
});
test("monitor cancellation while permission is pending releases the resulting stream",async t=>{
  const initial=Object.getOwnPropertyDescriptor(globalThis,"AudioContext");
  const media=Object.getOwnPropertyDescriptor(navigator,"mediaDevices");
  let finish,stopped=0;
  Object.defineProperty(globalThis,"AudioContext",{value:class {},configurable:true});
  Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:()=>new Promise(r=>{finish=r;})},configurable:true});
  t.after(()=>{
    if(initial)Object.defineProperty(globalThis,"AudioContext",initial);else delete globalThis.AudioContext;
    if(media)Object.defineProperty(navigator,"mediaDevices",media);else delete navigator.mediaDevices;
  });
  const monitor=new BackgroundAudioMonitor();
  const pending=monitor.start();monitor.stop();
  finish({getTracks:()=>[{stop:()=>stopped++}]});
  assert.equal(await pending,false);assert.equal(stopped,1);
});
