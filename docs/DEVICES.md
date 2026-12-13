# Camera, voice and practice rules

Choose monitoring during setup and grant device permissions in your browser. A camera preview can work even when the detection models are missing. The interview room reports separate states for the camera, face tracking and phone detection. Every interview requires live camera and microphone access, including typed and device-only practice. If either input becomes unavailable, the room pauses and keeps the current draft.

## Install the camera models

Run `python scripts/install_vision.py` from the repository root on a machine with internet access. Serve the resulting `web/assets/vision/` directory alongside the application. The installer downloads the pinned MediaPipe Tasks Vision SDK and WASM from npm and the two models from Google. It checks the package integrity and each model's SHA-256 before copying the files. The browser subsequently loads every vision asset from the application's own origin.

| Model | Version and purpose | Expected SHA-256 |
| --- | --- | --- |
| MediaPipe Face Landmarker | Float16, version 1, face count and head rotation | `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff` |
| EfficientDet-Lite0 | Int8, version 1, COCO cell-phone classification | `0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb` |

The SDK is pinned to `0.10.22-rc.20250304`. The installer includes the notices supplied with its npm package. Review the applicable model terms before redistributing model binaries. [Google Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js) · [Google Object Detector](https://developers.google.com/edge/mediapipe/solutions/vision/object_detector) · [EfficientDet-Lite0 model files and checksums](https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0)

## Calibrate and monitor

Select **Enable camera**, face forward comfortably and keep still for about a second. Enabling monitoring starts calibration automatically once a camera preview exists. Seven consecutive stable samples establish the neutral head position. The manual calibration action can establish a fresh baseline after moving the device. If there is no stable face within ten seconds, the room reports that it is waiting. Face-count events can still be observed, and head direction becomes available when a stable baseline is acquired.

| Observation | Detector rule | Sustained time |
| --- | --- | --- |
| Head turned sideways | Relative yaw exceeds 30 degrees | 4 seconds |
| Head tilted down | Downward pitch exceeds 25 degrees from baseline | 4 seconds |
| Other head rotation | Upward pitch or roll exceeds 25 degrees | 4 seconds |
| Face out of view | Detector returns zero faces | 5 seconds |
| More than one face | Detector returns two faces | 3 seconds |
| Visible phone | EfficientDet repeatedly classifies a cell phone at confidence 0.45 or higher | 2 seconds |

Phone classification runs at most about twice per second. Turning or looking down never supplies phone evidence. A device outside the camera's view cannot be detected. Classification errors are possible with small objects, dim lighting and occlusion. The classifier missed an isolated iPhone product photograph at multiple scales. All thresholds are experimental. A single continuous observation produces one event, and gaps in sampling reset its duration.

The room shows model-loading and calibration progress. If the phone model is unavailable, face monitoring can continue. If face tracking fails, the candidate can retry calibration or continue with a preview and text. A frozen feed is reported separately from a detector result showing no face. Pausing monitoring stops event collection. Leaving the room releases the camera and its processing resources.

Processing takes place on-device, in a worker where supported. No images, video, landmarks, neutral pose or biometric template are uploaded. A session can record an observation's type, time and duration. Rules for counted warnings, deduplication, termination and device-only practice are described in the [practice monitoring policy](PROCTORING_SYSTEM.md).

## Voice

The speaker chooses a local OS voice. When the system offers no suitable local voice, read the displayed question. Dictation produces editable final phrases and defaults to on-device processing. A compatible engine and installed language pack are required. The caller must request separate consent to enable a browser's remote speech service. Browser speech recognition support, installed languages and mixed-language accuracy vary by device. [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [On-device speech](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/processLocally) · [Local speech voices](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService)

The recorder selects Opus/WebM, Opus/Ogg or MP4 using browser capability checks. It requests echo cancellation and noise suppression, runs for up to 90 seconds and keeps at most 3.5 MB in memory. Passing the recording to `prepareTranscription` converts it to 16 kHz mono PCM WAV, roughly 32 KB/sec plus a header. This bounds upload size and lets the server validate the duration before spending ASR seconds. Capture, conversion and playback are separate actions. Recording never sends audio by itself. Discard the in-memory audio when the room closes. Replay, edit or type the answer if transcription fails.

## Verification

Run `node --test tests/devices.test.mjs` with Node 22.7+ or 24. This checks rotation math, sustained thresholds, cooldowns, cleanup, speech-service consent, editable dictation callbacks and encoding without access to personal hardware.

Run `python scripts/test_devices_browser.py <path-to-chromium>` for an isolated browser smoke test with Chromium's synthetic camera and microphone. It exercises permission, preview, mic level analysis, compressed recording, WAV conversion and stopping all tracks.

If the browser cannot reach the local HTTP fixture, set `INTERVIEWOS_PLAYWRIGHT` to the installed Playwright package path; the same command then serves the project's local fixture files directly into an isolated Chromium page. This variant passed here with synthetic camera and microphone inputs. A 1.2-second recording produced a 38,444-byte mono PCM WAV and the camera track ended on disposal. This measures the local capture path only.

Manual acceptance on a real device should cover one-face calibration, a second face briefly entering, poor lighting, natural head motion, unplugging a device, Firefox/Safari compatibility, local voice selection and transcription in English, Hindi and mixed speech. Head pose estimates are experimental. The browser cannot establish that client-generated monitoring events are genuine.
