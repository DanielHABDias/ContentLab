import {useAudioCapture} from './useAudioCapture.js';
import {NoiseEnvironmentSettings} from './NoiseEnvironmentSettings.jsx';
import { VoiceClips } from './VoiceClips.jsx';
import { WaveAudioPlayer } from './WaveAudioPlayer.jsx';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, AudioLines, CheckCircle2, Headphones, Mic, Play, RotateCcw, ShieldCheck, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { localApi } from './local-api.js';
import { ConfirmDialog, useDialogFocus } from './Dialogs.jsx';
import { JobsPanel, clock } from './MediaLibrary.jsx';
import { DependencyNotice } from './DependencyGate.jsx';
import { useVoiceGeneration } from './useVoiceGeneration.js';
import { MemoryPanel } from './MemoryPanel.jsx';
import { featureBlock } from '../core/capabilities.js';

const mmss = value => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
const profileSampleUrl = (profileId, check = false) => `/api/v1/narration/file?profile=${encodeURIComponent(profileId)}${check ? '&check=1' : ''}`;

/**
 * “Minha voz”: perfis de voz do computador, fora de qualquer projeto. A pessoa lê o texto
 * de cerca de 60 s, confere a gravação, registra o consentimento e pode ouvir como a voz
 * clonada ficou. Sem nenhum perfil aqui, a narração por voz de IA fica bloqueada nos projetos.
 */
