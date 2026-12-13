FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOST=0.0.0.0 PORT=8000 DATA_DIR=/data
COPY requirements.txt requirements.lock ./
RUN pip install --disable-pip-version-check --no-cache-dir -c requirements.lock -r requirements.txt
COPY backend/ backend/
COPY web/ web/
COPY scripts/ scripts/
RUN python scripts/install_resume_assets.py && python scripts/install_vad.py
ARG INSTALL_SPEECH=1
RUN if [ "$INSTALL_SPEECH" = "1" ]; then python scripts/install_speech.py; fi
ARG INSTALL_VISION=1
RUN if [ "$INSTALL_VISION" = "1" ]; then python scripts/install_vision.py; fi
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid app app && mkdir -p /data && chown app:app /data
USER app
EXPOSE 8000
CMD ["python","-m","backend.app"]
