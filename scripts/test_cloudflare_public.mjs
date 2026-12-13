import {strict as assert} from "node:assert";
import {randomUUID} from "node:crypto";
import {chromium} from "playwright";
import {mkdtemp, writeFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const origin = "https://interviewos-ai.hari241454.workers.dev";
const username = "release-" + randomUUID().slice(0, 12);
const password = randomUUID() + randomUUID();
const fixture = await fetch("https://raw.githubusercontent.com/alphacep/vosk-api/v0.3.45/python/example/test.wav");
assert.ok(fixture.ok);
const wav = Buffer.from(await fixture.arrayBuffer());
assert.equal(wav.toString("ascii",0,4),"RIFF");
assert.ok(wav.length < 500000);
const temp = await mkdtemp(join(tmpdir(),"interviewos-speech-"));
const audioFile = join(temp,"sample.wav");
await writeFile(audioFile,wav);
const browser = await chromium.launch({
  executablePath: process.env.UI_BROWSER,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required","--use-file-for-fake-audio-capture="+audioFile],
});
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(20000);
const button = name => page.getByRole("button", {name, exact:true});
const heading = name => page.getByRole("heading", {name, exact:true});
const go = hash => page.goto(origin + "/#" + hash);
let accountCreated = false;
page.on("response", res => {
  if (res.url().startsWith(origin + "/api/") && res.status() >= 400)
    console.error(res.status(), new URL(res.url()).pathname);
});
try {
  const health = await context.request.get(origin+"/api/health");
  assert.equal((await health.json()).storage, "d1");
  const manifest = await (await context.request.get(origin+"/assets/speech/manifest.json")).json();
  assert.equal(manifest.model,"vosk-model-small-en-us-0.15");
  for (const asset of ["speech/english-0.15.tar.gz","vision/face_landmarker.task","vision/efficientdet_lite0_int8.tflite","vad/lib/embedded.js"]) {
    const res = await context.request.head(origin+"/assets/"+asset);
    assert.equal(res.status(),200,asset);
    assert.doesNotMatch(res.headers()["content-type"] || "", /text\/html/i,asset);
  }
  await go("dashboard");
  await heading("Practice dashboard").waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.reload();
  await heading("Practice dashboard").waitFor();
  await page.evaluate(async () => {
    const {createCameraTracker} = await import("/vision-runtime.js");
    const detector = await createCameraTracker(true);
    try {
      if (!detector.phoneReady) throw Error("Public phone model did not load.");
    } finally { detector.close(); }
  });
  console.log("Public face and phone models initialized.");
  await page.evaluate(async () => {
    const {startEnglishSpeech} = await import("/local-speech.js");
    let resolvePhrase,rejectPhrase;
    const words=[];
    const phrase=new Promise((resolve,reject)=>{resolvePhrase=resolve;rejectPhrase=reject;});
    const handle=await startEnglishSpeech({onError:rejectPhrase,onText:(text,final)=>{
      if(final) words.push(text);
      if(words.join(" ").includes("one zero zero zero one")) resolvePhrase();
    }});
    const timeout=setTimeout(()=>rejectPhrase(Error("English spoken fixture timed out.")),35000);
    try {await phrase;await handle.finish();} finally {clearTimeout(timeout);handle.stop();}
  });
  console.log("Public English recognizer transcribed the Vosk spoken-number fixture.");
  await go("register");
  await page.getByLabel("Your name").fill("Release Check");
  await page.locator("[name=username]").fill(username);
  await page.getByLabel(/^Password/).fill(password);
  const registered = page.waitForResponse(r => r.url() === origin+"/api/auth/register");
  await button("Create account").click();
  assert.equal((await registered).status(),201);
  accountCreated = true;
  await heading("Welcome back, Release.").waitFor();
  await go("setup/custom");
  await page.locator("[name=custom_questions]").fill("What is a database transaction?");
  await page.locator("[name=max_questions]").fill("1");
  await page.locator("[name=provider_mode]").selectOption("offline");
  await button("Continue to device check").click();
  await heading("Device check").waitFor();
  assert.equal(await button("Begin interview").isDisabled(),true);
  await button("Enable camera and microphone").click();
  await button("Begin interview").click();
  await heading("What is a database transaction?").waitFor();
  await page.locator("#monitor-health").filter({hasText:/Phone: ready/i}).waitFor();
  const photo = await context.request.get("https://s3.amazonaws.com/images.cocodataset.org/val2017/000000168974.jpg");
  assert.equal(photo.status(),200);
  const elapsed = await page.locator("#preview").evaluate(async (video,data) => {
    const image = new Image();
    image.src = "data:image/jpeg;base64,"+data;
    await image.decode();
    const original = video.srcObject;
    const canvas = document.createElement("canvas");
    canvas.width=640; canvas.height=480;
    const paint=canvas.getContext("2d");
    const scale=Math.min(canvas.width/image.width,canvas.height/image.height);
    const w=image.width*scale,h=image.height*scale;
    let visible=false;
    const draw=()=>{
      paint.fillStyle="#808080"; paint.fillRect(0,0,640,480);
      if(visible) paint.drawImage(image,(640-w)/2,(480-h)/2,w,h);
    };
    draw();
    const stream=canvas.captureStream(15);
    const timer=setInterval(draw,65);
    try {
      video.srcObject=stream;
      await video.play();
      return await new Promise((resolve,reject)=>{
        const notice=document.querySelector("#notice");
        const start=performance.now();
        const observer=new MutationObserver(()=>{
          if(!notice.textContent.includes("Possible phone detected")) return;
          observer.disconnect(); clearTimeout(timeout); resolve(Math.round(performance.now()-start));
        });
        const timeout=setTimeout(()=>{observer.disconnect();reject(Error("No phone prompt appeared for the labeled camera frame."));},8000);
        observer.observe(notice,{childList:true,characterData:true,subtree:true});
        visible=true; draw();
      });
    } finally {
      clearInterval(timer);
      stream.getTracks().forEach(track=>track.stop());
      video.srcObject=original;
      await video.play();
    }
  },(await photo.body()).toString("base64"));
  console.log("Live phone prompt after "+elapsed+" ms.");
  assert.ok(elapsed<=2000,"Phone prompt exceeded two seconds on the test camera.");
  const answer = "A transaction commits a group of operations together.";
  await page.getByLabel("Your answer").fill(answer);
  await page.getByText("Draft saved on this device", {exact:true}).waitFor();
  for (const kind of ["audio","video"]) {
    await page.locator("#preview").evaluate((preview,kind) => preview.srcObject.getTracks().find(t=>t.kind===kind).stop(),kind);
    await heading("Camera and microphone required").waitFor();
    assert.equal(await page.getByLabel("Your answer").count(),0);
    await button("Enable camera and microphone").click();
    await button("Resume interview").click();
    assert.equal(await page.getByLabel("Your answer").inputValue(),answer);
  }
  await button("Submit answer").click();
  await heading("Interview report").waitFor();
  const savedUrl = page.url();
  assert.ok(savedUrl.startsWith(origin + "/#report/account/"));
  await go("settings");
  await button("Sign out").click();
  await heading("Practice dashboard").waitFor();
  await go("login");
  await page.getByLabel("Username or email").fill(username);
  await page.getByLabel(/^Password/).fill(password);
  await button("Sign in").click();
  await heading("Welcome back, Release.").waitFor();
  await go("history");
  await page.getByRole("link",{name:"View report"}).click();
  await heading("Interview report").waitFor();
  assert.equal(page.url(),savedUrl);
  console.log("Live D1 signup, login, device interruption and recovery, and saved report passed.");
} finally {
  try {
    if(accountCreated) {
      const headers = {Origin:origin};
      let me = (await (await context.request.get(origin+"/api/auth/me")).json()).user;
      if (!me) {
        await context.request.post(origin+"/api/auth/login",{headers,data:{login:username,password}});
        me = (await (await context.request.get(origin+"/api/auth/me")).json()).user;
      }
      assert.equal(me?.login,username);
      assert.equal((await context.request.delete(origin+"/api/account",{headers})).status(),200);
    }
  } finally {
    await browser.close();
    await rm(temp,{recursive:true,force:true});
  }
}

