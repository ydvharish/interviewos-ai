// One controller represents one answer. Call stop() before changing questions,
// starting playback or handing the draft back to the text editor.
const combine = (...parts) => parts.map(v => String(v || "").trim()).filter(Boolean).join(" ");
const recognitionAPI = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
const english = lang => /^en(?:-|$)/i.test(lang);
const bound = (n, min, max, name) => {
  if (!Number.isFinite(n) || n < min || n > max) throw Error(name+" must be between "+min+" and "+max+" ms.");
  return n;
};
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

export class HandsFreeSpeech {
  constructor({onText=()=>{}, onSubmit=()=>{}, onStatus=()=>{}, onStop=()=>{},
               startLocalSpeech=async options=>(await import("./local-speech.js")).startEnglishSpeech(options)}={}) {
    Object.assign(this,{onText,onSubmit,onStatus,onStop,startLocalSpeech});
    this.run=null;
    this.sequence=0;
  }
  get active() {return this.run!==null;}
  async start({initialText="",language="en-US",silenceMs=2500,maxAnswerMs=90000,localOnly=true,allowLocalModel=false,deviceId}={}) {
    this.stop();
    bound(silenceMs,800,10000,"Silence timeout");
    bound(maxAnswerMs,5000,300000,"Answer time limit");
    const r={initial:String(initialText).trim(), language, localOnly, allowLocalModel:allowLocalModel && english(language),
      deviceId,silenceMs,maxAnswerMs,previous:"",finals:new Map(),partial:"",speaking:false,
      closing:false,emptyEnds:0,model:false,started:false,abort:new AbortController()};
    this.run=r; this.sequence++;
    try {
      const Api=recognitionAPI();
      let rec=Api ? new Api() : null;
      if (rec && localOnly) {
        if (!("processLocally" in rec)) rec=null;
        else {
          rec.processLocally=true;
          if (typeof Api.available==="function") {
            try {if (await Api.available({langs:[language],processLocally:true})!=="available") rec=null;}
            catch {rec=null;}
          }
        }
      }
      if (this.run!==r) return false;
      if (rec) {
        try {this.openNative(r,rec);}
        catch (error) {
          if (!r.allowLocalModel || !localOnly || error?.name==="NotAllowedError") throw error;
          await this.openModel(r);
        }
      } else if (r.allowLocalModel && localOnly) await this.openModel(r);
      else throw Error(localOnly ? "On-device speech is unavailable for this language. Use a supported local pack, browser dictation with consent, or type." : "This browser does not support speech recognition. Type your answer.");
      return this.run===r;
    } catch(error) {
      if (this.run!==r) return false;
      this.end(r,"error");
      throw error;
    }
  }
  startClock(r) {
    if (!r.started && this.run===r) {
      r.started=true;
      r.maximum=setTimeout(()=>this.finish(r),r.maxAnswerMs);
      this.onStatus("Listening. A pause after your answer submits the finalized transcript.");
    }
  }
  finalText(r) {return combine(r.previous,...r.finals.values());}
  display(r) {return combine(r.initial,this.finalText(r),r.partial);}
  armSilence(r) {
    clearTimeout(r.silence);
    r.silence=null;
    if (this.run===r && !r.closing && !r.speaking && (this.finalText(r) || r.partial))
      r.silence=setTimeout(()=>this.finish(r),r.silenceMs);
  }
  clearNative(r) {
    const rec=r.rec;
    r.rec=null;
    if (rec) rec.onresult=rec.onend=rec.onerror=rec.onspeechstart=rec.onspeechend=rec.onstart=null;
    return rec;
  }
  archive(r) {
    r.previous=this.finalText(r);r.finals.clear();
  }
  openNative(r,rec) {
    r.rec=rec;
    if (r.localOnly) rec.processLocally=true;
    rec.lang=r.language;rec.continuous=true;rec.interimResults=true;
    const current=()=>this.run===r && r.rec===rec;
    rec.onstart=()=>{if(current()) this.startClock(r);};
    rec.onspeechstart=()=>{
      if(!current() || r.closing) return;
      r.speaking=true;clearTimeout(r.silence);r.silence=null;
    };
    rec.onspeechend=()=>{
      if(!current()) return;
      r.speaking=false;this.armSilence(r);
    };
    rec.onresult=event=>{
      if(!current()) return;
      const before=this.display(r), finalBefore=this.finalText(r);
      // Final indices are immutable within a recognition run. The recognizer
      // replays its result array when interim text changes.
      const interim=[];
      for(let i=0;i<event.results.length;i++){
        const result=event.results[i];
        const text=String(result?.[0]?.transcript || "").trim();
        if(result?.isFinal && text) r.finals.set(i,text);
        else if(text) interim.push(text);
      }
      r.partial=combine(...interim);r.emptyEnds=0;
      const after=this.display(r);
      if(before!==after || finalBefore!==this.finalText(r)){
        this.onText(after);
        this.armSilence(r);
      }
    };
    rec.onerror=e=>{
      if(!current()) return;
      if(e.error==="no-speech" || (e.error==="aborted" && r.closing)) return;
      // Keep acknowledged finals in the textarea on all recognition failures.
      if(!r.closing && r.localOnly && r.allowLocalModel && !r.model && !r.partial &&
          ["language-not-supported","network","service-not-allowed"].includes(e.error)){
        this.archive(r);this.clearNative(r);try{rec.abort();}catch{}
        void this.openModel(r).catch(error=>{
          if(this.run===r){this.onStatus(error.message);this.end(r,"error");}
        });
        return;
      }
      const reason=e.error==="audio-capture" ? "mic-loss" : "error";
      this.onStatus("Dictation interrupted ("+e.error+"). Review your draft or type your answer.");
      this.end(r,reason);
    };
    rec.onend=()=>{
      if(!current()) return;
      this.clearNative(r);r.speaking=false;
      if(r.closing){this.deliver(r);return;}
      if(r.partial) {
        this.onStatus("Speech ended before the last words were finalized. Review the draft before submitting.");
        this.end(r,"error");return;
      }
      const hadNewFinal=r.finals.size>0;
      this.archive(r);
      if(!r.silence) this.armSilence(r);
      r.emptyEnds=hadNewFinal ? 0 : r.emptyEnds+1;
      if(r.emptyEnds>=5 && !r.previous){
        this.onStatus("No speech detected. Restart dictation or type an answer.");
        this.end(r,"empty");return;
      }
      // Some engines end sessions after each utterance. Reopen the recognizer
      // while keeping the original answer deadline and accumulated final text.
      r.restart=setTimeout(()=>{
        if(this.run!==r || r.closing) return;
        try {this.openNative(r,new (recognitionAPI())());}
        catch {this.onStatus("Dictation stopped. Your draft is available for review.");this.end(r,"error");}
      },Math.min(800,180+r.emptyEnds*80));
    };
    try {rec.start();}
    catch(e){this.clearNative(r);try{rec.abort();}catch{}throw e;}
  }
  async openModel(r) {
    r.model=true;
    this.onStatus("Preparing English speech recognition on this device.");
    const handle=await this.startLocalSpeech({
      deviceId:r.deviceId,signal:r.abort.signal,
      onText:(text,final)=>{
        if(this.run!==r) return;
        const before=this.display(r), finalBefore=this.finalText(r);
        if(final){r.previous=combine(r.previous,text);r.partial="";}
        else r.partial=String(text || "").trim();
        const after=this.display(r);
        if(before!==after || finalBefore!==this.finalText(r)){
          this.onText(after);this.armSilence(r);
        }
      },
      onStatus:message=>{if(this.run===r)this.onStatus(message);},
      onError:error=>{
        if(this.run!==r) return;
        this.onStatus("Local speech stopped. Review your draft. "+String(error?.message || error || ""));
        this.end(r,"error");
      }
    });
    if(this.run!==r){handle.stop();return;}
    r.handle=handle;this.startClock(r);
  }
  finish(r=this.run) {
    if(!r || this.run!==r || r.closing) return;
    r.closing=true;r.speaking=false;
    clearTimeout(r.silence);clearTimeout(r.maximum);clearTimeout(r.restart);
    // stop() permits final results; abort() would throw them away.
    if(r.rec){
      r.drain=setTimeout(()=>this.deliver(r),1800);
      try{r.rec.stop();}catch{this.deliver(r);}
    } else if(r.handle){
      r.drain=setTimeout(()=>{
        if(this.run!==r)return;
        this.onStatus("Recognition is still finishing. Review the draft before submitting.");
        this.end(r,"error");
      },7000);
      Promise.resolve().then(()=>r.handle.finish()).then(()=>this.deliver(r),()=>{
        if(this.run===r){this.onStatus("The microphone stopped before the answer was finalized.");this.end(r,"error");}
      });
    } else this.deliver(r);
  }
  deliver(r) {
    if(this.run!==r) return;
    const final=this.finalText(r);
    if(r.partial || !final){
      this.onStatus(r.partial ? "Review the remaining unfinalized words before submitting." : "No spoken answer was captured. The question is still open.");
      this.end(r,r.partial?"error":"empty");return;
    }
    const text=combine(r.initial,final);
    this.onText(text);
    const sequence=this.sequence;
    this.end(r,"submitted");
    try {
      Promise.resolve(this.onSubmit(text)).catch(error=>{
        if(this.sequence===sequence)this.onStatus("Submission could not finish. Review your saved draft. "+String(error?.message || ""));
      });
    } catch(error) {
      if(this.sequence===sequence)this.onStatus("Submission could not finish. Review your saved draft. "+String(error?.message || ""));
    }
  }
  end(r,reason) {
    if(this.run!==r) return;
    this.run=null;
    for(const key of ["maximum","silence","restart","drain"]) clearTimeout(r[key]);
    const rec=this.clearNative(r);
    try{rec?.abort();}catch{}
    r.abort.abort();
    try{r.handle?.stop();}catch{}
    this.onStop(reason);
  }
  stop() {this.sequence++;if(this.run)this.end(this.run,"stopped");}
}

