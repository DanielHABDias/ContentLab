import { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Square } from 'lucide-react';
import { createLiveRecording } from '../audio/live-recording.js';
import { localApi } from './local-api.js';
import { clock } from './MediaLibrary.jsx';

export function NarrationRecorder({ projectPath, onDone }) {
  const [phase, setPhase] = useState('idle'); const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0); const [meter, setMeter] = useState(null);
  const engine = useRef(null); const microphone = useRef(null); const pending = useRef(null);
  const mounted = useRef(true); const locked = useRef(false); const clips = useRef(0); const stopRef = useRef(null);
  const dispose = async () => { const current = engine.current; engine.current = null; microphone.current?.getTracks().forEach(track => track.stop()); microphone.current = null; await current?.dispose(); };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; void dispose(); }; }, [projectPath]);
  const action = async task => {
    if (locked.current) return;
    locked.current = true;
    try { await task(); } catch (issue) { if (mounted.current) setError(issue.message); }
    finally { locked.current = false; }
  };
  const allow = () => action(async () => {
    setError(''); setPhase('loading');
    try {
      if (!navigator.mediaDevices?.getUserMedia || !globalThis.AudioWorkletNode) throw new Error('Este navegador não permite a gravação com limpeza local. Use um navegador Chromium atualizado ou importe um áudio.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, sampleRate: 48000, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (!mounted.current) { stream.getTracks().forEach(track => track.stop()); return; }
      microphone.current = stream; clips.current = 0;
      const settings = stream.getAudioTracks?.()[0]?.getSettings?.();
      if (settings?.noiseSuppression || settings?.autoGainControl) throw new Error('O navegador manteve a limpeza ou o ganho automático ligado. Desative o processamento do dispositivo para usar o motor local.');
      const ready = await createLiveRecording(stream, {
        onMeter: value => { if (!mounted.current) return; clips.current += value.clips; setMeter({ ...value, clips: clips.current }); setSeconds(value.frames / 48000); },
        onIssue: message => { if (mounted.current) setError(message); },
        onLimit: () => stopRef.current?.(),
      });
      if (!mounted.current) { await ready.dispose(); return; }
      engine.current = ready; setPhase('ready');
    } catch (issue) { await dispose(); if (mounted.current) { setError(`Microfone ou limpeza indisponível: ${issue.message}`); setPhase('idle'); } }
  });
  const save = async () => {
    setPhase('saving'); setError('');
    try {
      const result = await localApi.uploadTake({ path: projectPath, ...pending.current });
      pending.current = null;
      // A refresh/editor failure must not upload the same take a second time.
      try { await onDone(result?.take); } catch (issue) { setError(`Gravação salva. Não foi possível atualizar a tela: ${issue.message}`); }
      if (engine.current?.failed) { await dispose(); setPhase('idle'); } else setPhase('ready');
    } catch (issue) { setError(`${issue.message} A gravação está preservada nesta aba; tente salvar novamente.`); setPhase('unsaved'); }
  };
  const stop = () => action(async () => { setPhase('finishing'); try { pending.current = await engine.current.stop(); await save(); } catch (issue) { setPhase('paused'); throw issue; } });
  stopRef.current = stop;
  const start = () => action(async () => { setError(''); clips.current = 0; setSeconds(0); await engine.current.start(); setPhase('recording'); });
  const pause = () => action(async () => { setPhase('finishing'); try { await engine.current.pause(); setPhase('paused'); } catch (issue) { setPhase('recording'); throw issue; } });
  const resume = () => action(async () => { await engine.current.resume(); setPhase('recording'); });
  const capturing = ['recording', 'paused'].includes(phase);
  const peakDb = meter?.peak > 0 ? Math.max(-90, 20 * Math.log10(meter.peak)) : -90;
  return <div className={`recorder recorder-${phase}`} aria-label="Gravador de narração" role="region">
    <div className="recorder-monitor">
      <div className="recorder-heading"><strong role="status">{({ idle: 'Prepare o microfone', loading: 'Preparando limpeza local…', ready: 'Pronto para gravar', recording: 'Gravando', paused: 'Gravação pausada', finishing: 'Preservando o fim da fala…', saving: 'Salvando gravação…', unsaved: 'Gravação aguardando envio' })[phase]}</strong><output className="recorder-time" aria-label="Tempo gravado">{clock(seconds)}</output></div>
      {engine.current && <><p>{engine.current.failed ? 'Falha na limpeza' : 'Limpeza de ruído ativa'} · DeepFilterNet3 local · WAV 48 kHz · entrada bruta preservada</p><label>Nível de entrada <meter aria-label="Nível de entrada" min="-60" max="0" low="-36" high="-6" optimum="-18" value={peakDb}/><output> {peakDb > -90 ? `${peakDb.toFixed(1)} dBFS` : 'silêncio'}</output></label><p>{meter?.clips ? 'A entrada saturou. Diminua o ganho no microfone e repita o take; o filtro não recupera áudio já estourado.' : peakDb > -6 ? 'Entrada alta: reduza o ganho do microfone para deixar margem.' : 'Ao falar, procure picos entre −18 e −6 dBFS. Ajuste o ganho no microfone.'}</p></>}
      {phase === 'idle' && <p>Permita o microfone para começar. A limpeza roda no computador, durante a gravação.</p>}
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
    <div className="recorder-actions">
      {phase === 'idle' && <button className="button primary" onClick={allow}><Mic size={17}/> Permitir microfone</button>}
      {phase === 'ready' && <><button className="button primary" disabled={Boolean(engine.current?.failed)} onClick={start}><Mic size={17}/> Gravar</button><button className="button quiet" onClick={() => action(async () => { await dispose(); setMeter(null); setPhase('idle'); })}>Desligar microfone</button></>}
      {capturing && <button className="button quiet" onClick={phase === 'paused' ? resume : pause}>{phase === 'paused' ? <Play size={16}/> : <Pause size={16}/>} {phase === 'paused' ? 'Retomar gravação' : 'Pausar gravação'}</button>}
      {phase === 'unsaved' && <button className="button primary" onClick={() => action(save)}>Tentar salvar gravação</button>}
    </div>
    {capturing && <div className="recorder-finish"><span>Terminou o take? Salve para ouvir e cortar.</span><button className="button recording" onClick={stop}><Square size={15}/> Parar e salvar</button></div>}
  </div>;
}
