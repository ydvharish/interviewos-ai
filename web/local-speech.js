// English dictation using a self-hosted Vosk worker. Audio frames never leave the browser.
const asset = name => new URL('./assets/speech/' + name, import.meta.url).href;
let runtimePromise, modelPromise, warmModel, idleTimer;
let users = 0;

export async function englishSpeechAvailable() {
  if (!globalThis.WebAssembly || !globalThis.Worker || !navigator.mediaDevices?.getUserMedia ||
      !(globalThis.AudioContext || globalThis.webkitAudioContext)) return false;
  try {
    const response = await fetch(asset('manifest.json'), {credentials:'omit', signal:AbortSignal.timeout(5000)});
    if (!response.ok || response.redirected) return false;
    const manifest = await response.json();
    return manifest.sdk_version === '0.0.8' && manifest.model === 'vosk-model-small-en-us-0.15';
  } catch { return false; }
}

function loadRuntime() {
  if (!runtimePromise) runtimePromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = asset('vosk.js');
    script.async = true;
    const timer = setTimeout(() => finish(new Error('Speech runtime download timed out.')), 60000);
    function finish(error) {
      clearTimeout(timer);
      script.onload = script.onerror = null;
      script.remove();
      if (error) reject(error); else resolve(globalThis.Vosk);
    }
    script.onload = () => finish(globalThis.Vosk?.Model ? null : new Error('Speech runtime unavailable.'));
    script.onerror = () => finish(new Error('Could not load the local speech runtime.'));
    document.head.append(script);
  }).catch(error => { runtimePromise = undefined; throw error; });
  return runtimePromise;
}

function idleRelease() {
  clearTimeout(idleTimer);
  if (!users && warmModel) idleTimer = setTimeout(() => {
    if (!users && warmModel) {
      warmModel.terminate();
      warmModel = modelPromise = undefined;
    }
  }, 45000);
}

async function getModel() {
  if (!modelPromise) modelPromise = loadRuntime().then(Vosk => new Promise((resolve, reject) => {
    const model = new Vosk.Model(asset('english-0.15.tar.gz'), -1);
    let settled = false;
    const timer = setTimeout(() => ready(false), 120000);
    function ready(ok,detail) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) {
        warmModel = model;
        idleRelease();
        resolve(model);
      } else {
        model.terminate();
        reject(new Error('English speech model could not load. '+(typeof detail==='string' ? detail.slice(0,340) : 'Check the download and device memory.')));
      }
    }
    model.on('load', message => ready(message.result));
    model.on('error', message => ready(false,message.error || message.message));
  })).catch(error => { modelPromise = undefined; throw error; });
  return modelPromise;
}

/** Start from a candidate-authorized voice action. finish drains trailing speech; stop cancels immediately. */
export async function startEnglishSpeech({onText, onStatus=()=>{}, onError=()=>{}, deviceId, signal}={}) {
  if (typeof onText !== 'function') throw new Error('A transcript listener is required.');
  if (signal?.aborted) throw new DOMException('Dictation cancelled.', 'AbortError');
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio || !navigator.mediaDevices?.getUserMedia) throw new Error('Local dictation needs microphone access and Web Audio.');
  const context = new Audio({sampleRate:16000});
  let stopped = false, draining = false, stream, source, processor, sink, recognizer, barrier, model;
  let drainTimer, resolveDrain, finishPromise, rejectStart;
  const cancelled = new Promise((_,reject) => { rejectStart = reject; });
  users++;
  clearTimeout(idleTimer);

  function stopInput() {
    if (processor) processor.onaudioprocess = null;
    for (const node of [source,processor,sink]) node?.disconnect();
    if (stream) { for (const track of stream.getTracks()) track.stop(); stream = null; }
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    stopInput();
    clearTimeout(drainTimer);
    signal?.removeEventListener('abort', abort);
    recognizer?.remove();
    barrier?.remove();
    if (context.state !== 'closed') context.close().catch(()=>{});
    users--;
    idleRelease();
    resolveDrain?.();
  }
  function abort() {
    rejectStart(new DOMException('Dictation cancelled.', 'AbortError'));
    stop();
  }
  function fail(error) {
    if (stopped) return;
    stop();
    onError(error instanceof Error ? error : new Error('English dictation stopped unexpectedly.'));
  }
  function finish() {
    if (stopped) return Promise.resolve();
    if (finishPromise) return finishPromise;
    draining = true;
    stopInput();
    finishPromise = new Promise(resolve => { resolveDrain = resolve; });
    try {
      recognizer.retrieveFinalResult();
      // The SDK uses "result" for both an utterance boundary and a final flush. A second
      // recognizer on the same FIFO worker acknowledges everything before its silent frame.
      barrier = new model.KaldiRecognizer(context.sampleRate);
      barrier.on('result',stop);
      barrier.on('partialresult',stop);
      barrier.on('error',() => fail(new Error('Could not finish the speech transcript.')));
      barrier.acceptWaveform(context.createBuffer(1,2048,context.sampleRate));
      barrier.retrieveFinalResult();
      drainTimer = setTimeout(() => fail(new Error('Speech processing timed out. Review the saved transcript.')), 6500);
    } catch (error) { fail(error); }
    return finishPromise;
  }
  signal?.addEventListener('abort',abort,{once:true});
  try {
    const startup = (async () => {
      await context.resume();
      if (stopped) return;
      onStatus('Preparing English dictation. First use downloads the speech model to this device.');
      model = await getModel();
      if (stopped) return;
      const audio = {channelCount:1, echoCancellation:true, noiseSuppression:true, autoGainControl:true};
      if (deviceId) audio.deviceId={exact:deviceId};
      const acquired = await navigator.mediaDevices.getUserMedia({audio,video:false});
      if (stopped) { acquired.getTracks().forEach(t=>t.stop()); return; }
      stream = acquired;
      recognizer = new model.KaldiRecognizer(context.sampleRate);
      let lastPartial = '';
      recognizer.on('result', ({result}) => {
        if (stopped) return;
        if (result?.text?.trim()) onText(result.text.trim(),true);
        else if (lastPartial && !draining) onText('',false);
        lastPartial = '';
      });
      recognizer.on('partialresult', ({result}) => {
        const next = result?.partial?.trim() || '';
        // Repeated hypotheses during silence must not restart the hands-free pause timer.
        if (!stopped && !draining && next !== lastPartial) { lastPartial = next; onText(next,false); }
      });
      recognizer.on('error', () => fail(new Error('Local speech recognition failed.')));
      stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (!stopped && !draining) fail(new Error('The microphone disconnected.'));
      }, {once:true});
      source = context.createMediaStreamSource(stream);
      processor = context.createScriptProcessor(4096,1,1);
      sink = context.createGain();
      sink.gain.value = 0;
      processor.onaudioprocess = event => {
        if (stopped || draining) return;
        try { recognizer.acceptWaveform(event.inputBuffer); } catch (error) { fail(error); }
      };
      source.connect(processor); processor.connect(sink); sink.connect(context.destination);
      onStatus('Listening in English on this device.');
    })();
    await Promise.race([startup,cancelled]);
    if (stopped) throw new DOMException('Dictation cancelled.', 'AbortError');
    return {stop,finish};
  } catch (error) { stop(); throw error; }
}
