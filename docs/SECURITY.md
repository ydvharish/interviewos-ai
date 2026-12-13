# Security and privacy boundaries

This is a mock-interview application. Scores and camera observations support individual practice. Browser events can be missed, devices can be shared, and camera estimates are sensitive to lighting, glasses, posture and accessibility needs.

| Boundary | Design |
| --- | --- |
| Accounts | Salted scrypt password hashes, opaque expiring HTTP-only cookies, origin/host checks, per-account resource queries, rate limits. HTTPS configuration enables secure cookies. Local email login is an account identifier rather than proof of mailbox ownership. |
| Résumés and text | Bounded input, supported formats only, extracted data minimization. Treat every upload and provider output as untrusted. |
| External models | Server-side keys; explicit provider selection and consent; bounded generation, validation, timeout and deterministic fallback. Interview state is controlled by code. |
| Quota | Admission and persistent usage tracking reduce unintended costs. An application cap cannot guarantee provider eligibility or pricing. Use credentials without billing for a zero-cost deployment. |
| Browser storage | Offline answers, drafts and reports are accessible to someone controlling the same browser profile. Use the data deletion controls on shared devices. |
| Operator access | Allowlist local account UUIDs. Access to the server or SQLite file is a privileged trust boundary. Admin exports exclude passwords and API keys. |
| Public hosting | Use HTTPS, durable single-host storage, consent and retention settings appropriate to the deployment. Review updates and dependencies before allowing external users. |

Test coverage and manual verification gaps are recorded in PROJECT_STATUS.md. This release has no independent penetration-test or production-host approval.
