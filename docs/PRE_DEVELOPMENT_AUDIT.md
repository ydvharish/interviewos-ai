# Deployment and browser feasibility

Audit date: 13 December 2026. The repository began empty. Free hosted services have independent limits and account-specific restrictions. No service was provisioned and no billing was enabled.

| Service | Decision and constraint |
| --- | --- |
| GitHub | Standard GitHub-hosted Actions runners on public repositories are free. This project's CI uses a standard Ubuntu runner with read-only repository permission. Larger runners can incur charges. [Billing](https://docs.github.com/en/actions/concepts/billing-and-usage) |
| Supabase | The free plan includes a 500 MB project database. Default SMTP restricts recipients to project team members and currently documents two messages per hour. Public email delivery needs configured SMTP. The local SQLite and password-account path requires no email service. [Pricing](https://supabase.com/pricing) · [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) |
| Vercel | Hobby targets personal, non-commercial projects. Serverless function storage is unsuitable as the durable home of this SQLite deployment. Do not deploy the API there without migrating persistence. [Hobby plan](https://vercel.com/docs/plans/hobby) · [Function limits](https://vercel.com/docs/functions/limitations) |
| Docker | Single-host application, one persistent volume, loopback port by default. A local Python launch is available independently of Docker Desktop. [Docker volumes](https://docs.docker.com/engine/storage/volumes/) |
| Browser platform | Camera and microphone permission are optional and need a secure context. Browser storage, voices, speech recognition, fullscreen and device availability vary. Embedded browsers and mobile devices can restrict access. A lost network connection must leave typed practice available. [MediaDevices](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) · [Page Visibility](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) · [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) |

The chosen vanilla ES-module UI, Python HTTP server and SQLite require no frontend build service, cloud database, authentication mail allowance or mandatory API key. This supports a local exercise end to end in a restricted environment. The hosted Next.js/Supabase reference stack would require separate migration, RLS and deployment verification. AI and speech providers have separate limits and proof-of-concept evidence in the provider and device documentation.
