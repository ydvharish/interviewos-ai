# Database schema

The server opens one SQLite database with foreign keys enabled. The default path is `data/interviewos.sqlite3`. `INTERVIEWOS_DB` can point to a different persistent file. The HTTP server enables WAL at startup. Stateless web processes must share the same durable volume and correctly coordinate SQLite file locks. The browser-only engine uses IndexedDB in the browser profile.

## Relationships

Solid lines represent declared foreign keys. Dotted lines represent application-enforced relationships. Some provider admission records exist before an interview is created.

```mermaid
erDiagram
    users ||--o{ user_tokens : authenticates
    users ||--o{ resumes : owns
    users ||--o{ question_banks : maintains
    users ||--o| google_accounts : links
    users ||--o{ interview_consents : records
    users ||..o{ interview_sessions : owns
    interview_sessions ||..o| interview_consents : configures
    interview_sessions ||--o{ interview_questions : asks
    interview_questions ||--o| interview_answers : receives
    interview_sessions ||--o{ proctoring_events : records
    interview_sessions ||--o{ interview_answers : contains
```

| Table | Key and stored fields | Integrity or lifecycle |
| --- | --- | --- |
| `users`, `user_tokens` | User UUID, normalized unique email, name, salted password hash. Token digest, owner and expiry. | Tokens reference users and cascade on deletion. |
| `google_accounts`, `oauth_attempts` | Google subject with unique local owner. State digest, PKCE verifier and expiry. | Google identity linkage is optional. |
| `rate_windows` | Hashed operation bucket, start time, attempt count | Limits repeated account and endpoint actions. Expired buckets are pruned. |
| `resumes` | UUID, owner, digest, filename, generated summary and skill list | Unique digest per owner. Original uploaded files are discarded after parsing. |
| `question_banks` | UUID, owner, bank name, JSON questions and updated revision | The API verifies ownership and requires the expected revision for edits. |
| `interview_consents` | Interview ID, owner, chosen permissions and timestamp | Linked to the authenticated owner, recorded at creation. |
| `interview_sessions` | UUID, owner, config JSON, lifecycle status, deadlines, reason, warning count, optional evaluation source and JSON | Partial unique index permits one active or paused session per owner. Warning count is bounded to 0–5. |
| `interview_questions` | UUID, session, position, question, skill, reference text, criteria, source and parent question | Unique session and position. Follow-ups retain the original question ID as their parent. |
| `interview_answers` | UUID, session, question, submission ID, text, skip flag and acceptance time | One answer per question and one submission ID per session. |
| `proctoring_events` | Session and event ID, signal kind, occurrence time, server receipt, duration and counted flag | Unique event ID per session. The server derives the counted flag. |
| `provider_sessions`, `provider_audio_reservations` | Owner and session, admitted provider/model, remaining request, token or second allowance, expiration | Leases reserve capacity before external work. |
| `provider_ops` | Owner, session, operation ID, request digest, provider/model, bounded result, budget and usage | The composite key deduplicates operations. Indexed provider and owner windows support shared quota accounting. |
| `provider_health`, `provider_probes` | Provider and model, current cooldown or cached readiness, expiration and diagnostic metadata | Health and readiness apply to multiple interviews using the same backend. |

Question reference answers and criteria stay on the server during an interview. The final report is assembled from persisted answers and any saved provider evaluation. The server obtains the owner from the authenticated session for each database operation. SQLite has no PostgreSQL-style RLS policy layer. Restrict direct filesystem access to the service account and its operator.

The checked-in DDL lives in `backend/schema.sql`, `backend/auth.py`, `backend/google_auth.py` and `backend/providers.py`. Back up the database using SQLite's backup API or stop all writers before copying the database and relevant WAL files.
