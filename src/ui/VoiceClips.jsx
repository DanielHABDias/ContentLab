import { useEffect, useState } from 'react';
import { AudioLines, Download, Mic, Plus, Sparkles, Square, Trash2 } from 'lucide-react';
import { RecordedVoiceReview } from './RecordedVoiceReview.jsx';
import { ConfirmDialog } from './Dialogs.jsx';
import { WaveAudioPlayer } from './WaveAudioPlayer.jsx';
import { localApi } from './local-api.js';
import { useAudioCapture } from './useAudioCapture.js';
import { VOICE_CLIP_NAME_LIMIT, VOICE_CLIP_TEXT_LIMIT, VOICE_CLIP_RECORD_LIMIT_SECONDS } from '../core/voice-clip-limits.js';

export function VoiceClips({ profiles, recorded, recordingDisabled, pauseDisabled, generationDisabled, onGenerate, onChanged }) {
  const [form, setForm] = useState(false);
  const [mode, setMode] = useState('recording');
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [destination, setDestination] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [draft, setDraft] = useState(null);
  useEffect(() => () => { if (draft) URL.revokeObjectURL(draft.url); }, [draft]);
  const usable = profiles.filter(profile=>profile.available!==false);
  const profileId = usable.find(profile => profile.id === selected)?.id ?? usable[0]?.id;
  const clips = [...recorded, ...profiles.flatMap(profile => (profile.clips ?? []).map(clip => ({
    ...clip, profileId: profile.id, profileName: profile.name,
  })))].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const finish = () => { setForm(false); setName(''); setText(''); };
  const recorder = useAudioCapture({ limitSeconds: VOICE_CLIP_RECORD_LIMIT_SECONDS, onRecorded: async payload => {
    const result = await localApi.previewVoiceClip(payload);
    setDraft({ payload, blob: result.blob, durationSeconds: result.durationSeconds, url: URL.createObjectURL(result.blob) });
  } });
  const captureLocked = recorder.busy || recorder.phase === 'unsaved' || Boolean(draft);
  const discardDraft = () => { setDraft(null); recorder.reset(); };
  const saveDraft = async edits => {
    await localApi.recordVoiceClip({ ...draft.payload, ...edits });
    setDraft(null);
    finish();
    setNotice('Gravação salva em Falas reutilizáveis.');
    await onChanged();
  };
  const generating = mode === 'generated';
  const close = () => {
    setNotice(''); setError(''); recorder.reset(); setForm(open => !open);
  };

  const perform = async task => {
    setError('');
    setNotice('');
    setPending(true);
    try { await task(); }
    catch (issue) { setError(issue.message); }
    finally { setPending(false); }
  };
  const submit = event => {
    event.preventDefault();
    void perform(async () => {
      const result = await onGenerate({ profileId, name: name.trim(), text: text.trim() });
      if (result) finish();
    });
  };
  const chooseProject = clip => perform(async () => {
    const { projects } = await localApi.listProjects();
    setDestination({ clip, projects: projects.filter(project => !project.status || project.status === 'ready'), path: '' });
  });
  const use = event => {
    event.preventDefault();
    void perform(async () => {
      const result = await localApi.useVoiceClip({ profileId: destination.clip.profileId, clipId: destination.clip.id, path: destination.path });
      setDestination(null);
      setNotice(result.status === 'duplicate' ? 'Essa fala já está na mídia desse projeto.' : 'Fala adicionada à biblioteca de mídia do projeto.');
    });
  };
  return <section className="voice-clips" aria-labelledby="voice-clips-title">
    <div className="voice-clips-head">
      <div className="voice-clips-heading">
        <span className="voice-clips-icon" aria-hidden="true"><AudioLines size={18}/></span>
        <div><h2 id="voice-clips-title">Falas reutilizáveis</h2><p>Grave ou gere CTAs, bordões e outras falas para usar nos seus vídeos.</p></div>
      </div>
      <button type="button" className={form ? "button quiet" : "button primary"} disabled={captureLocked || pending} aria-expanded={form} onClick={close}><Plus size={16} aria-hidden="true"/> {form ? 'Fechar' : 'Nova fala'}</button>
    </div>
    {form && <form className="voice-fields voice-clip-form" onSubmit={generating ? submit : event => event.preventDefault()}>
      <div className="wide voice-clip-mode" role="group" aria-label="Como criar a fala">
        <button type="button" className="button small" aria-pressed={!generating} disabled={pending || captureLocked} onClick={() => setMode('recording')}><Mic size={16} aria-hidden="true"/> Gravar minha voz</button>
        <button type="button" className="button small" aria-pressed={generating} disabled={pending || captureLocked} onClick={() => setMode('generated')}><Sparkles size={16} aria-hidden="true"/> Gerar com IA</button>
      </div>
      <label className="wide">Nome da fala<input required disabled={captureLocked || pending} maxLength={VOICE_CLIP_NAME_LIMIT} placeholder="Ex.: CTA dos Shorts" value={name} onChange={event => setName(event.target.value)}/></label>
      {generating ? <>
        {usable.length > 0 ? <>
          <label className="wide">Perfil de voz<select value={profileId} disabled={pending} onChange={event => setSelected(event.target.value)}>
            {usable.map(profile => <option value={profile.id} key={profile.id}>{profile.name}</option>)}
          </select></label>
          <label className="wide">O que a voz vai falar<textarea required rows={3} maxLength={VOICE_CLIP_TEXT_LIMIT} placeholder="Digite exatamente o que quer ouvir." value={text} onChange={event => setText(event.target.value)}/></label>
          <div className="voice-clip-submit wide"><small>{text.length}/{VOICE_CLIP_TEXT_LIMIT}</small><button className="button primary" disabled={pending || generationDisabled || !name.trim() || !text.trim()}>Gerar na fila</button></div>
        </> : <p className="hint wide">Para gerar com IA, crie um perfil de voz abaixo. Para usar o microfone, não precisa de perfil.</p>}
      </> : <div className="wide voice-clip-submit">
        <small role="status">{recorder.phase === 'preparing' ? 'Preparando o microfone…' : recorder.phase === 'saving' || recorder.phase === 'finishing' ? 'Preparando a revisão…' : recorder.phase === 'recording' ? Math.floor(recorder.seconds) + ' s · Gravando' : 'Até 60 s · redução de ruído na captura'}</small>
        {recorder.phase === 'recording'
          ? <button type="button" className="button primary" onClick={recorder.stop}><Square size={15} aria-hidden="true"/> Parar e revisar</button>
          : recorder.phase === 'unsaved'
            ? <div className="voice-clip-actions"><button type="button" className="button primary" onClick={recorder.retry}>Tentar abrir a revisão de novo</button><button type="button" className="button quiet" onClick={recorder.reset}>Descartar gravação</button></div>
            : <button type="button" className="button primary" disabled={recorder.busy || recordingDisabled || !name.trim()} onClick={() => { setNotice(''); void recorder.start(); }}><Mic size={16} aria-hidden="true"/> Começar a gravar</button>}
      </div>}
    </form>}
    {clips.length > 0 ? <ul className="voice-clip-list">{clips.map(clip => {
      const query = new URLSearchParams({ clip: clip.id });
      if (clip.profileId) query.set('profile', clip.profileId);
      const url = '/api/v1/voice/clip-file?' + query;
      return <li className="voice-clip" key={clip.id}>
        <div className="voice-clip-copy"><div className="voice-clip-meta"><strong>{clip.name}</strong><span>{clip.profileId ? `IA · ${clip.profileName}` : 'Microfone'}</span></div>{clip.text && <p>{clip.text}</p>}</div>
        <WaveAudioPlayer src={url} label={'Ouvir ' + clip.name} duration={clip.durationSeconds}/>
        <div className="voice-clip-actions">
          <button type="button" className="mini-button" disabled={pending} onClick={() => chooseProject(clip)}>Usar em projeto</button>
          <a className="mini-button" href={url} download={clip.name + '.wav'}><Download size={14} aria-hidden="true"/> WAV</a>
          <button type="button" className="icon-button danger-hover" disabled={pending} aria-label={'Excluir fala ' + clip.name} onClick={() => setRemoving(clip)}><Trash2 size={15} aria-hidden="true"/></button>
        </div>
        {destination?.clip.id === clip.id && <form className="voice-clip-destination" onSubmit={use}>
          <label>Projeto<select value={destination.path} onChange={event => setDestination({ ...destination, path: event.target.value })}>
            <option value="">{destination.projects.length ? 'Escolha um projeto' : 'Nenhum projeto disponível'}</option>
            {destination.projects.map(project => <option key={project.path} value={project.path}>{project.productionId ? project.productionId + ' · ' : ''}{project.title}</option>)}
          </select></label>
          <button className="button primary" disabled={!destination.path || pending}>Adicionar à mídia</button>
          <button type="button" className="button quiet" disabled={pending} onClick={() => setDestination(null)}>Cancelar</button>
        </form>}
      </li>;
    })}</ul> : !form && <p className="voice-clip-empty">Ainda não há falas salvas.</p>}
    {notice && <p className="hint" role="status">{notice}</p>}
    {(error || recorder.error) && <p className="notice error" role="alert">{error || recorder.error}</p>}
    {draft && <RecordedVoiceReview draft={draft} name={name} pauseDisabled={pauseDisabled} onCancel={discardDraft} onSave={saveDraft}/>}
    {removing && <ConfirmDialog title="Excluir fala"
      message={'A fala “' + removing.name + '” sai da biblioteca. As cópias já usadas em projetos ficam como estão.'}
      confirm="Excluir fala" onClose={() => setRemoving(null)} onConfirm={() => perform(async () => {
        await localApi.deleteVoiceClip({ profileId: removing.profileId, clipId: removing.id });
        setRemoving(null); await onChanged();
      })}/>}
  </section>;
}
