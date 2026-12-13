# WSGI deployment

The loopback command `python -m backend.app` starts a local practice server. The same application exposes a PEP 3333 callable for a maintained WSGI server. Choose a single application process with multiple worker threads and a persistent local SQLite volume. Do not place a SQLite database on a shared network filesystem.

Install requirements plus a WSGI server from your approved Python package registry. For example, launch Waitress inside your deployment environment with:

```sh
python -m pip install -r requirements.txt waitress
waitress-serve --listen=127.0.0.1:8000 --threads=8 --max-request-body-size=8404992 backend.wsgi:application
```

Set `APP_ORIGIN` to the external HTTPS origin and forward the original Host header through the TLS reverse proxy. Disable request-body and query-string logging, configure a request size ceiling, and allow sufficient time for a bounded AI request. Protect the persistent data directory with operating-system access controls, backups and a defined retention schedule. Do not expose the Ollama service independently.

The WSGI test calls the actual registration and authenticated session endpoints through PEP 3333. Live Waitress, reverse-proxy and public TLS deployment require a host, network access, and the operator's approved configuration.

[Python http.server scope](https://docs.python.org/3/library/http.server.html) · [Waitress documentation](https://docs.pylonsproject.org/projects/waitress/en/stable/)
