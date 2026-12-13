# Quota management

Every instance sharing a provider account must use the same persistent accounting database to coordinate limits. The current implementation uses SQLite transactions on a single host. Other applications drawing from the same organization or project are invisible to this ledger. Enter conservative ceilings from your provider dashboard and leave room for that traffic. [Provider and hosting audit](FREE_TIER_AUDIT.md)

## Lifecycle

```mermaid
flowchart TD
    Start["Start interview"] --> Ready{"Configured and ready?"}
    Ready -->|No| Bank["Offline questions"]
    Ready -->|Yes| Capacity{"Reservation fits?"}
    Capacity -->|No| Bank
    Capacity -->|Yes| Reserve["Reserve interview budget"]
    Reserve --> Claim{"Operation already claimed?"}
    Claim -->|Yes| Replay["Return saved result or pending status"]
    Claim -->|No| Check{"Dispatch fits current limits?"}
    Check -->|No| Keep["Keep saved interview"]
    Check -->|Yes| Send["Record estimate and send once"]
    Send --> Success{"Valid response?"}
    Success -->|Yes| Apply["Record usage and apply result"]
    Success -->|No| Recover["Record failure and cooldown"]
    Recover --> Keep
    Apply --> Close["Finish or expire reservation"]
    Keep --> Close
```

### 1. Admission

For a 1–25 question interview with `n` planned questions, the engine estimates `2 + min(3, floor(n / 3))` text requests and `2750 + 525 × n` tokens. A ten-question plan therefore reserves **5 requests and 8,000 tokens**. The last request is available exclusively for evaluation. A custom interview may use only part of this reservation.

Groq, Gemini and Ollama readiness checks request model metadata before a new admission. A successful probe stays valid for five minutes. A claim prevents simultaneous probes. The engine checks account, provider/model, app, per-user and daily capacity using active reservations and recent usage. One SQLite `BEGIN IMMEDIATE` transaction serializes competing admissions. A reservation expires after three hours. The offline bank has no model budget.

### 2. Dispatch and replay

A text claim estimates `ceil(UTF-8 context and prompt bytes / 2.5) + operation output ceiling` tokens. The output ceiling depends on the operation. Before dispatch, the engine rechecks rolling minute/day totals, shared ceilings, concurrency and the model's cooldown. An estimate above the remaining session token allocation can use spare shared capacity. A request still has to fit the minute budget. [Operation ceilings and message bounds](AI_PROMPTS.md)

The operation key consists of the owner, interview ID and operation ID. The same key with the same compact input digest replays the stored outcome. Different input on a used key receives a conflict result. A claim is durable before network I/O. A crash after dispatch keeps the estimated charge and reports the request as already dispatched. Network calls run outside database write transactions.

After a response, the engine records input, output and available reasoning token counts. When both input and output counts are present, their sum replaces the estimate. Output usage already includes counted reasoning. If a provider supplies incomplete metering or times out, the estimate remains in the ledger. The signed-in usage endpoint shows only the owner's operations. The admin endpoint exposes aggregate usage, active reservations, health, cached preflight results and filtered provider quota headers.

### 3. Audio

Groq admission independently tries to hold 120 seconds per planned question. If that pool is full, candidates can still submit text. Each uploaded clip needs an active audio reservation, a permitted Groq session and an allowed size and duration. The service accepts 16-bit PCM WAV, up to 4,000,000 bytes and 0.1–120 seconds. The server checks WAV metadata and records actual bytes, with a minimum 10-second charge per dispatch. Hourly, daily and per-user usage are checked again for each clip. A successful transcription replay returns the saved text without uploading another clip.

### 4. Failure and release

