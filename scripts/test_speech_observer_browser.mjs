// Local-only Chromium integration test. PCM is supplied by the synthetic fixture, never a microphone.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";

export async function runSpeechBrowserSmoke(pcm, rate) {
  const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
  const web = new URL("../web/", import.meta.url);
  const allowed = /^\/(?:speech-(?:observer|frames)\.js|assets\/vad\/lib\/[A-Za-z0-9.-]+\.js)$/;
  const server = createServer(async (req,res)=>{
    if (req.method!=="GET") return res.writeHead(405).end();
    if (req.url==="/") return res.writeHead(200,{"Content-Type":"text/html"}).end("<!doctype html><button>Start</button>");
    if (!allowed.test(req.url)) return res.writeHead(404).end();
    try {
      res.writeHead(200,{"Content-Type":"text/javascript"}).end(await readFile(fileURLToPath(new URL(req.url.slice(1), web))));
    } catch { res.end(); }
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  let browser;
  try {
    browser = await chromium.launch({headless:true,executablePath:process.env.BROWSER_PATH || undefined,
                                    args:["--autoplay-policy=no-user-gesture-required"]});
    const page=await browser.newPage();
    const origin="http://127.0.0.1:"+server.address().port;
    const seen=[];
    page.on("request",req=>seen.push([req.method(),new URL(req.url()).origin]));
    await page.goto(origin);
    const result=await page.evaluate(async ({data,rate})=>{
      const {startSpeechObserver}=await import("./speech-observer.js");
      const ctx=new AudioContext(), dest=ctx.createMediaStreamDestination(), source=ctx.createBufferSource();
      const buffer=ctx.createBuffer(1,data.length,rate);
      buffer.copyToChannel(Float32Array.from(data,v=>v/32768),0);
      source.buffer=buffer; source.loop=true;
      const gain=ctx.createGain();
      gain.gain.value=0;
      source.connect(gain).connect(dest);
      source.start();
      const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      let quiet=true;
      const events=[];
      const observer=await startSpeechObserver(dest.stream,{context:ctx,isQuietInterval:()=>quiet,onAdvisory:e=>events.push(e)});
      try {
        await sleep(1350);
        const afterSilence=events.length;
        quiet=false; gain.gain.value=1;
        await sleep(1500);
        const afterSuppressed=events.length;
        quiet=true;
        const start=performance.now();
        while (!events.length && performance.now()-start<6500) await sleep(150);
        return {afterSilence,afterSuppressed,events,track:dest.stream.getAudioTracks()[0].readyState};
      } finally {
        observer.stop();
        if(ctx.state!=="running" || dest.stream.getAudioTracks()[0].readyState!=="live") throw Error("Observer closed borrowed audio resources");
        source.stop(); dest.stream.getTracks().forEach(track=>track.stop()); await ctx.close();
      }
    },{data:Array.from(pcm),rate});
    assert.equal(result.afterSilence,0);
    assert.equal(result.afterSuppressed,0);
    assert.deepEqual(result.events,[{kind:"speech_during_quiet_interval",duration_ms:900,advisory:true}]);
    assert.equal(result.track,"live");
    assert.ok(seen.every(([method,host])=>method==="GET" && host===origin));
    console.log("PASS browser acoustic classifier: silence, suppressed audio, sustained synthetic voice, local requests and borrowed stream cleanup.");
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
