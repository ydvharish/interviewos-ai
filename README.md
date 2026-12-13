# InterviewOS AI

A mock-interview workspace for practising a role, rehearsing your own questions, or working through a résumé. Device-only practice needs no account or API key. The full application adds résumé uploads, reusable question banks, account history and optional model providers.

[Open InterviewOS on Cloudflare](https://interviewos-ai.hari241454.workers.dev/) · [PythonAnywhere edition with saved résumés and provider options](https://interviewosai.pythonanywhere.com/) · [Practise on this device](https://ydvharish.github.io/interviewos-ai/) · [Review the implementation](https://github.com/ydvharish/interviewos-ai/pull/1)

![InterviewOS practice dashboard and the three interview modes](docs/dashboard.png)

## Start an interview

1. Open the hosted application and choose **Sign in → Create an account** to save interview history. Guest practice is also available.
2. Choose **Custom**, **Automatic** or **Hybrid**. For strict custom practice, enter the exact questions to ask. For automatic practice, confirm the role, skills and difficulty. The public demo reads PDF, DOCX and TXT files on the device. You can also paste text and edit the extracted skills before starting.
   In **Interview languages**, the default is **English only**. To switch, select another single language or choose **Multiple languages** to rotate generated questions in your chosen order. You can mix languages in an answer. For example, select Hindi and English for alternating questions, or select Hinglish for Hindi in Latin script. Custom questions keep the text you enter. For languages outside the built-in bank, the public demo can use a supported browser translation pack, or you can supply questions yourself.
3. Allow both camera and microphone before starting. A disconnected or browser-muted input pauses the interview until both are live again. Face forward if you choose to calibrate monitoring. Choose **Start hands-free** in the interview room to speak your answers. The English recognizer runs on your device. The default pause is 2.5 seconds and the answer limit is 90 seconds. [Voice setup](docs/HANDS_FREE.md)
4. Submit answers as you go. Review the question-level report, download the PDF or export your transcript.

## Run the full application

Use Python 3.13 or 3.14:

```sh
git clone --branch feature/interviewos-ai-platform https://github.com/ydvharish/interviewos-ai.git
cd interviewos-ai
python -m pip install -c requirements.lock -r requirements.txt
python -m backend.app
```

Open **http://localhost:8000**. Startup initializes the SQLite schema in `data/interviewos.sqlite3`. Alternatively, run `docker compose up --build`. A named volume retains account history across restarts. See [Windows, macOS, Linux and Docker setup](docs/DEPLOYMENT.md).

| Feature | Behavior |
| --- | --- |
| Interviews | Exact custom wording, reviewed skills, difficulty-aware prompts, hybrid allocation and bounded follow-ups |
| Résumés and banks | Upload résumé documents, edit extracted skills and import or manage CSV/JSON question banks |
| Voice and camera | Read-aloud, recording, dictation and optional calibration. Local landmark processing needs the optional verified assets. Confirmed audio may be submitted for transcription |
| Practice integrity | Sustained head turns, downward tilts, face absence, additional faces and visible phones can trigger practice warnings. The fifth countable warning ends strict practice and preserves submitted answers |
| Recovery | Saved drafts, an account-scoped submission queue, idempotent writes, browser-local storage and offline reload |
| Feedback | Question and skill summaries, local or configured model evaluation, history, PDF and transcript |
| Accounts | Password sessions, optional Google OAuth, data export and deletion, admin usage view and operator retention tooling |

## Providers and cost

The default path uses local questions and zero cloud tokens. For local inference install an Ollama model, set `OLLAMA_MODEL` to its installed tag, and select local inference in setup. Optional Faster-Whisper loads an operator-installed model. For Groq or Gemini use server-side settings from `.env.example`, verify the project's free limits and opt into cloud processing. The application checks provider availability and reserves quota before starting cloud interviews. See [quota behavior](docs/QUOTA_MANAGEMENT.md), [provider limits](docs/FREE_TIER_AUDIT.md) and [device setup](docs/DEVICES.md).

## Architecture and tests

The ES-module frontend uses IndexedDB, service workers and browser media APIs. Python serves the same-origin API and SQLite persists accounts, questions, sessions, answers and provider reservations. See [architecture](docs/ARCHITECTURE.md), [database](docs/DATABASE_SCHEMA.md) and [API reference](docs/API_REFERENCE.md).

```sh
python -m pip install pytest
python -m pytest -q
node --test tests/*.test.mjs
python scripts/benchmark_practice.py
```

[Browser tests](docs/TESTING.md) · [Release status](PROJECT_STATUS.md) · [Quality benchmark](docs/PRACTICE_BENCHMARK.md) · [Security and privacy](docs/SECURITY_AND_PRIVACY.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md).
