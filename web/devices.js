import {delta, orientation, PoseMonitor} from './pose.js';
import {loadLocalDetector} from './vision-runtime.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
const speechAPI = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const media = () => {
  if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera and microphone need HTTPS or localhost in a supported browser. Typing is available.');
  return navigator.mediaDevices;
};
const micConstraints = id => ({audio:{echoCancellation:true, noiseSuppression:true,
  ...(id ? {deviceId:{exact:id}} : {})}, video:false});
const identifier = () => crypto.randomUUID();
const cameraAdvice = {
  face_absent:'Camera advisory: your face has been out of view. Reposition if comfortable.',
  multiple_faces:'Camera advisory: more than one face has been in view.',
  head_pose:'Camera advisory: your head position changed from calibration. Adjust if comfortable.'
};

export async function prepareTranscription(recording) {
  // The server validates PCM duration and channel count before reserving ASR
  // seconds. Decode the bounded browser recording and bake a 16 kHz mono file.
  if (!recording.size || recording.size>3500000) throw Error('Select a shorter recording.');
  const Audio=globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Audio || !globalThis.OfflineAudioContext) throw Error('Audio conversion is unavailable. Use live dictation or type.');
  const context=new Audio();
  let buffer;
  try { buffer=await context.decodeAudioData(await recording.arrayBuffer()); }
  finally { await context.close(); }
  if(!buffer.duration || buffer.duration > 92) throw Error('The recording exceeds the transcription limit.');
  const mixer=new OfflineAudioContext(1, Math.ceil(buffer.duration*16000),16000);
  const source=mixer.createBufferSource();source.buffer=buffer;source.connect(mixer.destination);source.start();
  const samples=(await mixer.startRendering()).getChannelData(0);
  return encodeWav(samples);
}

export function encodeWav(samples) {
  const bytes=new ArrayBuffer(44+samples.length*2), view=new DataView(bytes);
  for (const [offset,text] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']]) {
    for (let i=0;i<text.length;i++) view.setUint8(offset+i,text.charCodeAt(i));
  }
  view.setUint32(4,36+samples.length*2,true); view.setUint32(16,16,true);
  view.setUint16(20,1,true); view.setUint16(22,1,true); view.setUint32(24,16000,true);
  view.setUint32(28,32000,true); view.setUint16(32,2,true);view.setUint16(34,16,true);
  view.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++) {
    const s=Math.max(-1,Math.min(1,samples[i]));
    view.setInt16(44+i*2,Math.round(s*(s<0?32768:32767)),true);
  }
  return new Blob([bytes],{type:'audio/wav'});
}

