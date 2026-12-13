import assert from "node:assert/strict";
import test from "node:test";
import {SpeechFrameSampler} from "../web/speech-frames.js";
import {SustainedSpeechGate} from "../web/speech-observer.js";

test("render blocks become contiguous 30 ms mono PCM frames at 16 kHz", () => {
  for (const inputRate of [16000,44100,48000]) {
    const sampler = new SpeechFrameSampler(inputRate);
    const waveform = new Float32Array(inputRate * 3 / 10).fill(-0.5);
    const frames = [];
    for (let i=0; i<waveform.length; i+=128) sampler.consume(waveform.subarray(i,i+128), frame=>frames.push(frame));
    assert.equal(frames.length, 10);
    assert.ok(frames.every(f=>f.length===480 && f.every(x=>x===-16384)));
  }
});
test("isolated voice labels and short noise bursts do not trigger sustained speech", () => {
  const gate = new SustainedSpeechGate();
  for (let i=0; i<160; i++) assert.equal(gate.sample(i%3===0), null);
});
test("sustained speech is advisory, bounded, and rearmed after recovery", () => {
  const gate = new SustainedSpeechGate();
  const sample = (n,voice) => Array.from({length:n},()=>gate.sample(voice)).filter(Boolean);
  assert.deepEqual(sample(130,true), [{kind:"speech_during_quiet_interval",duration_ms:900,advisory:true}]);
  assert.equal(sample(10,false).length, 0);
  assert.equal(sample(50,true).length, 0);
  assert.equal(sample(30,false).length, 0);
  assert.equal(sample(30,true).length, 1);
  gate.reset();
  assert.equal(sample(10,true).length, 0);
});
