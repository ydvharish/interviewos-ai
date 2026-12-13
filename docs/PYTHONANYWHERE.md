# Host a small account-backed demo on PythonAnywhere

The free **Beginner** account can run this repository's WSGI app and keep its SQLite file under the hosting account's home directory across application reloads. The free signup form asks for a username, email, password, terms/policy agreement and age confirmation. It displays no card field. Choose the Beginner plan and keep billing disabled. Domain availability, identity checks and activation are controlled by the provider.

[Free signup](https://www.pythonanywhere.com/registration/register/beginner/) · [Free account limits](https://help.pythonanywhere.com/pages/FreeAccountsFeatures/) · [Web app setup](https://help.pythonanywhere.com/pages/WebAppBasics/)

## Hosting limits

The current free plan has 512 MiB total disk, one web app, one worker, two consoles, 100 CPU seconds per day for consoles/tasks and a one-month web-app expiry. Renew the app on the Web tab before expiry. New free accounts do not include MySQL or scheduled tasks. Outbound internet access goes through an allowlisted proxy; GitHub and Google API domains are listed. Verify endpoint access before enabling any AI integration. Each request occupies the single worker. Keep local model binaries off this hosting account.

Use this setup for a low-traffic portfolio or invited pilot. PythonAnywhere warns that SQLite on its network filesystem can be slow and has locking risks when multiple workers/processes write. The included launcher selects SQLite rollback journaling, and the free plan supplies one web worker. Run retention and database maintenance while the website is stopped. Download periodic backups and keep disk headroom. This is not a high-availability database service.

[Expiry and renewal](https://blog.pythonanywhere.com/129/) · [Outbound allowlist](https://www.pythonanywhere.com/whitelist/) · [Filesystem limits](https://help.pythonanywhere.com/pages/MySiteIsSlow/) · [SQLite WAL requirements](https://sqlite.org/wal.html)

## First deployment

1. On the **Consoles** tab, open a Bash console. Confirm Python 3.12 is available. On system images offering a different supported 3.11–3.13 minor, use that exact version for both the virtualenv and Web app.
2. Prepare the source, environment and persistent directory in the Bash console.

```bash
umask 077
git clone --depth 1 --single-branch --branch feature/interviewos-ai-platform https://github.com/ydvharish/interviewos-ai.git "$HOME/interviewos-ai"
cd "$HOME/interviewos-ai"
python3.12 -m venv "$HOME/.virtualenvs/interviewos"
"$HOME/.virtualenvs/interviewos/bin/python" -m pip install --no-cache-dir -r requirements.txt
mkdir -p "$HOME/.local/share/interviewos" "$HOME/.config/interviewos"
export INTERVIEWOS_SQLITE_JOURNAL=DELETE
```

3. Enable self-service username registration for this site in the private hosting settings. This explicit operator setting enables distinct local usernames and passwords on an HTTPS origin. A username cannot be an email address and cannot become a Google identity. No Google credentials, mail server or card is needed for these application accounts.

```bash
printf '%s\n' '{"INTERVIEWOS_PUBLIC_USERNAMES":"1"}' > "$HOME/.config/interviewos/settings.json"
chmod 600 "$HOME/.config/interviewos/settings.json"
```

4. Open **Web → Add a new web app → Manual configuration**, select the free username subdomain and the same Python version. In **Virtualenv**, enter the expanded path `/home/YOUR_USERNAME/.virtualenvs/interviewos`. Set the working directory and source code path to `/home/YOUR_USERNAME/interviewos-ai`.
5. Open the **WSGI configuration file** link in the Web tab. Replace the default template with the contents of `scripts/pythonanywhere_wsgi.py` and save it. The launcher serves the WSGI application directly; there is no second server or port to start. Keep the default configuration free of any static mapping that exposes the project, virtualenv or data directory. Browser-facing assets are served from the app's `web/` folder.
6. For the US system, the launcher derives `https://YOUR_USERNAME.pythonanywhere.com` from the account home. For the EU system, add APP_ORIGIN to the existing settings object, for example `{"INTERVIEWOS_PUBLIC_USERNAMES":"1","APP_ORIGIN":"https://YOUR_USERNAME.eu.pythonanywhere.com"}`. In either region, use the **actual domain displayed by the Web tab** if it differs. Set the settings file mode to 600.
7. Enable **Force HTTPS** in the Web tab where available, then **Reload**. Visit the HTTPS origin and `/api/health`. Check that `/api/auth/options` returns local_registration true and registration_identifier username. Register a test username, submit an interview answer, reload the app on the Web tab and sign in again. Confirm the earlier answer and report still appear in History. This is the deployment acceptance test. A green health route alone does not verify account persistence.

[Web app virtualenv setup](https://help.pythonanywhere.com/pages/VirtualEnvForWebsites/) · [Python version availability](https://help.pythonanywhere.com/pages/PythonVersions/)

## Self-service sign-in and features

* **Public username accounts** — with the opt-in above, anyone can register a 3–32 character username and password and keep a server-backed interview history. This signup collects no email address and cannot recover a forgotten password through email. Existing accounts can change their password when they know the current one. The server caps username registration attempts at eight per observed client IP and 100 service-wide per 24-hour window in addition to login throttles. Shared networks may share a cap. Browser-local guest practice remains available.
* **Public Google signup/sign-in** — supply your own Google web client in the private settings JSON using GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, with APP_ORIGIN set to the actual HTTPS site. Register the exact `https://YOUR_DOMAIN/api/auth/google/callback` URI with Google, reload the WSGI app, then sign in with an external test user. Keep any Google test-user limits in mind.
* **Cloud AI and speech** — the launcher defaults cloud AI off. Offline question-bank interviews require no keys. Enable optional providers only after arranging their consent, quota budgets and network access. Local Whisper and Ollama require a machine with appropriate disk and compute.

Never paste passwords or private settings into a public repository or a support log. If you later need browser-side PDF or vision assets, use the repository's asset installation guides and check account disk usage. The server's TXT/DOCX/PDF upload and report routes use the pinned Python requirements; they do not need the browser vision model.

## Browser vision and résumé assets

The source checkout does not include the complete browser runtime and models. After the matching release publishes its prebuilt archive, download [browser-assets.zip](https://ydvharish.github.io/interviewos-ai/downloads/browser-assets.zip) and [its SHA-256 checksum](https://ydvharish.github.io/interviewos-ai/downloads/browser-assets.zip.sha256). The ZIP paths are relative to `web/assets/`. In a Bash console:

```bash
mkdir -p "$HOME/interviewos-downloads"
cd "$HOME/interviewos-downloads"
curl --fail --location --proto '=https' -o browser-assets.zip https://ydvharish.github.io/interviewos-ai/downloads/browser-assets.zip
curl --fail --location --proto '=https' -o browser-assets.zip.sha256 https://ydvharish.github.io/interviewos-ai/downloads/browser-assets.zip.sha256
sha256sum -c browser-assets.zip.sha256
```

Continue only after checksum verification passes. If the download domain is blocked by the free outbound proxy, use a browser to download both files from those links, upload both through the hosting **Files** tab into the same downloads directory, and run the checksum command there. Check remaining hosting-account disk against the ZIP's uncompressed size before extraction. Both the archive and its extracted files count against your disk allowance while present.

```bash
unzip -l browser-assets.zip | tail -1
python3.12 -m zipfile -t browser-assets.zip
python3.12 -m zipfile -e browser-assets.zip "$HOME/interviewos-ai/web/assets"
```

Reload the site, open the device check and load a test résumé in browser-local practice to confirm these assets can be served. Once verified, remove the downloaded archive and checksum from your hosting downloads folder if you need to reclaim space. If the release asset URL returns 404, use the source installers in `scripts/` when their upstream registries are reachable.

## Updates and backups

Update the checked-out development branch, review the diff, reinstall changed requirements, copy any launcher changes and reload. The database is outside the checkout. Make a consistent backup before migrations. With the website disabled and all console writers closed, copy the database into a private location and download the backup through the Files tab. Do not commit it. Manually monitor storage and renewal dates. Re-run the saved-answer acceptance check after an update. A future multi-worker or high-volume deployment needs an appropriate database and a separately tested migration.
