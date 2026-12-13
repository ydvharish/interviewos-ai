# Zero-cost release gate

Use browser-local practice, or the local Python server with the built-in bank, to complete an interview without external API calls. Each scored interview remains subject to local disk space, browser quota, CPU and available memory. Browser storage can be cleared by its owner or evicted by the browser.

| Path | External dependency | Verification |
| --- | --- | --- |
| Browser-local, typed | Initial static shell load | Browser acceptance run exercised offline reload, answer restoration, PDF download, new session and deletion |
| Account-backed local practice | Python and local disk | Real SQLite, cookie authentication, answer history, PDF export and cross-user access tests |
| Ollama / Faster-Whisper | Installed local models, CPU/RAM/disk | Release CI exercised Qwen2.5 0.5B via Ollama and tiny.en via Faster-Whisper on CPU with synthetic inputs |
| Groq/Gemini | Eligible unbilled account and verified model caps | Consent, budgets, rate limiting and fallbacks tested with fixtures. No live account usage or unlimited capacity claim |
| GitHub Pages static demo | Public repository and Pages availability | Static portfolio supplies device-local features. Backend features require the local application |

No subscription or billing plan is required to run the default code. See [provider limits](FREE_TIER_AUDIT.md) and [setup](DEPLOYMENT.md).
