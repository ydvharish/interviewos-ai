import test from 'node:test';
import assert from 'node:assert/strict';
import {PoseMonitor, PhoneMonitor} from '../web/pose.js';
import {phoneVisible} from '../web/vision-runtime.js';
import {InterviewDevices} from '../web/devices.js';

const neutral={yaw:0,pitch:0,roll:0};

test('head-down and side warnings require a sustained direction; roll stays generic',()=>{
  for(const [axis,angle,kind] of [['pitch',35,'head_down'],['pitch',-35,'head_pose'],
    ['yaw',-38,'head_side'],['yaw',38,'head_side'],['roll',30,'head_pose']]){
    const monitor=new PoseMonitor();
    monitor.neutral=neutral;
    const emitted=[];
    for(let t=0;t<6000;t+=125){
      const event=monitor.update(1,{...neutral,[axis]:angle},t);
      if(event)emitted.push(event);
    }
    assert.deepEqual(emitted,[{kind,duration_ms:4000}]);
  }
});

test('phone classification uses only the actual object label and score',()=>{
  const predictions=(name,score)=>({detections:[{categories:[{categoryName:name,score}]}]});
  assert.equal(phoneVisible(predictions('book',0.99)),false);
  assert.equal(phoneVisible(predictions('cell phone',0.44)),false);
  assert.equal(phoneVisible(predictions('cell phone',0.45)),true);
  assert.equal(phoneVisible({detections:[]}),false);
  assert.equal(phoneVisible({pose:{pitch:80}}),false);
});

test('phone gate requires continuous detections, recovers, and ignores unsampled frames',()=>{
  const gate=new PhoneMonitor(),emitted=[];
  for(let t=0;t<=3000;t+=125) {
    const event=gate.update(t%500===0?true:undefined,t);
    if(event)emitted.push(event);
  }
  assert.deepEqual(emitted,[{kind:'phone_detected',duration_ms:2000}]);
  assert.equal(gate.update(false,3200),null);
  assert.equal(gate.update(true,6000),null);
  assert.equal(gate.update(true,11000),null);
});

test('absent face still generates an event while baseline is unavailable, then calibrates on recovery',()=>{
  const observed=[],health=[];
  const devices=new InterviewDevices({onEvent:kind=>observed.push(kind),onHealth:value=>health.push(value)});
  devices.monitoring=true;
  devices.baselineSamples=[];
  devices.lastSampleAt=null;
  for(let t=0;t<=5250;t+=250)devices.observeFrame({count:0,pose:null,phone:false},t);
  assert.deepEqual(observed,['face_absent']);
  assert.equal(devices.monitor.neutral,null);
  for(let t=5500;t<=7000;t+=250)devices.observeFrame({count:1,pose:neutral},t);
  assert.deepEqual(devices.monitor.neutral,neutral);
  assert.equal(health.at(-1).face,'ready');
  devices.observeFrame({count:1,pose:neutral,phoneUnavailable:true},7250);
  assert.equal(devices.monitoringHealth().face,'ready');
  assert.equal(devices.monitoringHealth().phone,'unavailable');
});

test('monitoring auto-starts existing preview once and does not claim model health on load failure',async()=>{
  globalThis.document=new EventTarget();
  globalThis.window=new EventTarget();
  const health=[];
  const devices=new InterviewDevices({onHealth:state=>health.push(state)});
  devices.stream={getTracks:()=>[]};
  devices.setupVision=async()=>{throw Error('model offline')};
  devices.startMonitoring();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(health.map(state=>state.face),['loading','unavailable']);
  devices.dispose();
  assert.equal(devices.monitoringHealth().camera,'off');
});

test('enabling camera after monitoring starts automatically tries initialization and publishes visible failure',async()=>{
  globalThis.window=new EventTarget();
  globalThis.document=new EventTarget();
  const original=Object.getOwnPropertyDescriptor(navigator,'mediaDevices');
  const track=new EventTarget();
  let stopped=false,attempts=0;
  track.stop=()=>{stopped=true};
  const stream={getVideoTracks:()=>[track],getTracks:()=>[track]};
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>stream}});
  const video={play:async()=>{},srcObject:null};
  const messages=[];
  const device=new InterviewDevices({onStatus:text=>messages.push(text)});
  device.setupVision=async()=>{attempts++;throw Error('missing WASM')};
  try{
    device.startMonitoring({strict:true});
    assert.equal(attempts,0);
    assert.equal(await device.startCamera(video),true);
    await Promise.resolve();
    assert.equal(attempts,1);
    assert.equal(video.srcObject,stream);
    assert.equal(device.monitoringHealth().camera,'preview');
    assert.equal(device.monitoringHealth().face,'unavailable');
    assert.equal(device.monitoringHealth().phone,'unavailable');
    assert.match(messages.at(-1),/retry calibration/i);
    device.dispose();
    assert.equal(stopped,true);
    assert.equal(video.srcObject,null);
  }finally{
    if(original)Object.defineProperty(navigator,'mediaDevices',original);
    else delete navigator.mediaDevices;
  }
});
