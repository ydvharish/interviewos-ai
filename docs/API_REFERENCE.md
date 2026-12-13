# HTTP API reference

All paths below are relative to `/api`. Browser clients send the HttpOnly session cookie automatically on same-origin requests. Writes use JSON unless a multipart upload is specified. Errors use `{"detail":"message"}`. JSON timestamps in session snapshots use Unix seconds. Bank updates must echo the exact integer revision in `updated_at`. Unknown owner-scoped resources return 404. GET payloads are not cached.

## Identity and account

| Method | Path | Input | Successful result |
|---|---|---|---|
| GET | /health | Public | 200, status and database health |
| GET | /auth/options | Public | 200, google, local_registration and registration_identifier |
| GET | /auth/google | Configured Google identity | 303 redirect and temporary state cookie |
| GET | /auth/google/callback | Google-issued code, state and matching cookie | 303 to the app and session cookie |
| POST | /auth/register | email or username (per options), password, optional name | 201, user and cookie |
| POST | /auth/login | login (username or email), password | 200, user and cookie |
| GET | /auth/me | Session | 200, {user} |
| POST | /auth/logout | Session | 200, {ok:true}, cookie revoked |
| PATCH | /account | name | 200, updated {user} |
| PATCH | /account/password | current_password, new_password | 200, {updated:true} and rotated session |
| GET | /account/export | Session | 200, JSON download |
| DELETE | /account | Session | 200, {deleted:true} |
| GET | /workspace | Session | 200, account ID and operator flag |
| GET | /usage | Session | 200, personal provider usage |
| GET | /admin/usage | Operator ID listed in ADMIN_USER_IDS | 200, counts, database size and provider usage |

Loopback registration accepts an email-shaped login. On HTTPS, an operator can set INTERVIEWOS_PUBLIC_USERNAMES=1 to allow self-service usernames (3–32 ASCII letters/digits/underscores/hyphens, starting with a letter, case-insensitive). Register using username, and log in with login. The API reports registration_identifier and never treats a username as an email address. Passwords contain 10–256 characters. Google-only accounts cannot set or use a local password. Existing password identities with a matching email must use their original login method. Account deletion needs a valid session and removes active account records. It retains deidentified provider usage counters for budget enforcement.

## Résumés and question banks

| Method | Path | Input | Successful result |
|---|---|---|---|
| POST | /resumes | Multipart field file | 201, saved or deduplicated profile |
| GET | /resumes | Session | 200, array of owned profiles |
| GET | /resumes/{id} | Session | 200, profile |
| PATCH | /resumes/{id} | Optional skills and summary | 200, updated profile |
| DELETE | /resumes/{id} | Session | 200, deletion |
| GET | /banks | Session | 200, array of owned banks |
| POST | /banks | name, questions | 201, saved bank |
| GET | /banks/{id} | Session | 200, bank |
| PATCH | /banks/{id} | name, questions, updated_at | 200, updated bank |
| DELETE | /banks/{id} | Session | 200, deletion |

`/question-banks` is an alias for `/banks`. A bank contains 1–100 objects with text, optional skill, expected_answer and criteria. The account limit is 50 banks. A stale bank revision returns 409. Résumés accept TXT, DOCX and PDF up to 4 MiB. A profile returns id, filename, summary, skills and created_at.

## Interviews

| Method | Path | Input | Successful result |
|---|---|---|---|
| GET | /sessions | Session | 200, history array |
| POST | /sessions | Configuration | 201, session snapshot and admission decision |
| GET | /sessions/{id} | Session | 200, authoritative snapshot |
| DELETE | /sessions/{id} | Session | 200, deletion |
| POST | /sessions/{id}/answers | question_id, event_id, text, optional skip | 200, updated snapshot |
| POST | /sessions/{id}/events | event_id, kind, optional occurred_at and duration_ms | 200, updated snapshot |
| POST | /sessions/{id}/pause | Session | 200, updated snapshot |
| POST | /sessions/{id}/resume | Session | 200, updated snapshot |
| POST | /sessions/{id}/finish | Session | 200, closed snapshot |
| POST | /sessions/{id}/evaluate | Optional operation_id for deliberate retry | 200, closed-session report |
| POST | /sessions/{id}/transcribe | Multipart file, operation_id, optional local=true | 200, provider availability, text and reason where applicable |
| GET | /sessions/{id}/report | Closed session | 200, JSON report |
| GET | /sessions/{id}/report.pdf | Closed session | 200, PDF attachment |
| GET | /sessions/{id}/transcript | Closed session | 200, UTF-8 text attachment |

The server starts an interview on creation. Use the current_question_id from its snapshot when submitting an answer. Keep the same event_id across answer or event transport retries. Applications should still save the candidate's unsent text locally. A report can be partial after termination, skipped questions or early completion. Its source identifies local feedback, a configured provider or an explicit development fixture.

A minimal strict custom request is `{"mode":"custom","custom_questions":["Explain a project decision."],"max_questions":1}`. Other configuration includes role, skills, resume_id, job_description, difficulty, category, duration_minutes, ordering, custom_percent, strict_custom, max_followups, followups, proctoring and strict. Include consent_camera for proctoring. Only explicit cloud consent enables cloud processing, with additional consent_secondary required for Gemini. Cloud unavailability may yield a successful 201 with an offline admission. Inspect the returned provider and reason before displaying cloud status.

## Common error responses

| Status | Meaning |
|---|---|
| 400, 413, 415, 422 | Invalid request syntax, excessive size, unsupported media type or incompatible settings |
| 401, 403 | Missing login, forbidden origin, unapproved feature or insufficient permission |
| 404 | Unavailable endpoint or account-owned resource |
| 409 | Active interview, stale update or incompatible state transition |
| 429 | Request budget exceeded; preserve the draft and retry later |
| 502, 503 | External sign-in, optional provider or local integration unavailable |

See [API setup and examples](API.md) for operating instructions and [Google login](GOOGLE_AUTH.md) for identity provisioning.
