# Device-only practice and recovery

Open the application once on localhost or HTTPS while connected. Choose **Device only** and start a practice. The initial page installs a service worker that caches the complete static interview shell, including the question bank. Once installed, you can reopen the same URL offline and complete a text interview. A first-ever visit while disconnected, an insecure HTTP origin, a browser policy that disables site storage or a cleared browser profile can prevent this.

Device-only sessions use your confirmed skills, selected difficulty, interview category and custom question bank. Technical and behavioral banks have finite sizes. If the selected bank cannot supply enough distinct questions, reduce the count or add skills. Hybrid rounds the requested custom share to the nearest whole question and checks the supplied bank before starting. Selected questions and order are saved once. The built-in bank uses English. Custom prompts, answers, transcripts and PDFs support Unicode. Offline feedback is self-review without AI grading.

## What stays on the device

| Item | Storage and lifecycle |
| --- | --- |
| Completed and active local interviews | Stored in IndexedDB by profile, until deleted or browser storage is cleared. Guest practice shares the guest profile on that browser. |
| Answer drafts | Scoped to profile, interview and question. Cleared after acknowledgement, on explicit deletion or after seven days. Expired drafts are removed at startup or read. |
| Unacknowledged server submissions | Kept in a separate owner-scoped IndexedDB queue. Preserve these until synchronization succeeds or the user explicitly exports and clears the data. |
| Application shell | The service worker caches an explicit list of HTML, CSS and JS files. Authenticated API responses, account pages, resume data, audio, camera frames and third-party responses bypass this cache. |

Browser storage is local to one origin and profile. Clearing site data or browser storage eviction can remove it. On shared computers, download the report and transcript and delete practice data when finished. Account profile scoping prevents accidental mixing in the UI. Anyone controlling the profile can inspect its browser storage.

## Timing and warnings

IndexedDB serializes updates across tabs. Stable submission keys deduplicate answer retries. Only the active question accepts new answers. The session checks its deadline on the next read or change. Strict practice accepts at most five warnings and suppresses duplicate tab and fullscreen events within eight seconds. Camera and focus observations remain advisory. The fifth counted event preserves previous answers and closes the session. Device time, storage and signals are controlled by the candidate. Use this workflow for practice.

## Synchronizing a server answer

Before sending an answer, the client queues the payload and its idempotency key under the signed-in account. After a successful acknowledgement it deletes the queued item and its associated draft in one transaction. A connectivity failure, expired authentication or rejected request keeps the original answer. Sign back in to the same account and retry after connectivity returns. If the server has finalized the session, export the queued answer from Settings for your records. Sign-out preserves unacknowledged work. Browser data deletion can remove it.

Reports are assembled from the saved session, including question-level feedback and a separate warning summary. The browser generates multi-page A4 PDFs locally using installed fonts, plus an exportable UTF-8 transcript. Offline practice does not require a PDF service, API credentials or a cloud AI account. Install the separate optional on-device vision assets for camera landmark tracking when serving locally. Full offline reloading of a previously hosted page includes text practice and browser monitoring; vision model downloads and remote speech services are outside its app-shell cache.

## Verification

Run `node --test tests/offline.test.mjs` for the deterministic domain and PDF structure tests. The browser acceptance run requires Node with Playwright and Chromium. Set `BROWSER_PATH` to a system Chromium executable when using one, and optionally `PLAYWRIGHT_MODULE` to a local Playwright installation.

```sh
node scripts/test_offline_browser.mjs
```

The test launches a fresh browser, verifies IndexedDB isolation and synchronization, generates a PDF, installs the service worker, enables browser offline mode and reloads the application. It then restores an answer, completes another interview offline and tests deletion. On sandboxed hosts where Chromium cannot visit the loopback server, set `OFFLINE_FIXTURE=1`. This supplies the static shell through local Playwright responses during bootstrap, removes the fixture and then performs the same offline reload. The fixture bypasses live HTTP transport during initial seeding.

For a new release, update `RELEASE` in `web/sw.js` whenever the shell changes. The installer caches all assets before activating the new version.