| Event | Result |
| --- | --- |
| Provider 429 | Read `Retry-After` as seconds or HTTP date, bounded to 1–86,400 seconds. Missing or unreadable values default to 60 seconds. |
| Remaining Groq request/token count reaches zero | Honor the advertised reset interval when parseable. Use 60 seconds when no interval can be read. |
| 401, 403, 404 | Open a 300-second cooldown. Check the configured credential, model and account permissions. |
| Transport or other HTTP failure | The default cooldown is 15 seconds. An invalid structured response imposes 10 seconds. |
| Base plan fails | The API tries the permitted fallback chain. Each new provider gets its own reservation and operation ID. Gemini requires separate consent. |
| Adaptive/evaluation call fails | Continue with the existing question or saved local report. An explicit evaluation retry uses its own attempt ID and the interview's selected provider. |
| Finish, expiration, deletion | Finish releases unspent text/audio reservations. Expired reservations stop contributing to totals. Deleting a session erases provider result content while retaining spent units for shared limits. Account erasure removes the owner's association. |

### 5. Configuration

The defaults below are **application settings**. External free-tier figures and their review date are in [FREE_TIER_AUDIT.md](FREE_TIER_AUDIT.md). Free-tier limits can change independently of a deployment.

| Scope | Environment variables | Default |
| --- | --- | --- |
| Cloud opt-in | `AI_CLOUD_ENABLED` | Disabled. Set to `1` only after configuring a free-tier key and checking its console. |
| Groq adapter | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_STT_MODEL` | No key, `openai/gpt-oss-20b`, `whisper-large-v3-turbo` |
| Gemini adapter | `GEMINI_API_KEY`, `GEMINI_MODEL` | Both must be supplied to enable Gemini |
| Local adapter | `OLLAMA_MODEL`, `OLLAMA_BASE_URL` | No selected model, `http://127.0.0.1:11434` |
| Text limits | `GROQ_RPM/RPD/TPM/TPD` and equivalent `GEMINI_*` variables | 12 requests/minute, 120/day, 8,000 tokens/minute, 80,000/day |
| Safety headroom | `AI_SAFETY_PERCENT` | 20% of model text ceilings, configurable from 0–90%. After flooring, effective defaults are 9 RPM, 96 RPD, 6,400 TPM and 64,000 TPD. |
| Overall daily ceiling | `APP_RPD`, `APP_TPD` | 240 provider requests and 160,000 tokens |
| Organization daily ceiling | `GROQ_ORG_RPD`, `GROQ_ORG_TPD`, and equivalent `GEMINI_ORG_*` | 240 provider requests and 160,000 tokens |
| Per-user cloud admission | `AI_USER_DAILY_INTERVIEWS` | 4 in a rolling 24-hour window |
| Dispatch concurrency and timeout | `AI_MAX_CONCURRENCY`, `AI_TIMEOUT_SECONDS` | 3 active operations, 12-second network timeout. Stale unfinished claims stop counting toward concurrency after 65 seconds. |
| Groq audio request ceilings | `GROQ_AUDIO_RPM`, `GROQ_AUDIO_RPD` | 10/minute, 500/day |
| Groq audio seconds | `GROQ_AUDIO_HOURLY_SECONDS`, `GROQ_AUDIO_DAILY_SECONDS`, `GROQ_AUDIO_USER_DAILY_SECONDS` | 3,600/hour shared, 10,000/day shared, 3,600/day per user |

At idle with the default model ceilings, daily capacity for full ten-question text reservations is the smaller of `floor(96/5)` and `floor(64000/8000)`, or **8 full reservation equivalents**. The per-user allowance, minute windows, speech usage, other clients and live provider state can reduce realized capacity. Unused reservations are released as interviews finish. The provider audit records what was measured and which live checks need an account.

The implementation has no FIFO waiting queue, distributed database coordinator or separate input/output TPM enforcement. Rolling limits use 60, 3,600 and 86,400 seconds, independent of the provider's wall-clock reset schedule. All provider calls and retries remain subject to the provider's own rate and billing settings. [Implementation](../backend/providers.py) · [Accounting tests](../tests/test_providers.py)
