# Security and privacy

## Data handling

| Information | Where it goes | Retention or removal |
|---|---|---|
| Local account email, display name and password verifier | Application database | Account deletion removes the profile. Password change revokes prior login sessions. |
| Google identity | Google sign-in uses an authorization code and verified profile; the application stores the subject/account mapping | Provider access and refresh tokens are not retained. Delete the local account to remove its mapping. |
| Uploaded résumé | Application process and local parser | Only filename, deduplication digest, editable skill list and profile summary are saved. Individual deletion removes the profile. |
| Job description and selected skills | Local interview configuration | Raw résumé documents and full job descriptions stay outside the generated provider question prompt. Interview deletion removes its configuration. |
| Interview questions, answers and reports | Owner-scoped SQLite records; submitted excerpts can go to a consented AI provider | Delete a session or account to remove its records. Include local backups in the operator's retention policy. |
| Webcam data | Browser-side analysis | Local measurements produce event categories and durations. The server does not receive video or landmark arrays. |
| Audio | Default hands-free recognition and quiet-interval audio analysis run on the device. Optional browser speech can send audio to the browser vendor with consent. A manually submitted clip goes to the selected transcription service | The application handles bounded audio in memory. A provider may apply independent retention terms. |
| Device-only sessions, drafts and cached UI | Browser storage | Export or clear device data in Settings. Clearing the server account and deleting browser storage are separate operations. |
| AI quota and usage | Provider ledger and local SQLite bookkeeping | Content-bearing cached results are cleared on erasure; deidentified aggregate-use inputs can remain to enforce shared budgets. |
| Downloaded exports and reports | The candidate's chosen download location | Downloaded copies are controlled by the recipient. |

Camera/visibility warnings are displayed separately from practice scores. Ordinary head motion, camera loss and poor lighting can have many causes. Use these signals for practice feedback. A browser cannot establish that a person cheated.

The bundled English decoder uses a dedicated same-origin worker. Its WebAssembly bindings require dynamic code generation inside that worker. The host restricts the exception to the shipped worker file. The application page retains its normal script policy.

## Operator guidance

Keep provider and OAuth secrets in the application environment. Serve a non-loopback deployment over HTTPS using a maintained WSGI server, restrict the data directory to the service identity, and protect database backups. Set APP_ORIGIN to the public origin. Grant administration by immutable account IDs through ADMIN_USER_IDS. The dashboard checks authorization server-side. Limit reverse-proxy request sizes and avoid logging request bodies, tokens or callback query strings.

The default SQLite deployment enforces ownership through application queries. SQLite does not provide native PostgreSQL-style RLS. Moving to PostgreSQL/Supabase requires a separate, tested migration and ownership policies. A running process or privileged host administrator can access the application database. At-rest encryption depends on the host's disk and backup controls.

## Security review and dependencies

The included automated checks cover observable behavior using temporary records and synthetic provider responses where indicated. The review checked library version pins for PDF parsing/rendering, provider secret placement, origin restrictions, local model selection and consent boundaries. Pull requests run pip-audit against the four pinned Python runtime packages in requirements.lock. This check identified advisories in the previous PDF reader and image library and prompted updates to pypdf 6.21.4 and Pillow 13.0.0. The scan covers known package advisories at the time of execution. Review dependency advisories for the optional vision and speech components separately before deploying with real user data.

For Google credentials, see [Google sign-in](GOOGLE_AUTH.md). For the deployment entry point, see [WSGI deployment](WSGI.md). For trust boundaries and verification limits, see the [threat model](THREAT_MODEL.md).