// Audio amplitude alone cannot identify a voice, person, or cause. Emit only
// the elapsed duration of an eligible, sustained quiet-interval disturbance.
export class QuietIntervalGate {
  constructor({threshold=0.035,sustainMs=2000,recoveryMs=2000,cooldownMs=30000,settleMs=650}={}) {
    Object.assign(this,{threshold,sustainMs,recoveryMs,cooldownMs,settleMs});
    this.lastWarning=-Infinity;this.latched=false;
    this.reset();
  }
  reset() {this.highSince=null;this.lowSince=null;this.eligibleSince=null;this.previousAt=null;}
  claim(now,duration) {
    if(this.latched || now-this.lastWarning<this.cooldownMs || this.eligibleSince===null ||
       now-this.eligibleSince<this.settleMs || !(duration>0))return null;
    this.latched=true;this.lastWarning=now;
    return {advisory:true,duration_ms:Math.round(duration)};
  }
  sample(level,now,suppressed=false) {
    if(suppressed || !Number.isFinite(level) || !Number.isFinite(now)){this.reset();return null;}
    if(this.previousAt!==null && (now-this.previousAt>700 || now<this.previousAt))this.reset();
    this.previousAt=now;
    this.eligibleSince??=now;
    if(now-this.eligibleSince<this.settleMs) return null;
    if(level<this.threshold){
      this.highSince=null;this.lowSince??=now;
      if(now-this.lowSince>=this.recoveryMs)this.latched=false;
      return null;
    }
    this.lowSince=null;this.highSince??=now;
    const duration=now-this.highSince;
    if(duration>=this.sustainMs)return this.claim(now,duration);
    return null;
  }
}
export class BackgroundAudioMonitor {
  constructor({onWarning=()=>{},isSuppressed=()=>true,onStatus=()=>{},
    startObserver=async (stream,opts)=>(await import("./speech-observer.js")).startSpeechObserver(stream,opts)}={}) {
    Object.assign(this,{onWarning,isSuppressed,onStatus,startObserver});this.version=0;
  }
  async start({deviceId,classifySpeech=false}={}) {
    this.stop();const version=this.version;
    const Audio=globalThis.AudioContext || globalThis.webkitAudioContext;
    if(!Audio || !navigator.mediaDevices?.getUserMedia)throw Error("Microphone level monitoring needs HTTPS and a supported browser.");
    const stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false,...(deviceId?{deviceId:{exact:deviceId}}:{})}});
    if(version!==this.version){stopTracks(stream);return false;}
    this.stream=stream;
    try{
      this.context=new Audio();
      this.source=this.context.createMediaStreamSource(stream);
      this.analyser=this.context.createAnalyser();
      this.analyser.fftSize=1024;
      this.source.connect(this.analyser);
      if(this.context.state==="suspended")await this.context.resume();
      if(version!==this.version)return false;
      const buffer=new Float32Array(this.analyser.fftSize), gate=new QuietIntervalGate();
      const suppressed=()=>version!==this.version || globalThis.document?.hidden || globalThis.speechSynthesis?.speaking ||
        globalThis.speechSynthesis?.pending || this.context.state!=="running" || this.isSuppressed();
      const emit=(kind,event)=>{
        if(!event || suppressed())return;
        this.onStatus(kind==="background_audio" ? "Sustained sound during a quiet interval. Check nearby audio." :
          "Speech-like audio during a quiet interval. Check nearby audio.");
        Promise.resolve().then(()=>{if(!suppressed())return this.onWarning(crypto.randomUUID(),{...event,kind});}).catch(()=>{
          if(version===this.version)this.onStatus("The audio advisory could not be saved.");
        });
      };
      const tick=()=>{
        if(version!==this.version)return;
        const blocked=suppressed();
        let energy=0;
        if(!blocked){
          this.analyser.getFloatTimeDomainData(buffer);
          let mean=0;for(const value of buffer)mean+=value;mean/=buffer.length;
          for(const value of buffer)energy+=(value-mean)**2;
        }
        emit("background_audio",gate.sample(Math.sqrt(energy/buffer.length),performance.now(),blocked));
        this.timer=setTimeout(tick,125);
      };
      stream.getAudioTracks()[0]?.addEventListener("ended",()=>{
        if(version!==this.version)return;
        this.stop();this.onStatus("Microphone disconnected. Background sound monitoring stopped.");
      },{once:true});
      tick();
      if(classifySpeech){
        try {
          const observer=await this.startObserver(stream,{context:this.context,isQuietInterval:()=>!suppressed(),
            onStatus:message=>{if(version===this.version)this.onStatus(message);},
            onAdvisory:signal=>{
              if(suppressed() || signal?.kind!=="speech_during_quiet_interval")return;
              emit(signal.kind,gate.claim(performance.now(),signal.duration_ms));
            }});
          if(version!==this.version){observer.stop();return false;}
          this.observer=observer;
        }catch{
          if(version!==this.version)return false;
          this.onStatus("Speech activity classification is unavailable. Sound-level monitoring is active.");
        }
      }
      return true;
    } catch(error){if(version===this.version)this.stop();throw error;}
  }
  stop() {
    this.version++;clearTimeout(this.timer);
    try{this.observer?.stop();}catch{}
    try{this.source?.disconnect();this.analyser?.disconnect();}catch{}
    stopTracks(this.stream);
    this.context?.close().catch(()=>{});
    this.observer=this.stream=this.source=this.analyser=this.context=null;
  }
}
