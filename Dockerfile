FROM node:22-bookworm-slim AS node-runtime
FROM python:3.13-slim AS speech-assets
COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
WORKDIR /build
COPY scripts/install_speech.py scripts/package_speech_worker.cjs scripts/
ARG INSTALL_SPEECH=1
RUN mkdir -p web/assets/speech && if [ "$INSTALL_SPEECH" = "1" ]; then python scripts/install_speech.py; fi

FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOST=0.0.0.0 PORT=8000 DATA_DIR=/data
COPY requirements.txt requirements.lock ./
RUN pip install --disable-pip-version-check --no-cache-dir -c requirements.lock -r requirements.txt
COPY backend/ backend/
COPY web/ web/
COPY scripts/ scripts/
RUN python scripts/install_resume_assets.py && python scripts/install_vad.py
COPY --from=speech-assets /build/web/assets/speech/ web/assets/speech/
ARG INSTALL_VISION=1
RUN if [ "$INSTALL_VISION" = "1" ]; then python scripts/install_vision.py; fi
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid app app && mkdir -p /data && chown app:app /data
USER app
EXPOSE 8000
CMD ["python","-m","backend.app"]
