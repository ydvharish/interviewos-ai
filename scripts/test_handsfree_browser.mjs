// An oscillator replaces the physical microphone. Sampling, RMS, suppression
// and resource teardown run against the real Chromium Web Audio implementation.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || process.env.UI_PW || "playwright");
const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_PATH || process.env.UI_BROWSER || undefined,
  args:["--autoplay-policy=no-user-gesture-required"]});
try {
  const context=await browser.newContext({serviceWorkers:"block"});
  const js=await readFile(new URL("../web/handsfree.js",import.meta.url));
  await context.route("https://handsfree.test/**",route=>route.request().url().endsWith("/handsfree.js")
    ? route.fulfill({contentType:"text/javascript",body:js})
    : route.fulfill({contentType:"text/html",body:"<!doctype html><button>Test audio</button>"}));
  const page=await context.newPage();
  await page.goto("https://handsfree.test/");
  await page.getByRole("button").click();
  const observed=await page.evaluate(async()=>{
    const {BackgroundAudioMonitor}=await import("./handsfree.js");
    const source=new AudioContext();
    await source.resume();
    const tone=source.createOscillator(), gain=source.createGain(), dest=source.createMediaStreamDestination();
    tone.frequency.value=440;gain.gain.value=0.25;
    tone.connect(gain).connect(dest);tone.start();
    let calls=0,blocked=true;
    Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:async()=>{calls++;return dest.stream;}});
    const events=[];
    const room=new BackgroundAudioMonitor({isSuppressed:()=>blocked,onWarning:(id,meta)=>events.push({id,...meta})});
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    try {
      await room.start();
      await wait(3050);
      const whileAnswering=events.length;
      blocked=false;
      const deadline=performance.now()+6500;
      while(!events.length && performance.now()<deadline)await wait(150);
      await wait(1000);
      room.stop();
      return {whileAnswering,events,calls,track:dest.stream.getAudioTracks()[0].readyState};
    }finally{
      room.stop();tone.stop();await source.close();
    }
  });
  assert.equal(observed.calls,1);assert.equal(observed.whileAnswering,0);
  assert.equal(observed.events.length,1);
  assert.equal(observed.events[0].kind,"background_audio");
  assert.equal(observed.events[0].advisory,true);
  assert.ok(observed.events[0].duration_ms>=2000);
  assert.equal(observed.track,"ended");
  console.log("PASS Chromium Web Audio: synthetic tone suppressed while answering, one sustained quiet-period advisory, microphone track released.");
}finally{await browser.close();}
