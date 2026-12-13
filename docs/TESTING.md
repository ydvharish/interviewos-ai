# Browser acceptance tests

The browser suites use Playwright, an isolated Chromium profile and synthetic data. They do not sign into GitHub, use personal browser data, contact an AI provider or require an API key. The workspace suite starts a production app instance with a temporary SQLite database. Closing the suite discards the database and browser profile.

## Run locally or in CI

From the repository root, with Python 3.13 or 3.14 and Node.js 22 installed:

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/test_workspace_browser.mjs
python scripts/install_resume_assets.py
node scripts/test_pages_browser.mjs
node scripts/test_offline_browser.mjs
node scripts/test_resume_browser.mjs
```

Set `UI_BROWSER` to a Chrome executable to use an existing installation. Set `UI_PW` to an existing Playwright installation when it is installed outside the project. Set `PYTHON` to choose a Python executable. The optional `UI_SCREENSHOT` variable gives an output path for the initial guest dashboard. The README screenshot was captured from the app with an empty synthetic profile.

## What the workspace suite exercises

- Guest custom interview with two exact questions, draft recovery after a full page reload, submission, skipping and an actual PDF download with a valid PDF header.
- Registration, login session persistence, plain-text resume upload and skill extraction through the browser.
- Role-based account practice, an interrupted answer submission, a read-only queued answer, successful idempotent retry and a persisted report.
- Hybrid practice using the uploaded resume and one supplied question.
- Guest and account history isolation after logout.
- The service worker caches the application shell, then the browser reloads offline and opens a previously saved guest report.
- Mobile navigation at 390 pixels, horizontal overflow detection and uncaught browser errors.

## Static portfolio coverage

The Pages suite serves the assets under `/interviewos-ai/`, checks the device-only label and source link, and asserts that no account API requests were made during completed custom and resume-based sessions. It imports a synthetic TXT resume, parses pasted text and replaces the extracted list with one confirmed skill. The test checks that this skill appears in the next interview question. On loopback transport it also checks the exact service-worker scope, disables the browser network and exercises the session after a full offline reload. The public build automatically uses device-only mode on GitHub Pages. Other static hosts can set `<meta name="interviewos-mode" content="device-only">` in their deployed copy of `index.html`.

## Restricted test hosts

When connections to loopback sockets are unavailable, set `UI_IN_PROCESS=1` for both suites. Chromium still runs the actual page JavaScript, IndexedDB, DOM forms and download flows. Workspace HTTP requests use a test-only in-process WSGI transport over standard input/output, with the production handlers and a disposable SQLite database. The Pages suite fulfills requests from the project directory at a synthetic GitHub Pages origin. These modes block service workers. They cannot verify actual network transport, offline navigation caching or a public deployment.

The two restricted-host suites passed during development. Real account credentials, physical camera behavior, speech-recognition quality, head-pose accuracy, cloud quotas and upstream model responses require separate verification. For synthetic-device and lower-level coverage, see the test modules under `tests/` and the device and provider documentation.

