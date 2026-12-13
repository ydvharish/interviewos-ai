# InterviewOS AI delivery report

[Open the public demo](https://ydvharish.github.io/interviewos-ai/) · [Public repository](https://github.com/ydvharish/interviewos-ai) · [Implementation branch](https://github.com/ydvharish/interviewos-ai/tree/feature/interviewos-ai-platform) · [Pull request #1](https://github.com/ydvharish/interviewos-ai/pull/1)

Open the demo and choose **Role and skills**, **Custom questions** or **Hybrid interview**. Practice in the public demo runs inside the browser. The feature branch contains the full Python and SQLite application with account history, reusable banks and optional model services. The pull request is open for review.

## What was measured

| Check | Observed result |
| --- | --- |
| Public demo | The deployed setup form read pasted synthetic résumé text and populated its editable skill field with Python, SQL and Docker. PDF, DOCX and TXT parsing also have a browser acceptance suite. [Reader and limits](LOCAL_RESUME.md) |
| Complete local AI interview | On a Linux CPU runner, Qwen2.5 0.5B via Ollama planned three questions and evaluated three persisted answers through the running application. Both responses passed schema validation. The model reported 624 input and 495 output tokens across two calls, totalling 1,119 tokens. Elapsed time was 11.295 seconds for the synthetic flow. This timing excludes reading, thinking and typing. [Model run](https://github.com/ydvharish/interviewos-ai/actions/runs/49078799530) |
| Speech | Faster-Whisper tiny.en transcribed a 3.652-second synthetic English clip (116,930 WAV bytes) in 0.824 seconds including model initialization. Four word edits in nine reference words give 44.4% word error rate on that clip. Human, Hindi and noisy-room accuracy need separate recordings. [Recorded run](https://github.com/ydvharish/interviewos-ai/actions/runs/49077282990) · [Procedure](LOCAL_SPEECH_BENCHMARK.md) |
| Credential-free practice | Five successive ten-question interviews finished on one local account and retained all 50 answers. The built-in question and feedback path used zero external model tokens and uploaded zero audio bytes. [Load and concurrency](LOAD_TEST_RESULTS.md) |
| Feedback quality | On 30 synthetic profiles and 90 reference questions, the local rubric ranked a reference answer above a deliberately mistaken answer in 87 of 90 comparisons. It ranked reference answers above partial responses in all 90. The tiny model's successful structured response verifies integration. Its grading accuracy still needs independent human labels. [Corpus and results](PRACTICE_BENCHMARK.md) |
| Integration checks | CI exercises Python and JavaScript tests, Chromium on desktop and mobile viewports, all three interview modes, offline recovery, PDF export, résumé import, synthetic camera/audio and a Docker health check. A separate step loads the actual pinned MediaPipe model. [Workflows and results](https://github.com/ydvharish/interviewos-ai/actions) · [Browser procedures](TESTING.md) |
| Security checks | The PR scans the four pinned default Python runtime packages with pip-audit. It identified advisories that prompted upgrades to pypdf 6.21.4 and Pillow 13.0.0. The updated scan passed. Host security, optional model dependencies and an independent assessment have a different scope. [Passing check](https://github.com/ydvharish/interviewos-ai/actions/runs/49078124897) · [Threat model](THREAT_MODEL.md) |

## Implementation and operation

| Area | Delivered behavior and documentation |
| --- | --- |
| Architecture, storage and API | Browser ES modules, IndexedDB, a Python HTTP/WSGI application, SQLite transactions and owner-scoped records. [Architecture](ARCHITECTURE.md) · [Schema](DATABASE_SCHEMA.md) · [API](API_REFERENCE.md) |
| Accounts and privacy | Local password sign-in, optional Google OAuth, owner-scoped accounts, export and deletion. Live Google authentication needs OAuth credentials and an allowed callback. Supabase RLS and SMTP email reset are deferred. [Google setup](GOOGLE_AUTH.md) · [Data handling](SECURITY_AND_PRIVACY.md) |
| Interview design | Strict custom mode preserves user wording and order. Automatic mode uses reviewed skills and difficulty. Hybrid mode combines both. The workspace includes reusable banks, bounded follow-ups, history and reports. [Management](MANAGEMENT.md) · [Prompt behavior](AI_PROMPTS.md) |
| Voice and monitoring | Typed answers, optional read-aloud, recording and transcription. Countable events in strict mode end the session at warning five. Sustained camera observations can count in monitored practice. Quiet-interval audio stays advisory. Browser limitations prevent reliable cheating determinations. [Devices](DEVICES.md) · [Monitoring](PROCTORING_SYSTEM.md) |
| Errors and recovery | Local drafts, idempotent answer submissions, account-specific retry queues, saved reports, offline reload and fallbacks if inference becomes unavailable. [Failure recovery](FAILURE_RECOVERY.md) · [Offline practice](OFFLINE.md) |
| Limits and capacity | The default cloud budget can reserve eight estimated ten-question interviews per day across the selected model and four per user. Actual account quotas, shared usage and tokenization determine available cloud capacity. Groq and Gemini adapters have fixture coverage. Live cloud usage and costs were not measured. [Free-tier audit](FREE_TIER_AUDIT.md) · [Quota management](QUOTA_MANAGEMENT.md) |
| Setup, deployment and configuration | Run the backend locally with Python 3.13/3.14 or Docker Compose. The public Pages deployment serves the device-only frontend. The account application needs a persistent server. Server configuration is documented in the example environment file. [Setup](DEPLOYMENT.md) · [Settings](../.env.example) · [Zero-cost operation](ZERO_COST_DEPLOYMENT.md) |

Further verification covers human speech and head-pose accuracy, grading across languages, live cloud credentials and sustained hosted load. [Known limitations](KNOWN_LIMITATIONS.md)
