// Capture on the audio render thread; the main/UI thread never clocks the recording.
class PcmRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.startRequest = null;
    this.readyFrames = 0;
    this.missingFrames = 0;
    this.frames = 0;
    this.buffer = new Float32Array(8192);
    this.meterFrames = 0; this.peak = 0; this.sum = 0; this.clips = 0;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'start') {
        this.startRequest = data.id;
        this.readyFrames = 0;
        return;
      }
      if (data.type === 'cancel-start') {
        if (this.startRequest === data.id) this.startRequest = null;
        return;
      }
      if (data.type === 'pause' || data.type === 'stop') {
        this.startRequest = null; this.recording = false; this.flush();
      }
      this.port.postMessage({ type: 'ack', id: data.id });
    };
  }
  flush() {
    if (!this.frames) return;
    const samples = this.buffer.slice(0, this.frames * 2);
    this.port.postMessage({ type: 'pcm', samples }, [samples.buffer]);
    this.frames = 0;
  }
  process(inputs, outputs) {
    const clean = inputs[0]?.[0]; const raw = inputs[1]?.[0];
    const count = raw?.length || clean?.length || outputs[0][0].length;
    if (this.startRequest !== null) {
      this.readyFrames = raw?.length ? this.readyFrames + count : 0;
      if (this.readyFrames < sampleRate * 0.2) return true;
      this.recording = true;
      this.clips = 0; this.peak = 0; this.sum = 0; this.meterFrames = 0; this.missingFrames = 0;
      this.port.postMessage({ type: 'ack', id: this.startRequest });
      this.startRequest = null;
      return true;
    }
    if (this.recording) {
      if (raw?.length) this.missingFrames = 0;
      else if (this.missingFrames < sampleRate * 0.02) {
        this.missingFrames += count;
        if (this.missingFrames >= sampleRate * 0.02) this.port.postMessage({ type: 'raw-input-gap' });
      }
    }
    for (let i = 0; i < count; i++) {
      const source = raw?.[i] || 0; const filtered = clean?.[i] || 0;
      this.peak = Math.max(this.peak, Math.abs(source)); this.sum += source * source;
      if (this.recording && Math.abs(source) >= 0.999) this.clips++;
      this.meterFrames++;
      if (this.recording) {
        this.buffer[this.frames * 2] = source;
        this.buffer[this.frames * 2 + 1] = filtered;
        this.frames++;
        if (this.frames === 4096) this.flush();
      }
    }
    if (this.meterFrames >= 4800) {
      this.port.postMessage({ type: 'meter', peak: this.peak, rms: Math.sqrt(this.sum / this.meterFrames), clips: this.clips });
      this.meterFrames = 0; this.peak = 0; this.sum = 0; this.clips = 0;
    }
    return true;
  }
}
registerProcessor('contentlab-pcm-recorder', PcmRecorder);
