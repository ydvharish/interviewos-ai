import assert from "node:assert/strict";
import {verifySpokenInterview} from "./verify_spoken_interview.mjs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../web/", import.meta.url));
const inProcess = process.env.UI_IN_PROCESS === "1";
const { chromium } = createRequire(import.meta.url)(
  process.env.UI_PW || "playwright",
);
const prefix = "/interviewos-ai/";
const allowed = new Set([
  "index.html",
  "style.css",
  "app.js",
  "devices.js",
  "handsfree.js",
  "local-speech.js",
  "speech-observer.js",
  "speech-frames.js",
  "offline.js",
  "report.js",
  "resume-local.js",
  "practice-bank.js",
  "languages.js",
  "language-bank.json",
  "pose.js",
  "vision-runtime.js",
  "vision-worker.js",
  "sw.js",
]);
async function fixture(url) {
  const path = new URL(url, "http://localhost").pathname;
  if (!path.startsWith(prefix)) return { status: 404, body: "Unknown path" };
  const name = path.slice(prefix.length) || "index.html";
  if (!allowed.has(name))
    return { status: 404, body: "Not in portfolio assets" };
  let data = await readFile(join(root, name));
  if (name === "index.html" && !inProcess)
    data = Buffer.from(
      data
        .toString()
        .replace(
          "<head>",
          '<head><meta name="interviewos-mode" content="device-only">',
        ),
    );
  return {
    status: 200,
    body: data,
    headers: {
      "content-type": name.endsWith(".js")
        ? "application/javascript"
        : name.endsWith(".json") ? "application/json" : name.endsWith(".css")
          ? "text/css"
          : "text/html",
    },
  };
}
const host = inProcess
  ? null
  : createServer(async (req, res) => {
      try {
        const out = await fixture(req.url);
        res.writeHead(out.status, out.headers);
        res.end(out.body);
      } catch {
        res.writeHead(500);
        res.end();
      }
    });
if (host) await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve));
const url = inProcess
  ? "https://test-pages.github.io" + prefix
  : `http://127.0.0.1:${host.address().port}${prefix}`;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
    ...(process.env.UI_BROWSER
      ? { executablePath: process.env.UI_BROWSER }
      : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 860 },
    serviceWorkers: inProcess ? "block" : "allow",
  });
  const requests = [];
  context.on("request", (r) => requests.push(r.url()));
  if (inProcess)
    await context.route("**/*", async (r) => {
      assert.equal(new URL(r.request().url()).origin, new URL(url).origin);
      await r.fulfill(await fixture(r.request().url()));
    });
  const page = await context.newPage();
  const failures = [];
  page.on("pageerror", (e) => failures.push(e.message));
  page.setDefaultTimeout(9000);
  await page.goto(url);
  await page
    .getByRole("heading", { name: "Practice dashboard", exact: true })
    .waitFor();
  await page.getByText("Device-only demo", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Sign in", exact: true }).count(),
    0,
  );
  assert.equal(
    await page
      .getByRole("link", { name: "Question library", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await page
      .getByRole("link", { name: "Local setup and source" })
      .getAttribute("href"),
    "https://github.com/ydvharish/interviewos-ai/tree/feature/interviewos-ai-platform#readme",
  );
  if (!inProcess) {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const scope = await page.evaluate(
      async () => (await navigator.serviceWorker.ready).scope,
    );
    assert.equal(scope, url);
    await context.setOffline(true);
    await page.reload();
    await page
      .getByRole("heading", { name: "Practice dashboard", exact: true })
      .waitFor();
  }
  await page
    .getByRole("link", { name: /Custom questions.*Bring a question list/ })
    .click();
  await page
    .locator("[name=custom_questions]")
    .fill("How do database transactions work?");
  assert.equal(await page.getByLabel("Language mode").inputValue(),"english");
  assert.equal(await page.getByLabel("Interview language 1",{exact:true}).count(),0);
  await page.locator("[name=max_questions]").fill("1");
  await page.getByRole("button", { name: "Continue to device check" }).click();
  const enable = page.getByRole("button", { name: "Enable camera and microphone" });
  const begin = page.getByRole("button", { name: "Begin interview" });
  assert.equal(await begin.isDisabled(), true);
  await page.evaluate(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async () => {
      navigator.mediaDevices.getUserMedia = original;
      throw new DOMException("Permission denied", "NotAllowedError");
    };
  });
  await enable.click();
  await page.getByText("Permission denied", {exact:true}).first().waitFor();
  assert.equal(await begin.isDisabled(), true);
  await enable.click();
  await begin.click();
  await page.getByLabel("Your answer").waitFor();
  for (const kind of ["audio", "video"]) {
    await page.locator("#preview").evaluate((video, kind) => video.srcObject.getTracks().find(track => track.kind === kind).stop(),kind);
    await page.getByRole("heading",{name:"Camera and microphone required"}).waitFor();
    assert.equal(await page.getByLabel("Your answer").count(),0);
    await enable.click();
    await page.getByRole("button",{name:"Resume interview"}).click();
    await page.getByLabel("Your answer").waitFor();
  }
  await page
    .getByLabel("Your answer")
    .fill("A transaction commits all its writes together.");
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page
    .getByRole("heading", { name: "Interview report", exact: true })
    .waitFor();
  await page.goto(url + "#setup/auto");
  await page.locator("#local-resume-file").setInputFiles({
    name: "engineering-resume.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "Skills: Python, SQL. Built Python services and optimized SQL queries.",
    ),
  });
  await page.getByRole("button", { name: "Extract skills from file" }).click();
  await page.getByText(/Extracted .* skills/).waitFor();
  assert.match(await page.locator("[name=skills]").inputValue(), /Python/i);
  await page.getByText("Paste resume text", { exact: true }).click();
  await page
    .locator("#local-resume-text")
    .fill(
      "Skills: Java and Docker. I build Java applications and package them with Docker.",
    );
  await page.getByRole("button", { name: "Extract skills from text" }).click();
  await page.waitForFunction(() =>
    document.querySelector("[name=skills]").value.includes("Docker"),
  );
  assert.equal(await page.locator("#local-resume-text").inputValue(), "");
  await page.locator("[name=skills]").fill("Docker");
  await page.getByLabel("Language mode").selectOption("multi");
  await page.getByLabel("Interview language 1", {exact:true}).selectOption("hi");
  await page.getByLabel("Interview language 2", {exact:true}).selectOption("en");
  await page.locator("[name=max_questions]").fill("2");
  await page.getByRole("button", { name: "Continue to device check" }).click();
  await enable.click();
  await begin.click();
  await page.getByRole("heading", { name: /Docker.*कैसे/ }).waitFor();
  await page.getByLabel("Dictation language").selectOption("en");
  await page.getByLabel("Your answer").fill("Docker में मैं image build करके tests चलाता हूँ।");
  await page.getByRole("button", {name:"Submit answer"}).click();
  await page.locator('h2.question[lang="en"]').waitFor();
  await page
    .getByLabel("Your answer")
    .fill(
      "I would test the container image and compare outputs with the development environment.",
    );
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page
    .getByRole("heading", { name: "Interview report", exact: true })
    .waitFor();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { name: "Device storage" }).waitFor();
  await verifySpokenInterview(page,url);
  assert(!requests.some((r) => new URL(r).pathname.includes("/api/")));
  assert.deepEqual(failures, []);
  console.log(
    `PASS static portfolio at ${prefix} with device-only practice, report and zero account requests${inProcess ? " (routed synthetic origin)" : " after service-worker offline reload"}`,
  );
} finally {
  await browser?.close();
  if (host) await new Promise((resolve) => host.close(resolve));
}
