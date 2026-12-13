# Hands-free answers and quiet-interval audio

Hands-free mode listens to one answer at a time after the user enables it. The controller requests on-device recognition by default. On browsers with on-device language packs, the selected interview language must already be available. The optional English model supports local recognition after its first download. Browser speech services can require an internet connection and can send audio to the browser vendor, so the caller must obtain separate consent before enabling that option.

The editable answer shows finalized phrases plus provisional words while listening. After the configured pause, the controller stops capture and waits for final results before delivering the answer to the usual persistence and synchronization workflow. A paused recognizer can restart without losing already finalized phrases. A question time limit also stops capture. Empty audio keeps the current question open. If the recognizer cannot finalize the last words, the draft stays available for manual review. Moving to a different question, starting playback or switching to typing cancels the current recognition callbacks.

The silence setting ranges from 0.8 to 10 seconds and defaults to 2.5 seconds. The maximum spoken-answer time ranges from 5 seconds to 5 minutes and defaults to 90 seconds. A short finalization grace period can follow either limit. Only one answer is handed off for submission per controller run.

## Quiet-interval observations

Background audio monitoring requires a separate microphone action. The application suppresses it during candidate answers, reading or interview playback, when the page is hidden, while audio is suspended, and outside an explicitly eligible quiet interval. The Web Audio analyser samples a short local buffer. Only the event type, duration and event ID leave the monitor.

A sustained sound-level increase can generate an advisory after two seconds of eligible sound. When enabled, the same microphone stream and audio context also feed the local speech activity observer. Both signals share a cooldown and require a quiet recovery before another incident. Nearby conversation, a television and environmental audio can all affect the observations. Neither signal identifies a speaker or establishes cheating.

## Tests

```sh
node --test tests/handsfree.test.mjs
node scripts/test_handsfree_browser.mjs
```

The Node tests simulate recognition timing, late finals, interruptions, restarts, local fallback and cancellation. The browser test injects a synthetic 440 Hz tone into a real Chromium Web Audio pipeline, checks suppression while answering, tests a quiet-interval advisory and verifies track release. Neither test measures recognition accuracy on a physical microphone.

Browser API references are available from [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) and [MDN AnalyserNode](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getFloatTimeDomainData).