export function VoiceScreen({ setup, onOpenSetup, onBack, onProfilesChanged }) {
  const [state, setState] = useState(null); const [error, setError] = useState(null); const [status, setStatus] = useState('');
  const [jobs, setJobs] = useState([]); const [recording, setRecording] = useState(false); const [removing, setRemoving] = useState(null);
  const missing = setup ? featureBlock('voice.synthetic', setup.items) : [];

  const load = async () => { try { const value = await localApi.voiceStudio(); setState(value); onProfilesChanged?.(value.profiles); } catch (issue) { setError(issue); } };
  const refreshJobs = async () => {
    const { jobs: list } = await localApi.jobs().catch(() => ({ jobs: [] }));
    const mine = list.filter(job => ['voice.check', 'voice.clip'].includes(job.kind));
    setJobs(previous => { if (previous.some(job => ['queued', 'running'].includes(job.state)) && !mine.some(job => ['queued', 'running'].includes(job.state))) load(); return mine; });
  };
  useEffect(() => { load(); refreshJobs(); }, []);
  const running = jobs.some(job => ['queued', 'running'].includes(job.state));
  useEffect(() => { if (!running) return undefined; const timer = window.setInterval(refreshJobs, 1500); return () => window.clearInterval(timer); }, [running]);

  const act = async (task, done) => { setError(null); setStatus(''); try { const result = await task(); await load(); if (done) setStatus(done); return result; } catch (issue) { setError(issue); return null; } };
  const askRemove = async profile => { const report = await act(() => localApi.voiceProfileReport(profile.id)); if (report) setRemoving(report); };
  const resources = useVoiceGeneration(jobs);
  const check = async profile => {
    const job = await resources.attempt(() => localApi.generateVoiceCheck(profile.id));
    if (job?.id) { setJobs(previous => [job, ...previous]); refreshJobs(); await load(); }
  };
  const generateClip = async input => {
    const job = await resources.attempt(() => localApi.generateVoiceClip(input));
    if (job?.id) { setJobs(previous => [job, ...previous]); refreshJobs(); }
    return job;
  };
  const retry = async () => {
    const job = await resources.retry();
    if (job?.id) { setJobs(previous => [job, ...previous]); refreshJobs(); await load(); }
  };

  if (!state) return <main id="main" className="project-home"><p className="empty-state">{error ? error.message : 'Carregando perfis de voz…'}</p></main>;
  return <main id="main" className="project-home voice-screen">
    {onBack && <button className="text-button back-link" onClick={onBack}><ArrowLeft size={16} aria-hidden="true"/> Projetos</button>}
    <header className="home-header">
      <div>
        <span className="eyebrow">Voz do criador</span>
        <h1>Minha voz</h1>
        <p>Grave sua referência, calibre o ruído do ambiente e salve falas prontas para reaproveitar nos vídeos.</p>
      </div>
      <button className="button primary" disabled={Boolean(missing.length) && state.voiceMode !== 'omnivoice'} onClick={() => setRecording(true)}><Mic size={19} aria-hidden="true"/> Gravar nova voz</button>
    </header>

    <div aria-live="polite">{status && <div className="notice" role="status">{status}</div>}</div>
    <DependencyNotice error={error || resources.error} onOpenSetup={onOpenSetup}/>
    {resources.status && <p className="notice" role="status">{resources.status}</p>}
    {missing.length > 0 && <div className="notice error" role="alert">
      <span>Para clonar a voz, instale: {missing.map(item => item.label).join(', ')}. {state.voiceMode==='omnivoice' ? 'Você pode preparar a referência enquanto conecta o motor.' : 'Dá para gravar a amostra depois de instalar.'}</span>
      <button className="mini-button" onClick={() => onOpenSetup(missing.map(item => item.id))}>Instalar dependências</button>
    </div>}
    {resources.plan && <MemoryPanel plan={resources.plan} onChanged={resources.refresh} onRetry={retry} onUseEconomy={resources.useEconomy} busy={resources.busy}/>}
    <JobsPanel jobs={jobs} uploads={[]} onCancel={async jobId => { await localApi.cancelJob(jobId); refreshJobs(); }}/>

    {state.voiceMode==='omnivoice' && <p className="notice">OmniVoice GGUF Q8_0: testes privados não comerciais. Grave ou importe até 120 s e selecione somente 3–20 s de referência limpa, com a transcrição exata.</p>}
    <VoiceClips profiles={state.profiles} recorded={state.recordedClips ?? []}
      recordingDisabled={Boolean(setup && featureBlock('narration.treatment', setup.items).length)}
      pauseDisabled={Boolean(setup && featureBlock('narration.pauses', setup.items).length)}
      generationDisabled={resources.busy || running || Boolean(missing.length)} onGenerate={generateClip} onChanged={load}/>
    <NoiseEnvironmentSettings profiles={state.noiseProfiles||[]} onChanged={load}/>
    <section aria-labelledby="profiles-title">
      <div className="section-title"><h2 id="profiles-title">Perfis de voz</h2><span>{state.profiles.length} {state.profiles.length === 1 ? 'perfil' : 'perfis'}</span></div>
      {state.profiles.length ? <ul className="voice-profiles">{state.profiles.map(profile => <li key={profile.id} className="voice-card">
        <div className="voice-card-head">
          <span className="voice-avatar" aria-hidden="true"><AudioLines size={20}/></span>
          <div>
            <h3>{profile.name}</h3>
            {profile.kind==='design' ? <small>Voz padrão criada por design; não clona o titular de uma gravação.</small> : <small>Titular: {profile.consent.holder} · consentimento em {new Date(profile.consent.grantedAt).toLocaleDateString('pt-BR')} · amostra de {clock(profile.durationSeconds)}</small>}
          </div>
          {profile.kind !== 'design' && <button className="icon-button danger-hover" aria-label={`Excluir perfil ${profile.name}`} onClick={() => askRemove(profile)}><Trash2 size={16} aria-hidden="true"/></button>}
        </div>
        <div className="voice-tracks">
          {profile.kind !== 'design' && <div className="voice-track">
            <span className="voice-track-label"><Mic size={14} aria-hidden="true"/> Referência da voz</span>
            <WaveAudioPlayer src={profileSampleUrl(profile.id)} label={`Ouvir a amostra gravada de ${profile.name}`} duration={profile.durationSeconds}/>
          </div>}
          <div className="voice-track">
            <span className="voice-track-label"><Headphones size={14} aria-hidden="true"/> Voz clonada</span>
            {profile.checkSample
              ? <><WaveAudioPlayer src={`${profileSampleUrl(profile.id, true)}&version=${encodeURIComponent(profile.checkSample.generatedAt)}`} label={`Ouvir a voz clonada de ${profile.name}`}/><small>Gerada em {new Date(profile.checkSample.generatedAt).toLocaleDateString('pt-BR')}</small></>
              : <small className="field-hint">Ainda sem amostra da voz clonada.</small>}
            <button className="mini-button" disabled={resources.busy || running || Boolean(missing.length) || profile.available===false} onClick={() => check(profile)}><Play size={15} aria-hidden="true"/> {profile.checkSample ? 'Gerar de novo' : 'Ouvir como ficou'}</button>
          </div>
        </div>
        {profile.available===false && <p className="field-hint">A referência excede a janela do OmniVoice. Crie um perfil com um trecho curto transcrito.</p>}
        {profile.referenceSelection && <small>Trecho escolhido: {profile.referenceSelection.start.toFixed(1)}–{profile.referenceSelection.end.toFixed(1)} s da gravação de {profile.referenceSelection.durationSeconds.toFixed(1)} s.</small>}
      </li>)}</ul> : <div className="empty-state voice-empty">
        <strong>Nenhuma voz gravada ainda.</strong>
        <span>Grave uma amostra lendo um texto curto (cerca de 60 s). Depois disso a narração por voz de IA fica disponível nos seus projetos.</span>
        <ol className="voice-steps" aria-label="Como funciona">
          <li><Mic size={16} aria-hidden="true"/><span><strong>Grave</strong> lendo o texto na tela</span></li>
          <li><ShieldCheck size={16} aria-hidden="true"/><span><strong>Confira</strong> e registre o consentimento</span></li>
          <li><Headphones size={16} aria-hidden="true"/><span><strong>Use</strong> na etapa Narração</span></li>
        </ol>
        <button className="button primary" disabled={Boolean(missing.length) && state.voiceMode !== 'omnivoice'} onClick={() => setRecording(true)}><Mic size={17} aria-hidden="true"/> Gravar a primeira voz</button>
      </div>}
      <p className="hint">Dá para ter mais de um perfil (voz calma, voz animada, outra pessoa com autorização) e escolher qual usar em cada projeto, na etapa Narração.</p>
    </section>

    {recording && <RecordProfileDialog
      omni={state.voiceMode==='omnivoice'}
      sampleText={state.sampleText}
      limitSeconds={state.sampleLimitSeconds}
      onClose={() => setRecording(false)}
      onCreated={async message => { setRecording(false); await load(); setStatus(message); }}
    />}
    {removing && <ConfirmDialog
      title="Excluir perfil de voz"
      message={`O perfil “${removing.profile.name}”, a amostra e as falas salvas nele serão apagados. ${removing.takes ? `Também serão apagados ${removing.takes} take(s) gerado(s) em ${removing.projects.length} projeto(s)${removing.projects.some(item => item.assembled) ? ', e as montagens que os usam saem do catálogo' : ''}.` : 'Nenhum áudio gerado com ele.'}`}
      details={removing.projects.map(item => `${item.title}: ${item.takes.length} take(s)${item.assembled ? ' + montagem' : ''}`)}
      confirm="Excluir perfil e áudios"
      onClose={() => setRemoving(null)}
      onConfirm={async () => { const result = await act(() => localApi.deleteVoiceProfile(removing.profile.id)); setRemoving(null); if (result) setStatus(result.deleted ? 'Perfil e áudios gerados excluídos.' : `Alguns itens falharam: ${result.failures.map(item => item.error).join('; ')}`); }}
    />}
  </main>;
}

