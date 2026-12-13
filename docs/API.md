# HTTP API and local development

Start the service from the repository root. Install the two pinned dependencies to enable PDF parsing and PDF downloads. All other basic interview and account operations use Python's standard library.

```sh
python -m pip install -r requirements.txt
python -m backend.app
```

Open <http://127.0.0.1:8000/>. Data is stored in `data/interviewos.sqlite3`. Set `INTERVIEWOS_DB` to choose an exact database path. Set `HOST` and `PORT` for the listener. `APP_ORIGIN` must exactly match the external scheme, host and port behind a reverse proxy. HTTPS enables secure cookies automatically. `COOKIE_SECURE=1` explicitly requires HTTPS.

## Account and file endpoints

| Method | Path | Behavior |
|---|---|---|
| GET | /api/health | Checks SQLite and returns service status. |
| GET | /api/auth/options | Returns Google availability and local registration availability. |
| POST | /api/auth/register | Registration takes password (10–256 characters), optional name, plus email on loopback or username for operator-enabled HTTPS username registration. |
| POST | /api/auth/login | Email and password. Starts a seven-day HttpOnly session. |
| GET | /api/auth/google | Starts configured Google login with a browser redirect. |
| GET | /api/auth/me | Returns the current user; signed-out clients receive HTTP 401. |
| POST | /api/auth/logout | Revokes the current session. |
| PATCH | /api/account | Updates display name. |
| PATCH | /api/account/password | Verifies current_password, stores new_password and revokes prior sessions. |
| GET | /api/account/export | Downloads the signed-in user's account and interview records as JSON. |
| DELETE | /api/account | Deletes profile, interviews, answers, saved banks, resumes, consent records and login sessions. |
| POST | /api/resumes | Multipart upload named file. Accepts unlocked text PDFs up to 25 pages, DOCX and UTF-8 TXT, 4 MiB maximum. |
| GET | /api/resumes | Lists saved profiles for this account. |
| GET, PATCH, DELETE | /api/resumes/{id} | Inspect, edit the extracted summary and skill list, or erase an owned resume profile. |
| GET, POST | /api/question-banks | Lists or creates named banks containing question objects. |
| GET, PATCH, DELETE | /api/question-banks/{id} | Read, update or delete an owned bank. Include the returned updated_at value when editing. |
| GET | /api/usage | Reports owner-scoped provider operations and reservations. |
| GET | /api/admin/usage | Requires operator status. |

Résumé parsing runs locally on the server. The persisted profile contains the original filename, an internal digest for deduplication, editable summary, detected skills and creation time. Raw résumé text and uploaded bytes are discarded. Scanned PDFs need a text export or preprocessing with OCR.

## Session endpoints

| Method | Path | Behavior |
|---|---|---|
| POST | /api/sessions | Validates config, checks quota, prepares an interview, records consent and returns its snapshot and admission details. |
| GET | /api/sessions | Lists the account's interview history. |
| GET, DELETE | /api/sessions/{id} | Resumes a saved snapshot or erases the owned interview. |
| POST | /api/sessions/{id}/answers | Accepts question_id, text, event_id and optional skip. Reuse the same event_id for a retry. |
| POST | /api/sessions/{id}/events | Accepts event_id, kind and optional occurred_at (Unix seconds), duration_ms. |
| POST | /api/sessions/{id}/pause, /resume, /finish | Applies a server-validated transition and returns a fresh snapshot. |
| POST | /api/sessions/{id}/transcribe | Multipart file and operation_id. Send mono 16-bit PCM WAV up to 120 seconds. local=true selects on-device server transcription when configured. |
| GET | /api/sessions/{id}/report | Returns per-question, skill-level and seven-day practice feedback for a closed session. |
| POST | /api/sessions/{id}/evaluate | Requests a provider evaluation retry for a closed session. Use a fresh operation_id for an intentional new attempt, reusing it for a transport retry. |
| GET | /api/sessions/{id}/report.pdf, /transcript | Downloads the report or text transcript. |

```json
{
  "mode": "hybrid",
  "role": "Backend engineer",
  "skills": ["Python", "SQL"],
  "custom_questions": [{"text":"Explain isolation levels.","skill":"SQL"}],
  "max_questions": 2,
  "custom_percent": 50,
  "difficulty": "intermediate",
  "duration_minutes": 30,
  "provider_mode": "offline"
}
```

Choose custom, auto or hybrid mode. A single account may have one active or paused session. Provider mode defaults to offline. Supported external and local selections include cloud (Groq), gemini, local (Ollama) and development-only mock. Cloud calls require consent_cloud. Gemini additionally requires consent_secondary. Proctoring requires consent_camera. A resume_id must belong to the signed-in account. The server combines local skill extraction from an optional job_description with selected profile skills. The job description and résumé bytes stay out of cloud prompts.

The server commits answers before adaptive follow-up generation or AI scoring. An unavailable AI provider leaves a deterministic practice report available. The report records the actual evaluation source. The local rubric cannot verify technical correctness or establish hiring suitability.

## Security and verification

JSON write requests take application/json; uploads take multipart/form-data. Unknown owners receive HTTP 404 for another account's item. Requests use same-origin cookies, host validation, Origin and Fetch Metadata checks, and per-account limits. Authentication uses scrypt salts and digests. SQLite stores only a digest of each random session token. Production identity and deployment hardening require a controlled HTTPS origin and appropriate operational review.

Run the HTTP parser/handler integration suite in-process with a temporary SQLite database. Set INTERVIEWOS_TEST_TCP=1 to run over real loopback sockets where available.

```sh
python -m unittest discover -s tests -p test_http_api.py -v
```
