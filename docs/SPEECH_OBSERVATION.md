# Quiet-interval speech observation

The optional microphone observer runs WebRTC's voice activity detector in the browser. It can distinguish voice-like frames from some types of background sound. A detected interval has an unknown source. A candidate speaking aloud, a TV, music and another person can all affect the result. The detector cannot identify speakers or determine how many people are speaking.

The app reuses the microphone stream opened for the consented acoustic check. It processes a quiet interval only while the tab is visible, the audio context is running, and candidate or interviewer speech is suppressed by the calling controls. The local worklet converts audio to 30 ms frames at 16 kHz. At least 23 positive frames in a 30-frame window are required to emit a speech advisory. Repeated positives from the same burst stay grouped. The emitted record contains only a signal kind, duration and advisory status. The model receives no identity, transcript or image. Audio is held briefly in memory for inference. The observer never uploads recordings, opens another microphone, creates a local file, or changes the practice score or warning count.

## Build and verify

Run these commands at the project root.

```sh
python scripts/install_vad.py
node --test tests/speech-observer.test.mjs
node scripts/test_speech_vad.mjs
```

With Playwright Chromium installed, append `--browser` to the smoke command to exercise the actual AudioWorklet, application-origin asset loading, quiet toggle, metadata-only event and shared track cleanup.

The installer downloads `@ozymandiasthegreat/vad@2.0.7` from the npm registry and verifies the archive against the version's SHA-512 integrity value before copying the permitted runtime files to `web/assets/vad`. The installed folder retains the upstream license, authors and patents notices. Serve this directory from the app's own origin. No third-party CDN is contacted at interview time.

The smoke script exercises the installed classifier on digital silence and synthetic voiced syllables. The unit tests check resampling, minimum duration, advisory-only output and recovery. These checks do not estimate sensitivity or false-positive rates on real microphones. A missing VAD asset, disabled WASM, unavailable worklet, or denied microphone permission makes speech classification unavailable.

[WebRTC-based libfvad](https://github.com/dpirch/libfvad) · [Browser WASM wrapper](https://github.com/OzymandiasTheGreat/libfvad-wasm) · [Pinned npm release](https://www.npmjs.com/package/@ozymandiasthegreat/vad/v/2.0.7)