/**
 * Gravação guiada da amostra: o microfone só liga depois do clique, a gravação para sozinha
 * no limite do VoxCPM2 e a amostra fica fora de qualquer projeto até virar perfil.
 */
function RecordProfileDialog({ sampleText, limitSeconds, onClose, onCreated, omni=false }) {
  const [step,setStep]=useState('intro'),[error,setError]=useState(''),[sample,setSample]=useState(null);
  const [name,setName]=useState('Minha voz'),[holder,setHolder]=useState(''),[referenceText,setReferenceText]=useState(sampleText),[consent,setConsent]=useState(false);
  const [selectionStart,setSelectionStart]=useState(0),[selectionEnd,setSelectionEnd]=useState(10),[uploading,setUploading]=useState(false);
  const reviewSample=result=>{setSample(result);setStep('review');if(omni){setSelectionStart(0);setSelectionEnd(Math.min(10,result.measures.durationSeconds));setReferenceText('');}};
  const importFile=async file=>{if(!file)return;setError('');setUploading(true);try{reviewSample(await localApi.uploadVoiceSample({blob:file,name:file.name,sampleId:crypto.randomUUID()}));}catch(e){setError(e.message);}finally{setUploading(false);}};
  const recorder=useAudioCapture({limitSeconds,onRecorded:async payload=>{
    const result=await localApi.uploadVoiceSample({...payload,name:'referencia.wav',sampleId:payload.metadata.recordingId});
    reviewSample(result);
  }});
  const phase=['review','creating'].includes(step)?step:recorder.phase==='idle'?'intro':recorder.phase;
  const seconds=Math.floor(recorder.seconds),preview=sample?'/api/v1/narration/file?sample='+encodeURIComponent(sample.sampleId):'';
  const ref=useDialogFocus(()=>close(),recorder.busy||step==='creating');
  const stop=recorder.stop,record=()=>{setError('');void recorder.start();};
  const discard=async()=>{const id=sample?.sampleId||recorder.pendingId;if(id)await localApi.discardVoiceSample(id);};
  const again=async()=>{try{await discard();setSample(null);recorder.reset();setStep('intro');setError('');}catch(e){setError(e.message);}};
  const close=async()=>{try{await discard();onClose();}catch(e){setError(e.message);}};
  const create=async event=>{event.preventDefault();setError('');setStep('creating');try{
    const {profile}=await localApi.createVoiceProfile({sampleId:sample.sampleId,name,holder,referenceText:referenceText.trim(),consent,...(omni?{referenceSelection:{start:selectionStart,end:selectionEnd}}:{})});
    await onCreated(`Perfil “${profile.name}” criado com a referência selecionada. Use “Ouvir como ficou” para conferir.`);
  }catch(e){setError(e.message);setStep('review');}};
  const short = !omni && sample && sample.measures.durationSeconds < 20;
  const reviewing = phase === 'review' || phase === 'creating';
  return <div className="dialog-backdrop" role="presentation"><div ref={ref} className="dialog guided-voice" role="dialog" aria-modal="true" aria-labelledby="record-voice-title">
    <div className="voice-dialog-head">
      <div><span className="eyebrow">Perfil de voz · {omni ? 'referência selecionada' : 'cerca de 60 s'}</span><h2 id="record-voice-title">Gravar minha voz</h2></div>
      <button type="button" className="icon-button" aria-label="Fechar" disabled={uploading || recorder.busy || phase === 'creating'} onClick={close}><X aria-hidden="true"/></button>
    </div>
    <ol className="voice-progress" aria-label="Etapas">
      <li className={reviewing ? 'done' : 'current'} aria-current={reviewing ? undefined : 'step'}>{reviewing ? <CheckCircle2 size={15} aria-hidden="true"/> : <span>1</span>} Gravar</li>
      <li className={reviewing ? 'current' : ''} aria-current={reviewing ? 'step' : undefined}><span>2</span> Conferir e autorizar</li>
    </ol>
    {!reviewing && <>
      <ul className="voice-tips" aria-label="Antes de gravar">
        <li><VolumeX size={15} aria-hidden="true"/> Lugar silencioso, sem música</li>
        <li><Mic size={15} aria-hidden="true"/> Microfone a um palmo da boca</li>
        <li><Volume2 size={15} aria-hidden="true"/> Ritmo normal de narração, com as pausas</li>
      </ul>
      {omni && <label className="wide">Importar gravação local (até 120 s)<input type="file" accept="audio/*,video/mp4" disabled={uploading || recorder.busy} onChange={event=>void importFile(event.target.files?.[0])}/></label>}
      <blockquote className="reading-text" aria-label="Texto para ler">{sampleText}</blockquote>
      <div className="voice-record-bar" aria-live="polite">
        {phase === 'recording'
          ? <>
            <span className="recording-clock" role="timer" aria-label={`Gravando: ${seconds} de ${limitSeconds} segundos`}><span className="rec-dot" aria-hidden="true"/>{mmss(seconds)} / {mmss(limitSeconds)}</span>
            <span className="rec-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (seconds / limitSeconds) * 100)}%` }}/></span>
            <button className="button danger" onClick={stop} disabled={seconds < 3}><Square size={16} aria-hidden="true"/> Parar</button>
          </>
          : <>
            <span className="hint">A gravação para sozinha em {limitSeconds} s.</span>
            <button className="button primary" onClick={record} disabled={uploading || recorder.busy}><Mic size={17} aria-hidden="true"/> {recorder.busy ? 'Preparando…' : 'Começar a gravar'}</button>
          </>}
      </div>
    </>}
    {reviewing && <form className="voice-review" onSubmit={create}>
      <div className="voice-sample">
        <div className="voice-sample-head">
          <span><AudioLines size={16} aria-hidden="true"/> Referência da voz</span>
          <strong>{clock(sample.measures.durationSeconds)}</strong>
        </div>
        <WaveAudioPlayer src={preview} label="Ouvir amostra gravada" duration={sample?.measures.durationSeconds} {...(omni?{selection:{start:selectionStart,end:selectionEnd},onSelect:range=>{setSelectionStart(Number(range.start.toFixed(2)));setSelectionEnd(Number(range.end.toFixed(2)));}}:{})}/>
        <small>Ouça antes de criar o perfil.</small>
      </div>
      {omni && <div className="voice-fields">
        <p className="wide field-hint">Ouça a gravação e marque início/fim de uma fala contínua. A amostra completa é preservada localmente, mas só o trecho selecionado vai ao motor. Ideal: 3–10 s; janela conservadora até 20 s.</p>
        <label>Início (s)<input type="number" min="0" max={sample.measures.durationSeconds} step="0.01" value={selectionStart} onChange={event=>setSelectionStart(Number(event.target.value))}/></label>
        <label>Fim (s)<input type="number" min="3" max={sample.measures.durationSeconds} step="0.01" value={selectionEnd} onChange={event=>setSelectionEnd(Number(event.target.value))}/></label>
      </div>}
      {omni && selectionStart>=0 && selectionEnd<=sample.measures.durationSeconds && selectionEnd-selectionStart>=3 && selectionEnd-selectionStart<=20 && <div className="voice-sample"><small>Prévia do trecho que será enviado ao motor</small><WaveAudioPlayer src={preview} label="Ouvir somente o trecho selecionado" duration={sample.measures.durationSeconds} segments={[{start:selectionStart,end:selectionEnd}]}/></div>}
      {short && <p className="notice error" role="status">Amostra curta: com menos de 20 s a voz clonada tende a soar mais robótica. Vale gravar de novo lendo o texto inteiro.</p>}
      <div className="voice-fields">
        <label>Nome do perfil<input required value={name} onChange={event => setName(event.target.value)} placeholder="Ex.: Minha voz calma"/></label>
        <label>Titular da voz<input required value={holder} onChange={event => setHolder(event.target.value)} placeholder="Nome de quem gravou"/></label>
        <label className="wide">Texto lido na amostra<span className="field-hint">{omni ? 'Transcreva exatamente somente o trecho demarcado.' : 'Corrija se você trocou alguma palavra.'}</span><textarea rows="4" required value={referenceText} onChange={event => setReferenceText(event.target.value)}/></label>
      </div>
      <label className={`voice-consent ${consent ? 'checked' : ''}`}><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/><span><ShieldCheck size={16} aria-hidden="true"/> Sou o titular desta voz (ou tenho autorização por escrito dele) e autorizo gerar narrações com ela neste computador.</span></label>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button quiet" disabled={phase === 'creating'} onClick={again}><RotateCcw size={16} aria-hidden="true"/> Gravar de novo</button>
        <button className="button primary" disabled={!consent || !holder.trim() || phase === 'creating' || (omni && (!referenceText.trim() || selectionEnd-selectionStart<3 || selectionEnd-selectionStart>20))}>{phase === 'creating' ? 'Criando…' : 'Criar perfil'}</button>
      </div>
    </form>}
    {phase==='unsaved'&&<button className="button primary" onClick={recorder.retry}>Tentar salvar novamente</button>}
    {!reviewing && (error||recorder.error) && <p className="notice error" role="alert">{error||recorder.error}</p>}
  </div></div>;
}
