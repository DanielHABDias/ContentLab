import captureModuleUrl from './pcm-recorder-worklet.js?url&no-inline';
import { createDeepFilterNetAudioWorklet } from '@workadventure/noise-suppression/deepfilternet';
import { LIVE_ATTENUATION_DB, CAPTURE_FORMAT } from './capture-preset.js';

export { CAPTURE_FORMAT };
const RATE = 48000;
const MAX_FRAMES = RATE * 60 * 45; // WAV upload below 2 GB, with room for two channels.

/** Float WAV: channel 0 = unprocessed input, channel 1 = denoised voice. */
export function recordingWav(chunks) {
  const samples = chunks.reduce((n, chunk) => n + chunk.length, 0);
  const header = new ArrayBuffer(44); const view = new DataView(header);
  const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 4, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 3, true); view.setUint16(22, 2, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 8, true); view.setUint16(32, 8, true); view.setUint16(34, 32, true);
  text(36, 'data'); view.setUint32(40, samples * 4, true);
  return new Blob([header, ...chunks], { type: 'audio/wav' });
}

/** No microphone access here: caller supplies the explicitly authorized stream. */
export async function createLiveRecording(stream, { noiseOnly = false, onMeter = () => {}, onIssue = () => {}, onLimit = () => {}, onLoadReport = () => {} } = {}) {
  const context = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
  let filter; let source; let input; let capture; let silent; let disposed = false;
  let chunks = []; let frames = 0; let lastMeter = { peak: 0, rms: 0 }; let nextId = 0; let failed = false;
  let recording = false; let gapReported = false;
  const track = stream.getAudioTracks()[0];
  const waiting = new Map();
  const fail = message => { if (disposed || failed) return; failed = true; onIssue(message); };
  const reportGap = () => {
    if (disposed || !recording || gapReported) return;
    gapReported = true;
    onIssue('O microfone interrompeu o sinal durante o take. Confira o áudio antes de usar.');
  };
  try {
    await context.resume();
    if (!noiseOnly) filter = await createDeepFilterNetAudioWorklet(context, {
      speechAttenuationDb: LIVE_ATTENUATION_DB, pauseAttenuationDb: LIVE_ATTENUATION_DB, postGain: false,
      bypassUntilReady: false, readyTimeoutMs: 30000,
      onOverload: () => fail('O computador não está acompanhando a limpeza em tempo real. Pare e salve o take; feche tarefas pesadas antes de repetir.'),
      onLoadReport, loadReportAfterMs: 10000,
    });
    await filter?.ready;
    await context.audioWorklet.addModule(captureModuleUrl);
    source = context.createMediaStreamSource(stream); input = context.createGain();
    capture = new AudioWorkletNode(context, 'contentlab-pcm-recorder', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
    // Keep the render graph alive without playing the microphone into the speakers.
    silent = context.createGain(); silent.gain.value = 0;
    source.connect(input);
    if (filter) { input.connect(filter.node); filter.node.connect(capture, 0, 0); } else input.connect(capture, 0, 0);
    input.connect(capture, 0, 1); capture.connect(silent).connect(context.destination);
    capture.port.onmessage = ({ data }) => {
      if (data.type === 'pcm') { chunks.push(data.samples); frames += data.samples.length / 2; if (frames >= MAX_FRAMES) onLimit(); }
      if (data.type === 'meter') { lastMeter = data; onMeter({ ...data, frames }); }
      if (data.type === 'raw-input-gap') reportGap();
      if (data.type === 'ack') { waiting.get(data.id)?.(); waiting.delete(data.id); }
    };
    filter?.node.port.addEventListener('message', ({ data }) => { if (data.type === 'error') fail('O motor de limpeza falhou. Pare e salve o take antes de reconectar o microfone.'); });
    filter?.node.addEventListener('processorerror', () => fail('O motor de limpeza parou. Pare e salve o take antes de reconectar o microfone.'));
    capture.addEventListener('processorerror', () => fail('A captura de áudio parou. Salve o trecho já capturado antes de reconectar.'));
    const onEnded = () => fail('O microfone foi desconectado. Salve o trecho já capturado.');
    track.addEventListener('ended', onEnded);
    track.addEventListener('mute', reportGap);
    const command = type => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timeout = setTimeout(() => {
        waiting.delete(id);
        if (type === 'start') capture.port.postMessage({ type: 'cancel-start', id });
        reject(new Error(type === 'start' ? 'O microfone não ficou pronto para gravar. Confira a entrada de áudio.' : 'O gravador não respondeu. O áudio recebido continua nesta aba.'));
      }, 3000);
      waiting.set(id, () => { clearTimeout(timeout); resolve(); }); capture.port.postMessage({ type, id });
    });
    const begin = async () => {
      await context.resume();
      if (disposed || track.readyState === 'ended') throw new Error('O microfone não está disponível.');
      input.gain.setValueAtTime(1, context.currentTime);
      try { await command('start'); }
      catch (error) { input.gain.setValueAtTime(0, context.currentTime); throw error; }
      if (disposed) return;
      recording = true;
      if (track.muted) reportGap();
    };
    const drain = async type => {
      recording = false;
      // Mute the input, then let the 41 ms model/reframing delay reach the capture.
      input.gain.setValueAtTime(0, context.currentTime);
      const until = context.currentTime + 0.15;
      const deadline = Date.now() + 2000;
      while (context.currentTime < until && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
      await command(type);
      onMeter({ ...lastMeter, clips: 0, frames });
    };
    return {
      sampleRate: RATE,
      get failed() { return failed; },
      async start() { if (failed) throw new Error('Reconecte o microfone para reiniciar o motor de áudio.'); chunks = []; frames = 0; gapReported = false; await begin(); },
      pause: () => drain('pause'),
      async resume() { if (failed) throw new Error('Salve o take e reconecte o microfone.'); await begin(); },
      async stop() { try { await drain('stop'); } catch (error) { if (!chunks.length) throw error; onIssue(error.message); } if (!frames) throw new Error('Nenhum áudio foi capturado. Reconecte o microfone.'); return { blob: recordingWav(chunks), name: 'gravacao.wav', capture: CAPTURE_FORMAT, metadata: { settings:track.getSettings?.()||{},device:track.label||'',noiseOnly } }; },
      async dispose() { disposed = true; track.removeEventListener('mute', reportGap); track.removeEventListener('ended', onEnded); waiting.forEach(resolve => resolve()); waiting.clear(); source.disconnect(); input.disconnect(); capture.disconnect(); silent.disconnect(); filter?.dispose(); await context.close(); },
    };
  } catch (error) { filter?.dispose(); await context.close(); throw error; }
}
