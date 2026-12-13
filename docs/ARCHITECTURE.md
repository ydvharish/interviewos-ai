# Architecture

The same-origin local server owns account sessions, ordering, deadlines, ownership checks, provider consent and quota decisions. A guest can also choose an independent offline interview stored on that browser. The two histories have different persistence and recovery properties.

```mermaid
flowchart TD
    UI["Practice workspace"] --> API["Authenticated HTTP API"]
    UI --> IDB["Browser IndexedDB"]
    UI --> Device["On-device voice and camera"]
    API --> Core["Interview controller"]
    Core --> DB["SQLite"]
    API --> Meter["Provider admission and usage"]
    Meter --> DB
    Meter --> Local["Ollama or local speech"]
    Meter --> Cloud["Opt-in cloud providers"]
```

The HTTP boundary validates payloads and looks up the session owner from the cookie. The local database file is readable only by trusted host operators. Application-level ownership filters protect each resource. This architecture does not implement PostgreSQL row-level security. An Internet-facing multi-tenant deployment requires a deployment review and separately tested storage and identity policies.

| Data | Owner and lifetime |
| --- | --- |
| Account, salted password hash and session token digests | SQLite, deleted on account deletion or token expiry as applicable |
| Résumé | Extracted summary and confirmed skills. Original uploaded bytes are transient |
| Interviews, questions, answers and events | SQLite for accounts, IndexedDB for browser-local practice. Session IDs, event IDs and revision checks protect replay-sensitive writes |
| Evaluation | Saved interview evidence with a labelled local rubric or optional provider evaluation |
| Usage and leases | SQLite counters, provider metadata, quota reservations and expiry |
| Voice/video | Browser camera frames are processed locally. Optional transcription can send an explicitly submitted audio clip to the selected backend |
| Reusable question bank | Owner-scoped database rows. CSV/JSON imports stay in an unsaved editor until saved |

Deployment assumes one service instance and a persistent local filesystem. Back up using SQLite's backup API or stop the process before copying the data directory with its WAL files. Do not place the live database in shared object storage or deploy multiple independent copies behind a load balancer.
