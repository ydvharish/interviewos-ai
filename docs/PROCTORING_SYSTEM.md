# Practice monitoring and the five-warning rule

Candidates choose the monitoring settings before the interview. With monitoring disabled, the room accepts typed answers and records no proctoring events. Monitored practice provides feedback on browser and camera events. Strict practice adds a five-warning limit; this setting applies to mock interviews.

## Which events count?

| Observation | Monitored practice | Strict practice |
| --- | --- | --- |
| The interview tab becomes hidden | Eligible for one warning | Eligible for one warning |
| The candidate exits a fullscreen session they previously entered | Eligible for one warning | Eligible for one warning |
| The window loses focus for one second while the tab stays visible | Eligible for one warning | Eligible for one warning |
| Sustained head turn or downward tilt, absent face, multiple faces or visible phone | Eligible for one warning | Eligible for one warning |
| Head roll, sound or speech activity during a monitored quiet interval | Advisory | Advisory |
| A camera or microphone disconnects during the corresponding device operation | Device status or advisory | Device status or advisory |
| Camera or microphone access is unavailable | Block start or pause the room until both inputs are live | Same requirement |
| The candidate skips face calibration | Browser checks remain available | Browser checks remain available |

Entering fullscreen is optional. The room observes changes after entry. Switching tabs can trigger several browser events. The client groups linked visibility and fullscreen changes within 1.5 seconds. The session engine applies an eight-second cooldown. A confirmed phone can warn immediately after a different event. Repeat phone counts still have an eight-second cooldown. Returning to a tab alone doesn't count.

The room shows the warning count and identifies the event for warnings one through three. Warning four tells the candidate that the next countable event ends the interview. In strict practice only, at warning five, the session moves to `terminated`, preserves previously submitted answers and rejects new submissions. The interface opens the report and releases active media resources on room exit. Unanswered questions are identifiable in the report. Monitoring has no weight in the answer-quality score.

## What calibration measures

1. On the device-check screen, enable the camera to see a local preview. If the optional model assets are installed, look forward during automatic calibration or select **Calibrate head pose** in a comfortable position.
2. Seven consecutive frames with one stable face establish the neutral pose. The calibration restarts its sample window when an axis moves more than seven degrees from the first sample. After ten seconds without a stable sample, the candidate can retry or proceed with the interview.
3. During monitored practice, the detector looks for up to two faces. Smoothing reduces small changes between frames. An observation must persist for the duration below to produce one observation. A new observation window is required before the same condition can generate another observation.

| Calibrated camera observation | Continuous duration |
| --- | --- |
| Relative yaw exceeds 30 degrees | 2.2 seconds of sustained sideways head pose after smoothing |
| Relative pitch or roll exceeds 25 degrees | 4 seconds |
| No face detected | 5 seconds |
| More than one face detected | 3 seconds |
| A phone appears repeatedly in the object detector | Confirm across frames spanning at least 350 ms. Target a visible alert within 2 seconds once tracking is ready. |

A downward head tilt and a phone in frame are separate observations. Quiet-interval speech activity does not establish who spoke. Monitoring settings on older sessions retain their original warning policy.

Thresholds can be adjusted through the device module's `thresholds` option. Gaps between samples longer than 800 milliseconds reset the observation window. All angles refer to estimated head orientation. The model has no neck sensor. Lighting, camera placement and glasses can change its output.

## Accessibility and privacy

Candidates who need another tab, a communication aid or frequent breaks can choose standard practice or disable monitoring during setup. Typed answers require live camera and microphone access. Fullscreen and face calibration are optional. An accessible device check includes a written status message for each requested operation. A camera advisory should give the candidate an opportunity to adjust their setup if they wish.

Camera frames and model inference stay in the browser. The neutral pose and smoothed orientation remain in memory and are cleared on disposal. Session records contain an event identifier, type, time, duration when available, and whether the event counted. Cloud transcription has a separate audio-consent flow. The proctoring system doesn't record video, inspect other tabs, read clipboard contents or infer a person's intent.

## Event integrity and limitations

For account sessions, the API checks session ownership, session state and monitoring settings. The backend checks duplicate event IDs, applies the cooldown using server receipt time and updates the warning count and terminal state inside a transaction. Reusing the same event ID for a different event type is rejected. Device-only sessions use local IndexedDB transactions. Anyone who controls the device can alter local state.

Browser events can be missing during network interruption, OS suspension or permission changes. An ordinary website cannot block tab switching or detect activity on another device. Reports describe observable practice conditions. A human reviewer would need independent context for any high-stakes use.

The test suite covers head-angle math, sustained-event thresholds, observation gaps, duplicate warning events and five-warning termination. Chromium with synthetic camera and microphone inputs verified preview, recording and track cleanup. GitHub Actions downloaded the pinned model and SDK, detected zero faces in a blank frame in 857 ms and observed zero external runtime requests. Physical camera calibration and false-positive rates still require testing. See [CI evidence](https://github.com/ydvharish/interviewos-ai/actions/runs/49076741758/job/150962395731) and [camera and voice setup](DEVICES.md).
