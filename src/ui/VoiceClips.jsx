import { useState } from 'react';
import { AudioLines, Download, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from './Dialogs.jsx';
import { WaveAudioPlayer } from './WaveAudioPlayer.jsx';
import { localApi } from './local-api.js';
import { VOICE_CLIP_NAME_LIMIT, VOICE_CLIP_TEXT_LIMIT } from '../core/voice-clip-limits.js';

export function VoiceClips({ profile, generationDisabled, onGenerate, onChanged }) {
  const [form, setForm] = useState(false);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [destination, setDestination] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const clips = profile.clips ?? [];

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
      const result = await onGenerate({ profileId: profile.id, name: name.trim(), text: text.trim() });
      if (result) { setForm(false); setName(''); setText(''); }
    });
  };
  const chooseProject = clip => perform(async () => {
    const { projects } = await localApi.listProjects();
    setDestination({ clip, projects: projects.filter(project => !project.status || project.status === 'ready'), path: '' });
  });
  const use = event => {
    event.preventDefault();
    void perform(async () => {
      const result = await localApi.useVoiceClip({ profileId: profile.id, clipId: destination.clip.id, path: destination.path });
      setDestination(null);
      setNotice(result.status === 'duplicate' ? 'Essa fala já está na mídia desse projeto.' : 'Fala adicionada à biblioteca de mídia do projeto.');
    });
  };
  return <div className="voice-clips" aria-labelledby={'clips-' + profile.id}>
    <div className="voice-clips-head">
      <div className="voice-clips-heading">
        <span className="voice-clips-icon" aria-hidden="true"><AudioLines size={18}/></span>
        <div><h4 id={'clips-' + profile.id}>Falas reutilizáveis</h4><p>Crie CTAs, bordões e outras falas com esta voz, sem precisar de um projeto.</p></div>
      </div>
      <button type="button" className="button small" disabled={generationDisabled || pending} aria-expanded={form} onClick={() => setForm(open => !open)}><Plus size={16} aria-hidden="true"/> Nova fala</button>
    </div>
    {form && <form className="voice-fields voice-clip-form" onSubmit={submit}>
      <label className="wide">Nome da fala<input required maxLength={VOICE_CLIP_NAME_LIMIT} placeholder="Ex.: CTA dos Shorts" value={name} onChange={event => setName(event.target.value)}/></label>
      <label className="wide">O que a voz vai falar<textarea required rows={3} maxLength={VOICE_CLIP_TEXT_LIMIT} placeholder="Digite exatamente o que quer ouvir." value={text} onChange={event => setText(event.target.value)}/></label>
      <div className="voice-clip-submit wide"><small>{text.length}/{VOICE_CLIP_TEXT_LIMIT}</small><button className="button primary" disabled={pending || generationDisabled || !name.trim() || !text.trim()}>Gerar na fila</button></div>
    </form>}
    {clips.length > 0 ? <ul className="voice-clip-list">{clips.map(clip => {
      const url = '/api/v1/voice/clip-file?' + new URLSearchParams({ profile: profile.id, clip: clip.id });
      return <li className="voice-clip" key={clip.id}>
        <div className="voice-clip-copy"><strong>{clip.name}</strong><p>{clip.text}</p></div>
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
    })}</ul> : !form && <p className="voice-clip-empty">Ainda não há falas salvas neste perfil.</p>}
    {notice && <p className="hint" role="status">{notice}</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {removing && <ConfirmDialog title="Excluir fala"
      message={'A fala “' + removing.name + '” sai da biblioteca. As cópias já usadas em projetos ficam como estão.'}
      confirm="Excluir fala" onClose={() => setRemoving(null)} onConfirm={() => perform(async () => {
        await localApi.deleteVoiceClip({ profileId: profile.id, clipId: removing.id });
        setRemoving(null); await onChanged();
      })}/>}
  </div>;
}
