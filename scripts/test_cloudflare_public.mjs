import {strict as assert} from "node:assert";
import {randomUUID} from "node:crypto";
import {chromium} from "playwright";

const origin = "https://interviewos-ai.hari241454.workers.dev";
const username = "release-" + randomUUID().slice(0, 12);
const password = randomUUID() + randomUUID();
const browser = await chromium.launch({
  executablePath: process.env.UI_BROWSER,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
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
  }
}

