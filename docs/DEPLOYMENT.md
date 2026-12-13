# Run and deploy InterviewOS

## Local installation

Use Python 3.13 or 3.14 with SQLite support. Windows PowerShell can use `py -3 -m venv .venv` followed by `.venv\Scripts\Activate.ps1`. On Linux/macOS run `python3 -m venv .venv` followed by `. .venv/bin/activate`. Inside the environment:

```sh
python -m pip install -c requirements.lock -r requirements.txt
python -m backend.app
```

Open http://localhost:8000. Startup creates the database schema in data/interviewos.sqlite3 and enables WAL. Set INTERVIEWOS_DB to override the path. Keep the data folder across restarts. The UI uses ES modules and ships directly without a Node frontend build. Node is used by the optional browser and JavaScript tests. Speech, camera and model assets have separate prerequisites. See [device setup](DEVICES.md).

Set optional keys through process environment variables. In PowerShell use `$env:NAME="value"`; in bash/zsh use `export NAME="value"`. A bare Python process does not load an .env file. Docker Compose accepts the optional .env file. To enable external AI, verify the selected project has no paid billing, supply an API key as documented, set AI_CLOUD_ENABLED=1, and choose that provider with consent in the application. For local inference install Ollama, download an instruction model that fits the machine, then set OLLAMA_MODEL to its exact installed tag. RAM and disk needs depend on the selected model and quantization. No GPU or model download is required for text practice.

## Docker on a local computer

```sh
docker compose up --build
```

The default mapping listens on loopback and persists accounts in the named sessions volume. Use `docker compose down` to stop while retaining the volume. To bundle optional computer-vision assets set INSTALL_VISION=1 at build time. Allow network access for dependency and pinned model downloads.

## Static portfolio on GitHub Pages

Select GitHub Actions as the Pages publishing source. The portfolio workflow assembles the browser files, PDF.js and pinned vision model in one static deployment. Its root opens web/ and the browser handles practice, résumé import and local storage on the visitor's device. For an unbundled Python checkout, run `python scripts/install_resume_assets.py` to enable browser-local PDF parsing. Account-backed PDF parsing uses the Python dependencies. Keep all API keys on the account-backed server. [GitHub Pages configuration](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Full application on an existing host

Use a machine you already control with persistent storage, HTTPS, and an approved reverse proxy. See [WSGI](WSGI.md) and [Google sign-in](GOOGLE_AUTH.md). One process with worker threads is the supported deployment shape. Review all security assumptions before opening this service to outside accounts. Vercel Hobby with local SQLite cannot supply this persistence. A Supabase migration requires a separately implemented PostgreSQL storage adapter, RLS policies and hosted integration tests.

## Data retention

The host operator can preview a cleanup with `python -m scripts.retention data/interviewos.sqlite3 --days 30`. Add `--apply` only for a retention policy the operator has decided to enact. The script removes old finished interviews, including dependent answers and events. Account deletion and browser-local deletion are separate user actions.

## Free account-backed portfolio hosting

Use the [PythonAnywhere deployment guide](PYTHONANYWHERE.md) for a single-worker HTTPS website with persistent SQLite, opt-in username registration and optional Google OAuth.
