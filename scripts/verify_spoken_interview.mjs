import assert from "node:assert/strict";
export const verifySpokenInterview = async (page, url) => {
  await page.goto(url + "#setup/custom");
  const monitor = page.locator('[name="proctoring"]'),
    strict = page.locator('[name="strict"]');
  assert.equal(await monitor.isChecked(), true);
  assert.equal(await strict.isChecked(), true);
  await page
    .locator('[name="custom_questions"]')
    .fill("Explain atomicity.\nDescribe durability.");
  await page.locator('[name="max_questions"]').fill("2");
  await page.getByLabel("Hands-free pause before submit").selectOption("1500");
  await page.getByRole("button", { name: "Continue to device check" }).click();
  await page.getByRole("button", { name: "Enable camera and microphone" }).click();
  await page.getByRole("button", { name: "Begin interview" }).click();
  await page.getByRole("heading", { name: "Explain atomicity." }).waitFor();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page
    .locator("#warning-banner")
    .filter({ hasText: /Interview tab hidden/ })
    .waitFor();
  assert.match(await page.locator("#warning-banner").innerText(), /1 \/ 5/);
  // Deterministic browser audio events exercise real application state and storage.
  // This fixture does not measure speech accuracy or play actual sound.
  await page.evaluate(() => {
    const state = (globalThis.testVoice = { reads: [], starts: 0 });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        getVoices: () => [{ localService: true, lang: "en-US" }],
        speak(u) {
          state.reads.push(u.text);
          setTimeout(() => u.onend?.(), 10);
        },
        cancel() {},
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class {
        constructor(text) {
          this.text = text;
        }
      },
    });
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: class {
        constructor() {
          this.processLocally = false;
        }
        static async available() {
          return "available";
        }
        start() {
          state.current = this;
          state.starts++;
          queueMicrotask(() => this.onstart?.());
        }
        stop() {
          queueMicrotask(() => this.onend?.());
        }
        abort() {}
      },
    });
    state.say = (text) =>
      state.current.onresult({
        results: [{ isFinal: true, 0: { transcript: text } }],
      });
  });
  assert.equal(await page.evaluate(() => window.testVoice.starts), 0);
  await page.getByRole("button", { name: "Start hands-free" }).click();
  await page.waitForFunction(() => window.testVoice.starts === 1);
  await page.evaluate(() => {
    window.testVoice.say("The changes are committed together.");
    window.testVoice.current.onerror({ error: "audio-capture" });
  });
  await page.getByRole("button", { name: "Start hands-free" }).waitFor();
  assert.equal(
    await page.getByLabel("Your answer").inputValue(),
    "The changes are committed together.",
  );
  assert.equal(
    await page.getByRole("heading", { name: "Explain atomicity." }).count(),
    1,
  );
  await page.getByLabel("Your answer").fill("");
  await page.getByRole("button", { name: "Start hands-free" }).click();
  await page.waitForFunction(() => window.testVoice.starts === 2);
  await page.evaluate(() =>
    window.testVoice.say("Atomic means all changes are committed together."),
  );
  await page.getByRole("heading", { name: "Describe durability." }).waitFor();
  await page.waitForFunction(() => window.testVoice.starts === 3);
  assert.deepEqual(await page.evaluate(() => window.testVoice.reads), [
    "Explain atomicity.",
    "Explain atomicity.",
    "Describe durability.",
  ]);
  await page.evaluate(() =>
    window.testVoice.say("A committed transaction survives a restart."),
  );
  await page
    .getByRole("heading", { name: "Interview report", exact: true })
    .waitFor();
  assert.equal(await page.getByText("2/2", { exact: true }).count(), 1);
  console.log(
    "PASS hands-free synthetic voice: explicit activation, local TTS sequencing, interrupted mic retained draft, silence submit, automatic next question and report",
  );
};