export class InterviewDevices {
  constructor({onStatus=()=>{}, onEvent=()=>{}, onTranscript=()=>{}, onLevel=()=>{}, thresholds={}}={}) {
    Object.assign(this, {onStatus,onEvent,onTranscript,onLevel});
    this.monitor = new PoseMonitor(thresholds);
    this.version = 0;
    this.cameraVersion = 0;
    this.voiceVersion = 0;
    this.stopCallbacks = [];
    this.lastIncident = -Infinity;
    this.micStreams = new Set();
  }
  capabilities() {
    return {
      camera:!!navigator.mediaDevices?.getUserMedia, microphone:!!navigator.mediaDevices?.getUserMedia,
      fullscreen:!!document.fullscreenEnabled, speechRecognition:!!speechAPI(),
      tts:!!globalThis.speechSynthesis, online:navigator.onLine
    };
  }
  status(message) { this.onStatus(message); }
  emit(kind, advisory=true, duration_ms=0) {
    if (!this.monitoring) return;
    Promise.resolve(this.onEvent(kind, identifier(), {duration_ms, advisory})).catch(()=>
      this.status('An interview event could not be saved. Check your connection.'));
  }
  async startCamera(video) {
    if (!video) throw Error('Camera preview is missing.');
    this.stopCamera();
    const revision = this.cameraVersion;
    const stream = await media().getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:12,max:20}},audio:false});
    if (revision !== this.cameraVersion) { stopTracks(stream); return false; }
    this.stream = stream;
    this.video = video;
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    try {
      await video.play();
    } catch (error) {
      if (revision === this.cameraVersion) this.stopCamera();
      throw error;
    }
    if (revision !== this.cameraVersion) return false;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (this.stream !== stream) return;
      this.emit('camera_disconnected');
      this.stopCamera();
      this.status('Camera disconnected. You can continue with text.');
    }, {once:true});
    this.status('Camera preview ready. Face calibration is optional.');
    return true;
  }
  stopCamera() {
    this.cameraVersion++;
    this.stopVision();
    stopTracks(this.stream);
    if (this.video) this.video.srcObject = null;
    this.stream = this.video = null;
    this.monitor.neutral = null;
  }
  stopVision() {
    clearTimeout(this.frameTimer);
    this.worker?.terminate();
    this.worker = null;
    this.detector?.close();
    this.detector = null;
    this.cancelWait?.();
    this.cancelWait = null;
    this.monitor.reset();
  }
  workerRequest(worker, message, transfer=[], timeout=1500) {
    return new Promise((resolve, reject) => {
      const abort = () => finish(reject, Error('Local face tracking is unavailable.'));
      const timer = setTimeout(abort, timeout);
      const finish = (callback, value) => {
        clearTimeout(timer);
        worker.onmessage = worker.onerror = null;
        if (this.cancelWait === abort) this.cancelWait = null;
        callback(value);
      };
      this.cancelWait = abort;
      worker.onmessage = ({data}) => data.error ? abort() : finish(resolve, data);
      worker.onerror = abort;
      try { worker.postMessage(message, transfer); } catch { abort(); }
    });
  }
  async setupVision(revision) {
    if (typeof Worker !== 'undefined' && globalThis.createImageBitmap && globalThis.OffscreenCanvas) {
      let worker;
      try {
        worker = new Worker(new URL('./vision-worker.js', import.meta.url));
        this.worker = worker;
        await this.workerRequest(worker,{type:'init'},[],20000);
        return;
      } catch {
        worker?.terminate();
        if (this.worker === worker) this.worker = null;
      }
    }
    if (revision !== this.cameraVersion) throw Error('Camera stopped.');
    const detector = await loadLocalDetector();
    if (revision !== this.cameraVersion) { detector.close(); throw Error('Camera stopped.'); }
    this.detector = detector;
  }
  async sample(revision) {
    const video = this.video;
    if (document.hidden || !video || !video.videoWidth || video.readyState < 2 || this.lastFrame === video.currentTime) return null;
    this.lastFrame = video.currentTime;
    const at = performance.now();
    if (this.worker) {
      const frame = await createImageBitmap(video);
      if (!this.worker || revision !== this.cameraVersion) { frame.close(); return null; }
      return this.workerRequest(this.worker,{type:'frame',frame,at},[frame]);
    }
    if (!this.detector) return null;
    const result = this.detector.detectForVideo(video, at);
    return {count:result.faceLandmarks.length, pose:orientation(result.facialTransformationMatrixes[0]?.data)};
  }
  async calibrate() {
    if (!this.stream) throw Error('Enable your camera before calibration.');
    if (this.calibrating) throw Error('Calibration is already running.');
    this.calibrating = true;
    const revision = ++this.cameraVersion;
    this.stopVision();
    this.monitor.neutral = this.lastFrame = null;
    try {
      this.status('Loading the local face model…');
      await this.setupVision(revision);
      this.status('Look straight ahead and hold a comfortable neutral position.');
      const samples = [];
      const deadline = performance.now()+10000;
      while (performance.now() < deadline && revision === this.cameraVersion && samples.length < 7) {
        const frame = await this.sample(revision);
        if (frame?.count === 1 && frame.pose) {
          if (samples.length && Object.keys(frame.pose).some(k => Math.abs(delta(frame.pose[k],samples[0][k])) > 7)) samples.length=0;
          samples.push(frame.pose);
        } else if (frame) samples.length=0;
        if (samples.length < 7) await wait(160);
      }
      if (revision !== this.cameraVersion) throw Error('Camera stopped.');
      if (samples.length < 7) throw Error('Calibration needs one steadily visible face. Adjust lighting or continue without tracking.');
      const base = samples[0];
      this.monitor.neutral = Object.fromEntries(Object.keys(base).map(k => [k,
        base[k] + samples.reduce((sum,p) => sum+delta(p[k],base[k]),0)/samples.length]));
      this.status('Neutral position saved for this session. Camera signals are advisory.');
      this.watchFrames(revision);
      return true;
    } catch (error) {
      if (revision === this.cameraVersion) this.stopVision();
      if (/fetch|module|import|wasm/i.test(String(error))) throw Error('Face tracking assets are unavailable. Install the optional vision assets or continue with the camera preview.');
      throw error;
    } finally { this.calibrating = false; }
  }
  async watchFrames(revision) {
    if (revision !== this.cameraVersion) return;
    const started = performance.now();
    try {
      const frame = this.monitoring ? await this.sample(revision) : null;
      if (frame && this.monitoring && revision === this.cameraVersion) {
        const event = this.monitor.update(frame.count, frame.pose, performance.now());
        if (event) {
          this.emit(event.kind,true,event.duration_ms);
          this.status(cameraAdvice[event.kind]);
        }
      }
      // Slow inference automatically lowers capture rate. Only one frame is in flight.
      if (revision === this.cameraVersion) {
        const elapsed = performance.now() - started;
        this.frameTimer = setTimeout(() => this.watchFrames(revision), Math.max(120,Math.min(500,elapsed*2)));
      }
    } catch {
      if (revision === this.cameraVersion) {
        this.stopVision();
        this.status('Face tracking paused. Your interview and camera preview can continue.');
      }
    }
  }
  async microphones() {
    return (await media().enumerateDevices()).filter(device => device.kind === 'audioinput')
      .map(({deviceId,label}, i) => ({id:deviceId,label:label || 'Microphone '+(i+1)}));
  }
  async checkMicrophone(deviceId) {
    const revision=this.version;
    const stream=await media().getUserMedia(micConstraints(deviceId));
    let context;
    this.micStreams.add(stream);
    try {
      if (revision !== this.version) return null;
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Audio) { this.status('Microphone permission granted. Level meter unavailable.'); return {level:null}; }
      context = new Audio();
      const source=context.createMediaStreamSource(stream), meter=context.createAnalyser();
      source.connect(meter);
      meter.fftSize=512;
      const buffer=new Float32Array(meter.fftSize);
      let peak=0;
      for (let i=0; i<10 && revision===this.version; i++) {
        meter.getFloatTimeDomainData(buffer);
        const level=Math.sqrt(buffer.reduce((sum,v)=>sum+v*v,0)/buffer.length);
        peak=Math.max(peak,level);
        this.onLevel(Math.min(1,level*5));
        await wait(80);
      }
      if (revision === this.version) this.status(peak > 0.005 ? 'Microphone ready. Sound detected.' : 'Microphone connected. No clear sound detected during the check.');
      return {level:peak};
    } finally {
      stopTracks(stream);
      this.micStreams.delete(stream);
      if (context) await context.close();
    }
  }
  async enterFullscreen(element=document.documentElement) {
    if (!document.fullscreenEnabled || !element.requestFullscreen) throw Error('Fullscreen is unavailable in this browser.');
    await element.requestFullscreen();
  }
  startMonitoring({strict=false}={}) {
    this.stopMonitoring();
    this.monitoring=true;
    this.strict=strict;
    this.lastIncident=-Infinity;
    let wasFullscreen=!!document.fullscreenElement;
    let hidden=document.hidden;
    const listen=(target,type,fn) => {
      target.addEventListener(type,fn);
      this.stopCallbacks.push(()=>target.removeEventListener(type,fn));
    };
    const incident=kind=>{
      if (performance.now()-this.lastIncident<1500) return;
      this.lastIncident=performance.now();
      this.emit(kind,!this.strict);
    };
    listen(document,'visibilitychange',()=>{
      if (!hidden && document.hidden) incident('tab_hidden');
      hidden=document.hidden;
      this.monitor.reset();
    });
    listen(document,'fullscreenchange',()=>{
      if (wasFullscreen && !document.fullscreenElement) incident('fullscreen_exit');
      wasFullscreen=!!document.fullscreenElement;
    });
    listen(window,'blur',()=>{
      clearTimeout(this.blurTimer);
      this.blurTimer=setTimeout(()=>{if (!document.hidden && !document.hasFocus()) this.emit('focus_lost');},1000);
    });
    listen(window,'focus',()=>clearTimeout(this.blurTimer));
    listen(window,'pagehide',()=>this.dispose());
  }
  stopMonitoring() {
    this.monitoring=false;
    clearTimeout(this.blurTimer);
    this.stopCallbacks.splice(0).forEach(fn=>fn());
    this.monitor.reset();
  }
  localVoices() { return (globalThis.speechSynthesis?.getVoices() || []).filter(voice=>voice.localService); }
  speak(text,{lang='en-US',voiceURI,rate=1}={}) {
    if (this.recognition || this.recorder) throw Error('Stop recording before playing the question.');
    const voices=this.localVoices();
    const voice=voices.find(v=>v.voiceURI===voiceURI) || voices.find(v=>v.lang.toLowerCase().split('-')[0]===lang.toLowerCase().split('-')[0]);
    if (!voice) throw Error('No local voice is available for this language. Enable a matching system voice or read the question on screen.');
    this.stopSpeaking();
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.voice=voice;
    utterance.lang=voice.lang;
    utterance.rate=Math.min(2,Math.max(0.5,Number(rate)||1));
    this.utterance=utterance;
    const done=()=>{if(this.utterance===utterance)this.utterance=null;};
    utterance.onend=done;
    utterance.onerror=done;
    speechSynthesis.speak(utterance);
  }
  stopSpeaking() {
    if (this.utterance) globalThis.speechSynthesis?.cancel();
    this.utterance=null;
  }
  async startVoice({allowRemote=false,lang='en-US'}={}) {
    if (this.utterance) throw Error('Wait for question audio to finish or stop playback first.');
    if (this.recognition || this.recorder) throw Error('A recording is already active.');
    const Api=speechAPI();
    if (!Api) throw Error('Speech recognition is unavailable in this browser. Type your answer.');
    const revision=++this.voiceVersion;
    const rec=new Api();
    if (!allowRemote) {
      if (!('processLocally' in rec)) throw Error('This browser has no on-device dictation. Type your answer or explicitly enable browser speech services.');
      rec.processLocally=true;
      if (Api.available && await Api.available({langs:[lang],processLocally:true})!=='available') {
        throw Error('Install the on-device speech language pack in your browser, or type your answer.');
      }
    }
    if(revision!==this.voiceVersion) return false;
    rec.lang=lang;
    rec.continuous=true;
    rec.interimResults=false;
    this.recognition=rec;
    rec.onresult=e=>{
      if (this.recognition!==rec) return;
      for(let i=e.resultIndex;i<e.results.length;i++) {
        if(e.results[i].isFinal) this.onTranscript(e.results[i][0].transcript.trim());
      }
    };
    rec.onerror=e=>{
      if(this.recognition!==rec)return;
      if(e.error==='audio-capture') this.emit('microphone_disconnected');
      this.status('Dictation interrupted ('+e.error+'). Review your transcript or type your answer.');
    };
    rec.onend=()=>{
      if(this.recognition===rec){this.recognition=null;this.status('Dictation stopped. Review your answer before submitting.');}
    };
    try {rec.start();} catch(error){this.recognition=null;throw error;}
    this.status('Live dictation started. Final phrases appear in the editable answer.');
    return true;
  }
  stopVoice() { ++this.voiceVersion; this.recognition?.stop(); }
  async startRecording({deviceId, onComplete=()=>{}, maxSeconds=90, maxBytes=3500000}={}) {
    if (this.utterance || this.recorder || this.recognition) throw Error('Stop playback and dictation before recording.');
    if (!globalThis.MediaRecorder) throw Error('Audio recording is unavailable in this browser. Use text.');
    const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
    if(!mime) throw Error('This browser has no supported compressed audio recording format.');
    const revision=++this.voiceVersion;
    const stream=await media().getUserMedia(micConstraints(deviceId));
    if (revision!==this.voiceVersion) {stopTracks(stream);return false;}
    const parts=[];
    let bytes=0, failed=false, recorder;
    try { recorder=new MediaRecorder(stream,{mimeType:mime,audioBitsPerSecond:32000}); }
    catch(error){stopTracks(stream);throw error;}
    const finish=()=>{if(recorder.state!=='inactive')recorder.stop();};
    const cleanup=()=>{
      stopTracks(stream);
      clearTimeout(this.recordTimer);
      if(this.recorder===recorder)this.recorder=null;
      this.micStreams.delete(stream);
    };
    this.micStreams.add(stream);
    this.recorder=recorder;
    recorder.ondataavailable=({data})=>{
      if (!data.size || failed || this.recorder!==recorder) return;
      bytes+=data.size;
      if(bytes>Math.min(3500000,maxBytes)){
        failed=true;parts.length=0;finish();this.status('Recording exceeded the upload limit. Record a shorter answer or type.');
      }else parts.push(data);
    };
    recorder.onerror=()=>{failed=true;finish();this.status('Recording failed. Please retry or type.');};
    recorder.onstop=()=>{
      const deliver=this.recorder===recorder && !failed;
      cleanup();
      if(deliver && bytes) onComplete(new Blob(parts,{type:mime}), (performance.now()-started)/1000);
      else if(deliver) this.status('Recording was empty. Please retry or type.');
    };
    stream.getAudioTracks()[0]?.addEventListener('ended',()=>{this.emit('microphone_disconnected');finish();},{once:true});
    const started=performance.now();
    try {recorder.start(400);} catch(error){cleanup();throw error;}
    this.recordTimer=setTimeout(finish,Math.min(90,Math.max(1,maxSeconds))*1000);
    this.status('Recording locally. Stop to review before sending audio for transcription.');
    return true;
  }
  stopRecording() { if (this.recorder?.state==='recording') this.recorder.stop(); }
  dispose() {
    ++this.version;
    ++this.voiceVersion;
    this.stopMonitoring();
    this.stopCamera();
    this.stopSpeaking();
    const rec=this.recognition;
    this.recognition=null;
    if(rec){rec.onend=rec.onerror=rec.onresult=null;rec.abort();}
    this.stopRecording();
    this.recorder=null;
    clearTimeout(this.recordTimer);
    this.micStreams.forEach(stopTracks);
    this.micStreams.clear();
  }
}
