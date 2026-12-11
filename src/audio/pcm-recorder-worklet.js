// Capture on the audio render thread; the main/UI thread never clocks the recording.
class PcmRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.frames = 0;
    this.buffer = new Float32Array(8192);
    this.meterFrames = 0; this.peak = 0; this.sum = 0; this.clips = 0;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'start') { this.recording = true; this.clips=0; this.peak=0; this.sum=0; this.meterFrames=0; }
      if (data.type === 'pause' || data.type === 'stop') {
        this.recording = false; this.flush();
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
  process(inputs) {
    const clean = inputs[0]?.[0]; const raw = inputs[1]?.[0];
    const count = clean?.length || raw?.length || 128;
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
