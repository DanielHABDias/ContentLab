import { useEffect, useRef, useState } from 'react';
import { Headphones } from 'lucide-react';
import { DEFAULT_TREATMENT } from '../audio/treatment-settings.js';
import { VOICE_CLIP_NAME_LIMIT } from '../core/voice-clip-limits.js';
import { AudioTakeEditor } from './AudioTakeEditor.jsx';
import { NarrationTreatmentControls } from './NarrationTreatmentControls.jsx';
import { WaveAudioPlayer } from './WaveAudioPlayer.jsx';
import { localApi } from './local-api.js';

export function RecordedVoiceReview({ draft, name, pauseDisabled, onCancel, onSave }) {
  const [settings, setSettings] = useState(() => ({ ...DEFAULT_TREATMENT, pauseStyle: pauseDisabled ? 'original' : DEFAULT_TREATMENT.pauseStyle }));
  const set = (key, value) => setSettings(previous => ({ ...previous, [key]: value }));
  return <AudioTakeEditor take={{ name, durationSeconds: draft.durationSeconds }} src={draft.url} previewBlob={draft.blob}
    onClose={onCancel} saveLabel="Salvar fala" nameLimit={VOICE_CLIP_NAME_LIMIT}
    onSave={edits => onSave({ ...edits, treatment: settings })}
    renderOptions={segments => <RecordedVoiceTreatment payload={draft.payload} segments={segments}
      settings={settings} set={set} pauseDisabled={pauseDisabled}/>}/>;
}

function RecordedVoiceTreatment({ payload, segments, settings, set, pauseDisabled }) {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  const key = JSON.stringify({ segments, settings });
  const preview = async () => {
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError(''); setResult(null);
    try {
      const value = await localApi.previewVoiceClip({ ...payload, segments, treatment: settings, signal: controller.signal });
      if (!controller.signal.aborted) setResult({ ...value, key, url: URL.createObjectURL(value.blob) });
    } catch (issue) { if (!controller.signal.aborted) setError(issue.message); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  };
  return <div className="recorded-voice-treatment">
    <NarrationTreatmentControls settings={settings} set={set} pauseDisabled={pauseDisabled}/>
    {pauseDisabled && <p className="hint">Para cortar pausas automaticamente, prepare a detecção de pausas em Dependências.</p>}
    <div className="treat-actions"><button type="button" className="button quiet" disabled={busy} onClick={preview}><Headphones size={17} aria-hidden="true"/> {busy ? 'Preparando…' : 'Gerar prévia tratada'}</button></div>
    {result?.key === key && <WaveAudioPlayer src={result.url} previewBlob={result.blob} label="Ouvir prévia tratada" duration={result.durationSeconds}/>}
    {error && <p className="notice error" role="alert">{error}</p>}
  </div>;
}
