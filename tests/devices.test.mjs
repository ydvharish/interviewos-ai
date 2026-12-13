import test from 'node:test';
import assert from 'node:assert/strict';
import {PoseMonitor, orientation, delta} from '../web/pose.js';
import {InterviewDevices, encodeWav} from '../web/devices.js';

const pose = {pitch:0,roll:0,yaw:0};
const identity = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];

test('neutral and axis rotations retain degree and sign', () => {
  const neutral=orientation(identity);
  for (const v of Object.values(neutral)) assert.equal(Math.abs(v),0);
  assert.equal(orientation([1,2]),null);
  assert.equal(orientation(Array(16).fill(0)),null);
  const c=Math.cos(Math.PI/6),s=Math.sin(Math.PI/6);
  const yaw=orientation([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]);
  assert.ok(Math.abs(yaw.yaw-30)<1e-5);
  const roll=orientation([c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1]);
  assert.ok(Math.abs(roll.roll-30)<1e-5);
  assert.equal(delta(-179,179),2);
});

test('sustained pose, face absence and multiple faces emit once each', () => {
  const monitor=new PoseMonitor();
  monitor.neutral=pose;
  const events=[];
  for (let i=0;i<=6000;i+=200) events.push(monitor.update(1,{...pose,yaw:35},i));
  for (let i=6200;i<=12400;i+=200) events.push(monitor.update(0,null,i));
  for (let i=12600;i<=16200;i+=200) events.push(monitor.update(2,null,i));
  assert.deepEqual(events.filter(Boolean), [
    {kind:'head_side',duration_ms:2200},{kind:'face_absent',duration_ms:5000},
    {kind:'multiple_faces',duration_ms:3000}
  ]);
});

test('hidden-tab intervals, brief movement and recovery cannot manufacture sustained events', () => {
  const m=new PoseMonitor();
  m.neutral=pose;
  assert.equal(m.update(2,null,0),null);
  assert.equal(m.update(2,null,10000),null);
  for(let t=10200;t<12500;t+=200)assert.equal(m.update(2,null,t),null);
  assert.equal(m.update(1,pose,12600),null);
  assert.equal(m.update(2,null,12800),null);
});

test('strict browser events group linked visibility/fullscreen changes and detach on stop', () => {
  globalThis.document=new EventTarget();
  globalThis.window=new EventTarget();
  document.hidden=false;
  document.fullscreenElement={};
  const events=[];
  const room=new InterviewDevices({onEvent:(kind,id,metadata)=>events.push({kind,id,...metadata})});
  room.startMonitoring({strict:true});
  document.hidden=true;
  document.dispatchEvent(new Event('visibilitychange'));
  document.fullscreenElement=null;
  document.dispatchEvent(new Event('fullscreenchange'));
  assert.equal(events.length,1);
  assert.equal(events[0].kind,'tab_hidden');
  assert.equal(events[0].advisory,false);
  assert.match(events[0].id,/^[a-f0-9-]{36}$/);
  room.dispose();
  document.hidden=false;
  document.dispatchEvent(new Event('visibilitychange'));
  document.hidden=true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(events.length,1);
});

test('standard monitored practice sends tab events as advisory observations', () => {
  globalThis.document=new EventTarget();
  globalThis.window=new EventTarget();
  document.hidden=false;
  const events=[];
  const room=new InterviewDevices({onEvent:(kind,_id,details)=>events.push({kind,...details})});
  room.startMonitoring();
  document.hidden=true;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(events,[{kind:'tab_hidden',advisory:true,duration_ms:0}]);
  room.dispose();
});

test('dictation requires explicit remote consent and captures only final transcript once', async () => {
  let rec;
  class Recognition {
    constructor(){rec=this;}
    start(){this.started=true;}
    stop(){this.onend?.();}
    abort(){this.started=false;}
  }
  globalThis.SpeechRecognition=Recognition;
  const lines=[];
  const room=new InterviewDevices({onTranscript:line=>lines.push(line)});
  await assert.rejects(room.startVoice(),/on-device/);
  assert.equal(rec.started,undefined);
  await room.startVoice({allowRemote:true});
  rec.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:' one answer '}}]});
  assert.deepEqual(lines,['one answer']);
  room.stopVoice();
  assert.equal(room.recognition,null);
  delete globalThis.SpeechRecognition;
});

test('transcription upload is 16 kHz mono PCM including signed clipping', async () => {
  const wav=encodeWav([-2,0,2]);
  assert.equal(wav.type,'audio/wav');
  const view=new DataView(await wav.arrayBuffer());
  assert.equal(view.getUint32(24,true),16000);
  assert.equal(view.getUint16(22,true),1);
  assert.equal(view.getUint16(34,true),16);
  assert.equal(view.getUint32(40,true),6);
  assert.equal(view.getInt16(44,true),-32768);
  assert.equal(view.getInt16(48,true),32767);
});
