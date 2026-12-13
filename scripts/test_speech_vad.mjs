// Exercise the real installed WebRTC VAD binary with known silence and synthetic syllables.
import assert from "node:assert/strict";
import {loadSpeechModel, SustainedSpeechGate} from "../web/speech-observer.js";

const {Detector, mode, voice} = await loadSpeechModel();
const rate = 16000;
function run(wave) {
  const classifier = new Detector(mode,rate);
  const gate = new SustainedSpeechGate();
  let voiced = 0, advisories = 0;
  try {
    for (let i=0; i+480<=wave.length; i+=480) {
      const decision = classifier.processFrame(wave.slice(i,i+480));
      assert.ok(decision>=0,"VAD rejected a valid 30 ms frame");
      if (decision === voice) voiced++;
      if (gate.sample(decision===voice)) advisories++;
    }
  } finally { classifier.destroy(); }
  return {voiced, advisories};
}
// Vary harmonics, pitch, amplitude and vowel resonance to create a reproducible voiced signal.
// This fixture exercises acoustic inference. It is not a labeled recording of ambient speech.
function voicedFixture() {
  const pcm = new Int16Array(rate*3);
  const vowels = [[730,1090,2440],[530,1840,2480],[300,2300,3000],[490,1350,1690]];
  let phase = 0;
  for (let i=0; i<pcm.length; i++) {
    const t = i/rate, syllable = Math.floor(t*4), pos = (t*4)%1;
    const f0 = 120+20*Math.sin(2*Math.PI*1.1*t);
    const formants = vowels[syllable % vowels.length];
    phase += 2*Math.PI*f0/rate;
    let value=0;
    for (let h=1; h<=30; h++) {
      const resonance = formants.reduce((sum,f)=>sum+Math.exp(-0.5*((h*f0-f)/120)**2),0);
      value += (0.08+resonance)*Math.sin(h*phase)/Math.sqrt(h);
    }
    const amplitude = 0.35+0.65*Math.sin(Math.PI*pos);
    pcm[i] = Math.round(19000*Math.tanh(value*amplitude));
  }
  return pcm;
}
const silent = run(new Int16Array(rate*3)), syllables = run(voicedFixture());
assert.deepEqual(silent,{voiced:0,advisories:0});
assert.ok(syllables.voiced>=23 && syllables.advisories>=1,"Synthetic voiced syllables should produce sustained activity.");
console.log(JSON.stringify({engine:"WebRTC VAD",rate,frame_ms:30,frames_per_fixture:100,silent,syllables},null,2));

if (process.argv.includes("--browser")) {
  const {runSpeechBrowserSmoke} = await import("./test_speech_observer_browser.mjs");
  await runSpeechBrowserSmoke(voicedFixture(), rate);
}
