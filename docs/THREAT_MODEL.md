# InterviewOS threat model

## Assets and trust boundaries

| Boundary | Sensitive assets | Design |
|---|---|---|
| Browser to application | Account cookie, profile, answers, consent and proctor events | Same-origin API, HttpOnly session, request validation and server-owned session state |
| Browser device | Drafts, device-local practice, webcam measurements | Local processing, device-specific persistence, explicit camera activation |
| Application to SQLite | Personal workspace and session history | Owner predicates in application queries, transactions and foreign keys |
| Application to inference services | Approved question, role, skills, reference and answer excerpts; optional audio | Server-only credentials, selected provider, explicit consent, bounded requests and reservations |
| Application to Google | Authorization code and verified account identity | State and cookie binding, PKCE, verified userinfo, stable Google subject |
| Operator to host | Database, backups, provider keys and admin IDs | Filesystem permissions and environment configuration controlled by the host owner |

## Threats, defenses and residual risk

| Scenario | Implemented control | Residual risk or operational responsibility |
|---|---|---|
| Read or mutate another account's interview | Authenticate every protected route, query by owner and session ID, check server-side state | SQLite has no native per-user RLS. A process with direct database access can read the file. |
| Forged requests, replay or stale edits | Host and Origin allowlists, Fetch Metadata checks, SameSite cookie, stable answer/event IDs, bank revisions | Browser extensions and compromised clients share the user's browser privileges. |
| Credential guessing or session theft | Scrypt with unique salts, random session tokens persisted as digests, request windows, expiry and logout | Use HTTPS for any non-loopback deployment. The trusted proxy must preserve Host and secure its logs. |
| OAuth identity confusion | One-time expiring state paired with a browser cookie, fixed Google endpoints, no email-based account joining | A live Google project and callback test remain necessary before deployment. |
| Untrusted résumé or user-controlled question content | Extension/MIME/content checks, upload bounds, bounded DOCX extraction, PDF worker timeout; prompt treats candidate text as data | Parsing libraries need updates. Windows PDF workers have a wall-clock timeout; POSIX adds CPU/address-space limits. |
| Incorrect or malicious model response | Validate structured output, constrain question count and shape; application owns scoring state and termination | Quality still depends on the model. Technical assessment requires human review. |
| Quota exhaustion or downstream outage | Persist reservations, operation IDs, cooldowns, status signals and local fallback; save answers before calling providers | Provider-side quotas can change independently of local budget settings. |
| Spoofed camera/visibility events | Server verifies session ownership/state, deduplicates events and controls warning totals | The browser can omit or falsify telemetry. Proctoring is advisory practice feedback. |
| Deletion races or unfinished processing | Atomic session/consent insert, cascading deletes, per-account mutation serialization within one app process | Use one application process for the tested deployment model and apply a separate backup retention policy. |

## Review scope

The development review inspected owned code paths for authentication, authorization, input validation, output handling, provider configuration, quota enforcement and privacy. Tests cover another account's resource access, login lifecycle, Origin rejection, stale/replayed operations, synthetic Google identity responses and unavailable providers. This is a targeted engineering review. It does not provide an independent penetration assessment or full OWASP ASVS verification. The dependency inventory identifies pinned runtime libraries and optional integrations. Pull requests run pip-audit against the pinned default Python runtime. Optional model dependencies, deployed TLS, real Google sign-in and cloud accounts require separate review. Test results and live-provider limitations are documented in the project status.

[OWASP Application Security Verification Standard](https://owasp.org/projects/asvs) · [OWASP Dependency-Check](https://owasp.org/projects/Dependency-Check)
