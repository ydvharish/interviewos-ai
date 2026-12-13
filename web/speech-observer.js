// A VAD decision reports the presence of speech and cannot identify its source or speaker count.
let model;
const installedWorklets = new WeakMap();

export async function loadSpeechModel() {
  if (!model) {
    model = import("./assets/vad/lib/embedded.js").then(async sdk => ({
      Detector:await sdk.default(), mode:sdk.VADMode.AGGRESSIVE, voice:sdk.VADEvent.VOICE,
    })).catch(error => { model = undefined; throw error; });
  }
  return model;
}

export class SustainedSpeechGate {
  constructor() { this.reset(); }
  reset() { this.labels = []; this.emitted = false; this.silent = 0; }
  sample(voice) {
    this.silent = voice ? 0 : this.silent + 1;
    if (this.silent >= 30) { this.reset(); return null; }
    this.labels.push(voice ? 1 : 0);
    if (this.labels.length > 30) this.labels.shift();
    if (this.emitted || !voice || this.labels.length < 30) return null;
    if (this.labels.reduce((sum, value) => sum + value, 0) < 23) return null;
    this.emitted = true;
    return {kind:"speech_during_quiet_interval", duration_ms:900, advisory:true};
  }
}

export async function startSpeechObserver(stream, {context, isQuietInterval, onAdvisory, onStatus = () => {}}) {
  if (!stream?.getAudioTracks().some(track => track.readyState === "live")) throw Error("No live microphone is available.");
  if (typeof isQuietInterval !== "function" || typeof onAdvisory !== "function") throw Error("Quiet-interval callbacks are required.");
  const ownsContext = !context;
  const audio = context || new AudioContext();
  let source, tap, node, detector, timer, active = false, stopped = false, epoch = 0;
  const gate = new SustainedSpeechGate();
  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    if (node) { node.port.onmessage = null; node.port.close(); }
    source?.disconnect();
    node?.disconnect();
    tap?.disconnect();
    detector?.destroy();
    detector = null;
    if (ownsContext) void audio.close().catch(() => {});
  }
  try {
    if (!audio.audioWorklet || !globalThis.AudioWorkletNode || audio.sampleRate < 16000) {
      throw Error("Speech observation needs AudioWorklet and a microphone rate of at least 16 kHz.");
    }
    const {Detector, mode, voice} = await loadSpeechModel();
    let ready = installedWorklets.get(audio);
    if (!ready) {
      ready = audio.audioWorklet.addModule(new URL("./speech-frames.js", import.meta.url))
        .catch(error => { installedWorklets.delete(audio); throw error; });
      installedWorklets.set(audio, ready);
    }
    await ready;
    if (audio.state === "closed") throw Error("Microphone monitoring stopped.");
    source = audio.createMediaStreamSource(stream);
    node = new AudioWorkletNode(audio, "interviewos-speech-frames", {channelCount:1, channelCountMode:"explicit"});
    tap = audio.createGain();
    tap.gain.value = 0;
    source.connect(node).connect(tap).connect(audio.destination);
    if (audio.state === "suspended") await audio.resume();
    const quietNow = () => audio.state === "running" && !globalThis.document?.hidden &&
      !globalThis.speechSynthesis?.speaking && !globalThis.speechSynthesis?.pending && isQuietInterval();
    function update() {
      const quiet = Boolean(quietNow());
      if (quiet === active) return;
      active = quiet;
      epoch++;
      detector?.destroy();
      detector = quiet ? new Detector(mode, 16000) : null;
      gate.reset();
      node.port.postMessage({epoch:quiet ? epoch : 0});
    }
    node.port.onmessage = ({data}) => {
      if (stopped) return;
      update();
      if (!active || data.epoch !== epoch || audio.currentTime - data.time > 0.25) return;
      const result = detector.processFrame(data.frame);
      if (result < 0) {
        stop(); onStatus("Speech classification stopped. Other interview controls remain available."); return;
      }
      const event = gate.sample(result === voice);
      if (event) Promise.resolve(onAdvisory(event)).catch(() => onStatus("The speech advisory could not be saved."));
    };
    update();
    timer = setInterval(update, 100);
    return {stop};
  } catch (error) {
    stop();
    throw error;
  }
}
