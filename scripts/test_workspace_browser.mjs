import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.UI_PW || "playwright");
const root = fileURLToPath(new URL("../", import.meta.url));
const tmp = await mkdtemp(join(tmpdir(), "interviewos-ui-"));
const inProcess = process.env.UI_IN_PROCESS === "1";
const usernameHost = inProcess && process.env.UI_USERNAME === "1";
const child = spawn(
  process.env.PYTHON || "python",
  inProcess
    ? ["-u", "-m", "scripts.browser_test_transport"]
    : [
        "-u",
        "-c",
        `from backend.app import create_server\ns=create_server(port=0)\nprint(s.server_port,flush=True)\ns.serve_forever()`,
      ],
  {
    cwd: root,
    env: {
      ...process.env,
      APP_ORIGIN: usernameHost ? "https://workspace.example.test" : "",
      INTERVIEWOS_PUBLIC_USERNAMES: usernameHost ? "1" : "0",
      COOKIE_SECURE: "0",
      AI_CLOUD_ENABLED: "0",
      INTERVIEWOS_DB: join(tmp, "test.sqlite3"),
    },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  },
);
let browser;
let page;
try {
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Test server did not start")),
      15000,
    );
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      if (out.includes("\n")) {
        clearTimeout(timer);
        resolve(Number(out.trim().split("\n")[0]));
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Server stopped (${code})`));
    });
    child.stderr.on("data", (chunk) => {
      if (process.env.UI_DEBUG) process.stderr.write(chunk);
    });
  });
  const base = usernameHost ? "https://workspace.example.test/" : `http://127.0.0.1:${port}/`;
  browser = await chromium.launch({
    headless: true,
    args: ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'],
    ...(process.env.UI_BROWSER
      ? { executablePath: process.env.UI_BROWSER }
      : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1366, height: 860 },
    acceptDownloads: true,
    ...(inProcess ? { serviceWorkers: "block" } : {}),
  });
  if (inProcess) {
    const pending = new Map();
    let requestId = 0;
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      const r = JSON.parse(line);
      pending.get(r.id)?.(r);
      pending.delete(r.id);
    });
    await context.route(base + "**", async (route) => {
      const req = route.request(),
        id = ++requestId,
        done = new Promise((resolve) => pending.set(id, resolve));
      const headers = await req.allHeaders();
      headers.host = new URL(base).host;
      child.stdin.write(
        JSON.stringify({
          id,
          url: req.url(),
          headers,
          method: req.method(),
          body: req.postDataBuffer()?.toString("base64") || "",
        }) + "\n",
      );
      const result = await done;
      await route.fulfill({
        status: result.status,
        headers: result.headers,
        body: Buffer.from(result.body, "base64"),
      });
    });
  }
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(base);
  const heading = (name) => page.getByRole("heading", { name, exact: true });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const path = async (hash) => {
    await page.goto(base + "#" + hash);
  };
  await heading("Practice dashboard").waitFor();
  if (process.env.UI_SCREENSHOT)
    await page.screenshot({ path: process.env.UI_SCREENSHOT, fullPage: true });
  await page
    .getByRole("link", { name: /Custom questions.*Bring a question list/ })
    .click();
  await page
    .locator('[name="custom_questions"]')
    .fill("Explain a transaction boundary.\nHow would you validate an index?");
  await page.locator("[name=max_questions]").fill("2");
  await click("Continue to device check");
  await heading("Device check").waitFor();
  await click("Enable camera and microphone");
  await click("Begin interview");
  await heading("Explain a transaction boundary.").waitFor();
  await page
    .getByLabel("Your answer")
    .fill("A transaction commits its changes together.");
  await page.getByText("Draft saved on this device", { exact: true }).waitFor();
  const reconnect = async () => { await click("Enable camera and microphone"); await click("Resume interview"); };
  await page.reload();
  await reconnect();
  assert.equal(
    await page.getByLabel("Your answer").inputValue(),
    "A transaction commits its changes together.",
  );
  // Reload in the very same browser task as input, before a debounced write can run.
  const revised =
    "All writes commit atomically.\nFor example, both sides of a transfer commit together.";
  for (const content of ["", revised]) {
    await Promise.all([
      page.waitForEvent("domcontentloaded"),
      page.getByLabel("Your answer").evaluate((textarea, value) => {
        textarea.value = value;
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
        location.reload();
      }, content),
    ]);
    await reconnect();
    assert.equal(await page.getByLabel("Your answer").inputValue(), content);
  }
  await click("Submit answer");
  await heading("How would you validate an index?").waitFor();
  await click("Skip question");
  await heading("Interview report").waitFor();
  const downloadP = page.waitForEvent("download");
  await click("Download PDF");
  const pdf = await downloadP;
  assert.match(pdf.suggestedFilename(), /\.pdf$/i);
  assert.equal(
    (await readFile(await pdf.path())).subarray(0, 5).toString(),
    "%PDF-",
  );
  console.log(
    "PASS guest strict questions, committed draft and immediate-reload edits/deletion, submit, skip, PDF report",
  );
  await path("register");
  await page.getByLabel("Your name").fill("Practice Tester");
  const account = usernameHost ? "practice-tester" : "practice@example.test";
  if (usernameHost) {
    assert.equal(await page.locator("input[type=email]").count(), 0);
    await page.locator("[name=username]").fill(account);
  } else await page.getByLabel("Email", { exact: true }).fill(account);
  await page.getByLabel(/^Password/).fill("test-only-password-427");
  await click("Create account");
  await heading("Welcome back, Practice.").waitFor();
  await path("settings");
  await click("Sign out");
  await heading("Practice dashboard").waitFor();
  await path("login");
  await page.getByLabel("Username or email").fill(account);
  await page.getByLabel("Password", {exact:true}).fill("test-only-password-427");
  await click("Sign in");
  await heading("Welcome back, Practice.").waitFor();
  await path("resumes");
  await page.locator("input[type=file]").setInputFiles({
    name: "synthetic.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "Software Engineer\nSkills: Python, SQL, Docker. Built a data pipeline in Python and tested SQL queries.",
    ),
  });
  await click("Upload and extract");
  await page.getByText("synthetic.txt", { exact: true }).waitFor();
  for (const mode of ["auto", "hybrid"]) {
    await path("setup/" + mode);
    await page
      .locator('[name="max_questions"]')
      .fill(mode === "auto" ? "1" : "2");
    await page
      .locator('[name="resume_id"]')
      .selectOption({ label: "synthetic.txt" });
    if (mode === "hybrid")
      await page
        .locator('[name="custom_questions"]')
        .fill("Describe one database constraint.");
    await click("Continue to device check");
    await click("Enable camera and microphone");
    await click("Begin interview");
    await page.getByLabel("Your answer").waitFor();
    await page
      .getByLabel("Your answer")
      .fill(
        "For example, I would test a realistic dataset and compare observed outputs to the expected values.",
      );
    if (mode === "auto") {
      const endpoint = "**/api/sessions/*/answers";
      await page.route(endpoint, (route) => route.abort("connectionfailed"), {
        times: 1,
      });
      await click("Submit answer");
      await page.getByRole("button", { name: "Retry sync" }).waitFor();
      assert.equal(
        await page.getByLabel("Your answer").getAttribute("readonly"),
        "",
      );
      await click("Retry sync");
    } else await click("Submit answer");
    if (mode === "hybrid") {
      await page.getByText("Question 2 of 2", { exact: true }).waitFor();
      await click("Skip question");
    }
    await heading("Interview report").waitFor();
    console.log(
      "PASS authenticated " +
        mode +
        " interview with uploaded resume and persisted report",
    );
  }
  await path("history");
  await heading("Interview history").waitFor();
  assert.equal(
    await page.getByRole("link", { name: "View report" }).count(),
    2,
  );
  await path("settings");
  await click("Sign out");
  await heading("Practice dashboard").waitFor();
  await path("history");
  await heading("Interview history").waitFor();
  assert.equal(
    await page.getByRole("link", { name: "View report" }).count(),
    1,
  );
  if (!inProcess) {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
  }
  await page.reload();
  await heading("Interview history").waitFor();
  await page.getByRole("link", { name: "View report" }).click();
  await heading("Interview report").waitFor();
  console.log(
    inProcess
      ? "PASS separate guest/account history and device report via in-process test transport"
      : "PASS separate guest/account history, service worker offline reload and local report",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await heading("Practice dashboard").waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS responsive navigation, no horizontal overflow or uncaught page errors",
  );
} catch (error) {
  if (page) {
    console.error("URL", page.url());
    console.error(
      (
        await page
          .locator("main")
          .innerText()
          .catch(() => "")
      ).slice(-1800),
    );
  }
  throw error;
} finally {
  if (browser) await browser.close();
  const done =
    child.exitCode === null
      ? new Promise((resolve) => child.once("exit", resolve))
      : Promise.resolve();
  child.kill();
  await done;
  await rm(tmp, { recursive: true, force: true, maxRetries: 3 });
}
