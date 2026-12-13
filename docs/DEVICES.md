# Camera, voice and practice rules

Camera and microphone access starts after an explicit user action on HTTPS or localhost. Candidates can complete a text interview with both devices disabled. A strict practice room can observe a hidden tab or the exit from an active fullscreen session. Browsers allow the user to switch tabs and exit fullscreen. The client never reads the clipboard.

## Local face tracking

From the repository root, run `python scripts/install_vision.py` once with internet access. The script fetches MediaPipe Tasks Vision 0.10.22-rc.20250304 from npm, checks its SHA-512 against the version's registry integrity, then checks Google's version 1 model against SHA-256 `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff`. The browser loads the matched JavaScript, WASM and model from the application's own `/assets/vision/` directory. Local model setup is optional for text, voice, fullscreen and camera preview. Supply the installed directory to the static server or include it in the application image.

Enable the camera, look forward and calibrate. Seven consecutive frames with one stable face establish the neutral head position. The detector requests up to two faces. It outputs head transformations from a per-device video stream. An exponential filter smooths rotations relative to neutral. Defaults trigger advice after continuous relative yaw over 30°, pitch/roll over 25° for four seconds, no face for five seconds, or multiple faces for three seconds. A capture gap resets the duration. Detection and tracking confidence thresholds are 0.65. The numerical thresholds support experimentation only. An angle or face count does not establish why a person moved or who is present.

Frames run sequentially in a local worker when supported. The sample interval increases on slow devices. A throttled local main-thread path handles worker initialization failures. Trackers release their resources on exit. No frame, image, face landmark, neutral pose or biometric template is uploaded or stored. Only event type, duration and event identifier are available to the session event handler. Permission denial, device loss, camera signals and window blur are advisory. Strict practice warnings use objective browser events and the server controls the count.

The SDK installer copies notices from the npm package. Review component model cards and applicable terms before redistributing assets. The SDK is distributed under Apache-2.0. The linked model cards state Apache-2.0 for FaceMesh V2 and Blendshape V2. The installer downloads the model from the publisher onto the operator's machine. [Google Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js) · [FaceMesh model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf) · [Blendshape model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20Blendshape%20V2.pdf)

## Voice

The speaker chooses a local OS voice. When the system offers no suitable local voice, read the displayed question. Dictation produces editable final phrases and defaults to on-device processing. A compatible engine and installed language pack are required. The caller must request separate consent to enable a browser's remote speech service. Browser speech recognition support, installed languages and mixed-language accuracy vary by device. [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [On-device speech](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally) · [Local speech voices](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService)

The recorder selects Opus/WebM, Opus/Ogg or MP4 using browser capability checks. It requests echo cancellation and noise suppression, runs for up to 90 seconds and keeps at most 3.5 MB in memory. Passing the recording to `prepareTranscription` converts it to 16 kHz mono PCM WAV, roughly 32 KB/sec plus a header. This bounds upload size and lets the server validate the duration before spending ASR seconds. Capture, conversion and playback are separate actions. Recording never sends audio by itself. Discard the in-memory audio when the room closes. Replay, edit or type the answer if transcription fails.

## Verification

Run `node --test tests/devices.test.mjs` with Node 22.7+ or 24. This checks rotation math, sustained thresholds, cooldowns, cleanup, speech-service consent, editable dictation callbacks and encoding without access to personal hardware.

Run `python scripts/test_devices_browser.py <path-to-chromium>` for an isolated browser smoke test with Chromium's synthetic camera and microphone. It exercises permission, preview, mic level analysis, compressed recording, WAV conversion and stopping all tracks.

If the browser cannot reach the local HTTP fixture, set `INTERVIEWOS_PLAYWRIGHT` to the installed Playwright package path; the same command then serves the project's local fixture files directly into an isolated Chromium page. This variant passed here with synthetic camera and microphone inputs. A 1.2-second recording produced a 38,444-byte mono PCM WAV and the camera track ended on disposal. This measures the local capture path only.

Manual acceptance on a real device should cover one-face calibration, a second face briefly entering, poor lighting, natural head motion, unplugging a device, Firefox/Safari compatibility, local voice selection and transcription in English, Hindi and mixed speech. Head pose estimates are experimental. The browser cannot establish that client-generated monitoring events are genuine.
