# Local speech release smoke

This optional check runs the application's actual `backend.local_stt.transcribe` adapter on one synthetic English sentence. It uses an English eSpeak voice, converts its output to mono 16 kHz 16-bit PCM WAV with FFmpeg, and transcribes on CPU with Faster-Whisper. It uses no candidate data, microphone or cloud inference. Run it for an explicit release verification on a public Linux runner with network access to the public model and package repositories.

## Run

Use Python 3.11 or 3.12 and a fresh virtual environment. On an Ubuntu runner, execute the following from the repository root.

```sh
sudo apt-get update
sudo apt-get install -y espeak-ng ffmpeg
python -m pip install --only-binary=:all: faster-whisper==1.2.1
python -m scripts.benchmark_stt --output stt-smoke.json
```

The script downloads four CTranslate2 inference files from Systran's public `faster-whisper-tiny.en` release at commit `0d3d19a32d3338f10357c0889762bd8d64bbdeba`. The upstream model card lists MIT. Model files occupy about 78 MB; Python wheels and model runtime need additional disk space and memory. Use a CPU runner with at least two available cores and allow a 12-minute job budget for installation and downloads. The benchmark subprocess itself has a 240-second wall timeout and caps generated audio at 15 seconds. Hugging Face Hub's model cache survives until the runner or its cache is removed. The adapter loads only the downloaded local directory.

## Interpret the artifact

`stt-smoke.json` contains the reference sentence, actual transcript, edit count, normalized word error rate, audio duration and bytes, model size, dependency versions, and cold adapter duration. The real-time factor divides cold adapter duration by clip duration; it includes model initialization. Model fetch time is reported separately and depends on cache availability. The process exits nonzero on an empty transcript, wrong adapter, word error rate above 0.65 or an execution failure. Word error rate is the word-level edit distance divided by the reference word count, after lowercasing and removing punctuation.

This single fixed synthesized sentence verifies the integration path. It does not estimate accuracy on human speech, multiple accents, noisy rooms or technical vocabulary. Retain the generated JSON as a release artifact to report actual measurements. A failure artifact has an error and no invented measurements.

[Model card and license](https://huggingface.co/Systran/faster-whisper-tiny.en) · [Pinned model revision](https://huggingface.co/Systran/faster-whisper-tiny.en/commit/0d3d19a32d3338f10357c0889762bd8d64bbdeba) · [Faster-Whisper release](https://pypi.org/project/faster-whisper/1.2.1/)
