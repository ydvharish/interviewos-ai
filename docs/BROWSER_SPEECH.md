# English dictation in the browser

When native on-device speech recognition is unavailable, the interview room can use Vosk to transcribe English on the candidate's device. The first use downloads a self-hosted JavaScript/WebAssembly bundle (about 5.5 MB) and a compressed US English model (about 40 MB). The availability check reads only a small manifest. The microphone starts after the model is ready and the candidate has granted microphone permission.

The recognizer runs in a browser worker. It receives mono input from Web Audio, emits replaceable partial text, and appends each finalized utterance. Finishing dictation stops the microphone and drains remaining audio. Cancellation discards pending recognition. The loaded model can be reused between questions and is released after 45 idle seconds. The host serves static assets. The dictation module contains no audio upload request.

For a local installation run:

```sh
python scripts/install_speech.py
python -m backend.app
```

The installer validates npm package integrity and the English model's pinned SHA-256, repacks the publisher's ZIP into the browser SDK's tar layout, and writes a manifest under `web/assets/speech/`. The SDK is `vosk-browser@0.0.8`. The model is `vosk-model-small-en-us-0.15`. Both use the Apache 2.0 license. Offline availability after installation depends on the browser's retained site storage. English accuracy varies with the speaker, ambient noise and terminology. On memory-constrained devices the model may fail to load. Typed answers remain available. [Browser SDK](https://www.npmjs.com/package/vosk-browser/v/0.0.8) · [Model publisher](https://alphacephei.com/vosk/models)

## Verification

```sh
node --test tests/local-speech.test.mjs
python scripts/test_local_speech_browser.py --browser google-chrome
```

The Node test uses fixtures to exercise lazy loading, finalization ordering, cancellation and resource cleanup. The browser test requires installed assets and an actual Chromium executable. It feeds the Vosk project's versioned public WAV file to Chromium's fake microphone, then checks the transcript for the expected spoken sequence and verifies the tracks have ended. It prints the observed text and elapsed time in `LOCAL_BROWSER_ASR_RESULT`. A successful short English fixture checks the recognition path. It does not measure transcription accuracy on interviews or other languages. [Vosk speech fixture](https://github.com/alphacep/vosk-api/blob/v0.3.45/python/example/test.wav)
