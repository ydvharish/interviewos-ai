import assert from 'node:assert/strict';
import test from 'node:test';
import {englishSpeechAvailable,startEnglishSpeech} from '../web/local-speech.js';

test('optional ASR downloads on demand and flushes queued finals before disposing the microphone',async t=>{
  const src=[], statuses=[], chunks=[], recs=[];
  let mediaCalls=0, modelLoads=0, track, processor;
  const realTimeout=globalThis.setTimeout;
  t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
    const timer=realTimeout(fn,ms,...args);
    if(ms>=45000) timer.unref();
    return timer;
  });
  class Recognizer {
    constructor(){ this.events={}; recs.push(this); }
    on(name,fn){ this.events[name]=fn; }
    remove(){ this.removed=true; }
    acceptWaveform() { queueMicrotask(()=>this.events.partialresult?.({result:{partial:'one zero'}})); }
    retrieveFinalResult() {
      queueMicrotask(()=>this.events.result?.({result:{text:this===recs[0]?'one zero one':''}}));
    }
  }
  class Model {
    constructor(url) {
      src.push(url); this.events={}; modelLoads++;
      queueMicrotask(()=>this.events.load({result:true}));
    }
    on(name,fn){ this.events[name]=fn; }
    terminate(){}
    get KaldiRecognizer(){ return Recognizer; }
  }
  const node=()=>({connect(){},disconnect(){}});
  class Audio {
    sampleRate=16000; state='running';
    async resume(){}
    async close(){ this.state='closed'; }
    createMediaStreamSource(){ return node(); }
    createScriptProcessor(){ return processor=node(); }
    createGain(){ return {...node(),gain:{}}; }
    createBuffer(){ return {}; }
  }
  Object.defineProperty(globalThis,'navigator',{value:{mediaDevices:{
    async getUserMedia(constraints){
      mediaCalls++; assert.equal(constraints.video,false);
      track={readyState:'live',stop(){this.readyState='ended';},addEventListener(){}};
      return {getAudioTracks:()=>[track],getTracks:()=>[track]};
    }
  }},configurable:true});
  Object.assign(globalThis,{AudioContext:Audio,Worker:class {},Vosk:{Model},
    document:{createElement:()=>({remove(){}}),head:{append(script){src.push(script.src);queueMicrotask(()=>script.onload());}}}});
  t.mock.method(globalThis,'fetch',async url=>{
    src.push(String(url));
    return {ok:true,redirected:false,json:async()=>({sdk_version:'0.0.8',model:'vosk-model-small-en-us-0.15'})};
  });
  assert.equal(await englishSpeechAvailable(),true);
  assert.deepEqual([mediaCalls,modelLoads],[0,0]);
  assert.ok(src.at(-1).endsWith('/manifest.json'));
  const handle=await startEnglishSpeech({onText:(text,final)=>chunks.push([text,final]),onStatus:s=>statuses.push(s)});
  assert.deepEqual([mediaCalls,modelLoads],[1,1]);
  processor.onaudioprocess({inputBuffer:{}});
  processor.onaudioprocess({inputBuffer:{}});
  await new Promise(resolve=>queueMicrotask(resolve));
  await handle.finish();
  handle.stop();
  assert.deepEqual(chunks,[['one zero',false],['one zero one',true]]);
  assert.equal(track.readyState,'ended');
  assert.ok(recs.every(rec=>rec.removed));
  assert.ok(statuses.some(s=>s.includes('Listening')));
  assert.ok(src.every(url=>url.startsWith(new URL('../web/assets/speech/',import.meta.url).href)));
  const cancelled=new AbortController();
  cancelled.abort();
  await assert.rejects(startEnglishSpeech({signal:cancelled.signal,onText(){}}),{name:'AbortError'});
  assert.equal(mediaCalls,1);
});
