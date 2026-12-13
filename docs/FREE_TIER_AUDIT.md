# Free-tier and provider audit

Reviewed 13 December 2026. Offline practice uses a local database and a question bank. A standard local install can finish interviews without registering for an external service. Model downloads, computer hardware, bandwidth and electricity remain the operator's responsibility.

## Provider facts

| Service | Published limits and account checks | Integration decision |
| --- | --- | --- |
| Groq text generation | The published table lists 30 RPM, 1,000 RPD, 8,000 TPM and 200,000 TPD for `openai/gpt-oss-20b`. The organization dashboard is authoritative. Other applications using the organization share capacity. | The server sends one bounded JSON plan and one evaluation batch and allows a small number of follow-ups. Setting `GROQ_MODEL` changes the selected model. Verify model availability, service tier and any split input/output limits in your console before enabling cloud. [Model](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Limits](https://console.groq.com/docs/rate-limits) · [Organization limits](https://console.groq.com/settings/organization/limits) |
| Groq Whisper | `whisper-large-v3-turbo` is listed at 20 RPM, 2,000 RPD, 7,200 audio seconds/hour and 28,800/day. Free audio upload limit is 25 MB. Minimum billed duration is 10 seconds. | The adapter validates PCM WAV bytes and derives duration from the header. Maximum 4,000,000 bytes and 120 s/clip. A local 16 kHz mono 16-bit PCM clip is 32,000 bytes/s before header. The ledger counts actual bytes and at least 10 s per dispatched clip. Audio stays out of the database. [Transcription](https://console.groq.com/docs/speech-to-text) · [Limits](https://console.groq.com/docs/rate-limits) |
| Gemini Developer API | Free eligibility and limits vary by model and project. RPD resets at midnight Pacific. Google shows the active quotas in AI Studio. Free-tier inputs and outputs can be used for product improvement under applicable terms. | Configure an explicitly free-eligible model, project ceilings and credential. Choose Gemini directly or grant separate secondary-provider consent. The app never configures billing. [Limits](https://ai.google.dev/gemini-api/docs/rate-limits) · [Billing](https://ai.google.dev/gemini-api/docs/billing) · [Pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| Ollama | Throughput depends on installed model, available RAM and CPU/GPU. Each model has its own license. | Use a locally installed model and `/api/chat` with JSON format. Allowed destinations are loopback and the named local Docker hosts. The HTTP adapter disables proxies for those destinations. Cloud-hosted model tags should never be selected for local practice. [Chat API](https://docs.ollama.com/api/chat) |

Groq documents exceptional retention for reliability and abuse monitoring. Operators can inspect the organization's Data Controls and Zero Data Retention settings. Free-tier data handling matters even with email and phone redaction. The adapters use extracted skills, role, bounded question text and excerpts from answers. Keep confidential employer and client material out of cloud interviews. [Groq data handling](https://console.groq.com/docs/your-data)

## Hosting and browser feasibility

| Component | Constraint and deployment implication |
| --- | --- |
| Supabase | The published free allowance includes a 500 MB database per project, 1 GB storage, 5 GB egress and 50,000 MAU. Default authentication mail is limited to 2 messages/hour and authorized team addresses. The local release has its own account storage. An alternate managed backend would need a separate integration, SMTP validation and owner-isolation tests. [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) |
| Render Free | After 15 minutes of inactivity a free web service can spin down. Its ephemeral filesystem discards local SQLite state across spin-downs, restarts and redeployments. Host this release on persistent storage. [Render free deployment](https://render.com/docs/free) |
| Vercel | Function request payloads default to 4.5 MB. A disk-backed SQLite service needs durable storage outside a function. [Functions limits](https://vercel.com/docs/functions/limitations) |
| Cloudflare Pages | Free permits one concurrent build and 500 builds/month. A static frontend alone cannot supply the persistent Python API. [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) |
| Camera and microphone | Browsers require user permission and a secure origin such as HTTPS or localhost. Check the interview on the actual device before relying on audio or video. [Capture permissions](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) |
| Speech and landmarks | Browser recognition has uneven support and may send audio to the browser vendor. MediaPipe needs a model and WebAssembly assets. Client frame analysis and calibrated thresholds require device testing. [SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker) |

## Admission and estimated capacity

Cloud access is disabled initially. `AI_CLOUD_ENABLED=1` permits the app to use operator-configured credentials. Verify that those keys belong to unbilled free-tier projects. The application cannot inspect external billing agreements or other clients' usage. A key already attached to a paid project can incur charges, regardless of local ceilings.

| Setting | Initial value |
| --- | --- |
| `GROQ_RPM`, `GROQ_RPD`, `GROQ_TPM`, `GROQ_TPD` | 12, 120, 8,000, 80,000 |
| Equivalent `GEMINI_*` ceilings | Same local initial values. Enter the actual AI Studio limits for your selected model before use. |
| `AI_SAFETY_PERCENT` | 20%. Applied to model text limits. Effective defaults are 9 RPM, 96 RPD, 6,400 TPM, 64,000 TPD. |
| `APP_RPD`, `APP_TPD` | 240, 160,000 shared across model providers on one application database |
| `GROQ_ORG_RPD`, `GROQ_ORG_TPD`; equivalent `GEMINI_ORG_*` | 240, 160,000 across models on one operator account. Include other applications manually when setting these ceilings. |
| `AI_USER_DAILY_INTERVIEWS`, `AI_MAX_CONCURRENCY`, `AI_TIMEOUT_SECONDS` | 4 cloud interviews per user, 3 active provider requests, 12-second network timeout |
| Groq transcription ceilings | `GROQ_AUDIO_RPM=10`, `GROQ_AUDIO_RPD=500`, `GROQ_AUDIO_HOURLY_SECONDS=3600`, `GROQ_AUDIO_DAILY_SECONDS=10000`, `GROQ_AUDIO_USER_DAILY_SECONDS=3600` |
| Reservation expiry | Three hours. Finishing releases remaining expected requests and tokens. |

For **10 questions**, the planner allocates 5 text requests and 8,000 estimated tokens. With empty counters and the default model ceilings, the more restrictive daily estimate is **8 full reservation equivalents**, computed as the lesser of floor(96/5) and floor(64000/8000). This is a planning estimate under an assumed dedicated provider account. Finishing early releases credits, making actual capacity workload-dependent. The local rolling 24-hour budget is deliberately independent of a provider's day boundary.

SQLite `BEGIN IMMEDIATE` protects admission against concurrent starts on one persistent database. Before dispatch, the engine records an operation ID, a conservative estimated token charge and the owner. Replaying an operation retrieves the saved outcome. A worker crash after dispatch leaves a charge in place to avoid repeated external calls. The adapter replaces estimates with provider-supplied usage when present. Input, output and available reasoning tokens are reported separately. Reasoning tokens are part of output usage. Account deletion erases identifiable results and keeps anonymized usage to preserve shared ceilings.

The last planned text request is reserved for evaluation. Preflight capacity uses estimates, and each dispatch rechecks minute and day limits. A 429 uses Retry-After with a bounded delay. Zero-remaining Groq headers can open the breaker until the reset time. Service, authentication and malformed output failures have shorter or longer cooldowns according to cause. One operation makes at most one external submission. Retrying evaluation is an explicit separate attempt. Provider failures never remove persisted answers. An operator can set lower model limits at any time.

The Groq path reserves up to 120 audio seconds per planned question when shared capacity permits. If the audio pool is full, admission selects text. Each actual clip must fit the remaining session reservation and the user, hour and day ceilings. Finishing, deleting or expiring a session frees the unused allocation. Model readiness uses a metadata-only request. Groq checks the configured account's model list, Gemini checks the selected model's supported methods, and Ollama checks its installed tags. Successful preflights are cached for five minutes. A candidate arriving while another worker performs an uncached check can start offline practice immediately. Fair queue scheduling, separate input/output token-rate ceilings and distributed PostgreSQL accounting are outside this implementation. Account-scoped quotas remain unverified until the operator supplies the free-tier settings. A local token estimate can differ from model tokenization, especially for non-English answers.

## Credentials and local configuration

For primary cloud inference configure `GROQ_API_KEY` and optionally `GROQ_MODEL`, `GROQ_STT_MODEL`. For Gemini set both `GEMINI_API_KEY` and `GEMINI_MODEL`. For local model inference use `OLLAMA_MODEL` and optionally `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`). On Docker Desktop a host service can use `http://host.docker.internal:11434`. For a development fixture only, set `APP_ENV=development` and `ENABLE_MOCK_PROVIDER=1`, then explicitly select mock mode.

## Measurements and benchmarks

- The credential-free suite covers transactional reservations, concurrent admission and replay, account erasure, TTL, ceilings, response validation, consent boundaries, 429 handling, reported usage field mapping and audio duration. Run `python -m unittest discover -s tests -p test_providers.py -v` from the repository root.
- The audio fixture generated **32,044 bytes for 1.00 s** at 16 kHz mono PCM, including its header. Local accounting charged 10 budgeted seconds for the dispatched fixture. There was no external audio upload or actual speech recognition in this test.
- The Linux release workflow exercised Ollama and Faster-Whisper with synthetic inputs. Groq and Gemini account credentials were unavailable. Live accuracy, measured cloud tokens per interview and actual external audio usage remain unmeasured. Transport fixtures demonstrate adapter behavior only.
- From the repository root run `python -m scripts.benchmark_ai --provider local` against your installed model. To benchmark a verified free-tier account, explicitly choose `groq` or `gemini` and supply the same persistent quota database as your application using `--db`. Only synthetic answers are sent. The command reports elapsed time, provider-reported token fields and the model's ordering of detailed, partial and off-topic answers to one SQL question. A three-answer fixture is a smoke test. A human-scored dataset across topics, languages and difficulties is needed before interpreting score quality.
