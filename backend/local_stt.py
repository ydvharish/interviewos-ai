"""Opt-in local transcription for an operator-installed Faster-Whisper model."""
import io
import os
import threading
import wave
from pathlib import Path

from .auth import ApiError


_LOCK = threading.Lock()
_model = None
_model_path = None


def transcribe(audio):
    global _model, _model_path
    if not isinstance(audio, bytes) or not 44 <= len(audio) <= 4_000_000:
        raise ApiError(422, "Record a WAV clip under 4 MB.")
    try:
        with wave.open(io.BytesIO(audio)) as f:
            rate, frames = f.getframerate(), f.getnframes()
            if (f.getsampwidth() != 2 or f.getnchannels() != 1 or not 8000 <= rate <= 48000
                    or not 0 < frames <= rate * 120 or len(f.readframes(frames)) != frames * 2):
                raise ApiError(422, "Use mono, 16-bit PCM WAV audio up to 120 seconds.")
    except (wave.Error, EOFError):
        raise ApiError(422, "Invalid WAV recording.")
    path = os.getenv("LOCAL_WHISPER_MODEL_PATH", "")
    if not path or not Path(path).is_dir():
        raise ApiError(503, "Local transcription needs an installed model. You can type your answer.")
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise ApiError(503, "The optional faster-whisper package is unavailable.")
    if not _LOCK.acquire(blocking=False):
        raise ApiError(429, "Local transcription is busy. Retry or type your answer.")
    try:
        if _model is None or path != _model_path:
            _model = WhisperModel(path, device="cpu", compute_type="int8", local_files_only=True)
            _model_path = path
        segments, _ = _model.transcribe(io.BytesIO(audio), beam_size=1, vad_filter=True)
        return {"text": " ".join(s.text.strip() for s in segments).strip()[:16000], "source":"faster-whisper"}
    except (ValueError, RuntimeError, OSError):
        raise ApiError(503, "Local transcription could not finish. You can type your answer.")
    finally:
        _LOCK.release()
