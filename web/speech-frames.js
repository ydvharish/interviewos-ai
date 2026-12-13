// One input-only worklet node. The main thread arms it only during an explicit quiet interval.
// Output contains exactly 30 ms of 16 kHz mono PCM and stays inside the same browser.
export class SpeechFrameSampler {
  constructor(inputRate) {
    if (!Number.isFinite(inputRate) || inputRate < 16000) throw Error("Microphone sample rate is too low.");
    this.inputRate = inputRate;
    this.reset();
  }
  reset() {
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
    this.frame = new Int16Array(480);
    this.offset = 0;
  }
  consume(samples, emit) {
    for (const value of samples) {
      this.sum += value;
      this.count++;
      this.phase += 16000;
      if (this.phase < this.inputRate) continue;
      this.phase -= this.inputRate;
      const sample = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = 0;
      this.count = 0;
      this.frame[this.offset++] = Math.round(sample * (sample < 0 ? 32768 : 32767));
      if (this.offset === this.frame.length) {
        emit(this.frame);
        this.frame = new Int16Array(480);
        this.offset = 0;
      }
    }
  }
}

if (typeof AudioWorkletProcessor === "function") {
  class SpeechFrameProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.epoch = 0;
      this.sampler = new SpeechFrameSampler(sampleRate);
      this.port.onmessage = ({data}) => {
        this.epoch = data.epoch;
        this.sampler.reset();
      };
    }
    process(inputs) {
      const samples = inputs[0]?.[0];
      if (this.epoch && samples) {
        this.sampler.consume(samples, frame => {
          this.port.postMessage({epoch:this.epoch, frame, time:currentTime}, [frame.buffer]);
        });
      }
      return true;
    }
  }
  registerProcessor("interviewos-speech-frames", SpeechFrameProcessor);
}
