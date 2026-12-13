# Known limitations

- Local practice reports measure anatomy of an answer with simple reproducible rules. A technically wrong answer can receive a higher score than a correct one. See [benchmark results](PRACTICE_BENCHMARK.md).
- Physical-device landmark accuracy, accessibility accommodations and live Hindi/English transcription must be verified on target hardware. Browser events can be missed or suppressed. Head movements measure orientation. A downward tilt cannot establish phone use. Background speech activity cannot identify a second speaker.
- Device-only and signed-in account histories are separate. A visitor can lose device-only history by clearing browser storage. Export reports or transcripts to keep a copy.
- The static portfolio is device-only. Google OAuth, cloud AI, account-backed question banks, saved résumé profiles and server accounts require a running backend.
- Full hosted Supabase PostgreSQL RLS, automated SMTP verification/password reset, a multi-instance quota service and a commercial ATS workflow are deferred. Current SQLite ownership checks are enforced by server queries.
- The release workflow exercised real Ollama and Faster-Whisper models on a Linux runner. Hosted Groq/Gemini accounts, the Google callback and provider billing settings still require live account verification. Human grading quality, acoustic accuracy and sustained production capacity remain unmeasured.
- Browser report rendering and model prompts can handle user-supplied multilingual content. Local template coverage is concentrated in English. An available language selection is not a guarantee of professional translation or evaluation quality.
- The single-host deployment requires backups, an owner-managed retention schedule and HTTPS configuration for external access. Docker runtime validation is reported separately from code-level tests.
