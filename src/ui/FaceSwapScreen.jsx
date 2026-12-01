import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Gauge, Image, Film, Layers, ListOrdered, ScanFace } from 'lucide-react';
import { localApi } from './local-api.js';

const states = { queued: 'Aguardando', running: 'Em execução', completed: 'Concluído', failed: 'Falhou', cancelled: 'Cancelado' };
const stageNames = { preparing: 'Preparação', processing: 'Processamento', encoding: 'Codificação', validating: 'Verificação', completed: 'Concluído' };
const facesOnly = result => result.jobs.filter(job => job.kind === 'face.swap');

export function FaceSwapScreen({ onOpenQueue }) {
  const [config, setConfig] = useState(null);
  const [previewModel, setPreviewModel] = useState(null);
  const [source, setSource] = useState(null); const [target, setTarget] = useState(null);
  const [filename, setFilename] = useState(''); const [jobs, setJobs] = useState([]);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    localApi.faceSwapStatus().then(value => { if (live) setConfig(value); }).catch(issue => { if (live) setError(issue.message); });
    const load = async () => { try { const result = await localApi.processingQueue(); if (live) setJobs(facesOnly(result)); } catch (issue) { if (live) setError(issue.message); } };
    load(); const timer = window.setInterval(load, 1500);
    return () => { live = false; window.clearInterval(timer); };
  }, []);
  const installing = config?.installJobs?.some(job => ['running', 'queued'].includes(job.state));
  useEffect(() => {
    if (!installing) return;
    let live = true;
    const timer = window.setInterval(() => localApi.faceSwapStatus().then(value => { if (live) setConfig(value); }).catch(issue => { if (live) setError(issue.message); }), 1500);
    return () => { live = false; window.clearInterval(timer); };
  }, [installing]);
  const act = async task => { setBusy(true); setError(''); setNotice(''); try { await task(); } catch (issue) { setError(issue.message); } finally { setBusy(false); } };
  const pick = (kind, setter) => act(async () => { const result = await localApi.faceSwapSelect(kind); if (result.id) setter(result); });
  const configure = input => localApi.faceSwapConfigure(input).then(setConfig);
  const profiles = config?.profiles || [];
  const selectedProfile = profiles.find(profile => profile.id === (previewModel || config?.modelId));
  const unavailable = selectedProfile && !selectedProfile.available;
  const chooseModel = profile => {
    setPreviewModel(profile.id);
    if (profile.available && profile.id !== config.modelId) act(() => configure({ modelId: profile.id }));
  };
  const chooseOutputFolder = () => act(async () => {
    const result = await localApi.chooseDirectory('Escolher pasta do vídeo final');
    if (result.path) await configure({ outputDirectory: result.path });
  });
  const submit = event => { event.preventDefault(); if (busy || installing || !selectedProfile?.available || !source || !target) return; act(async () => {
    await localApi.faceSwapStart({ sourceId: source.id, targetId: target.id, filename: filename.trim() || undefined, outputDirectory: config.outputDirectory, modelId: selectedProfile.id });
    setNotice('Trabalho enviado à fila. Você pode continuar usando o Content Lab.'); setJobs(facesOnly(await localApi.processingQueue()));
  }); };
  return <main id="main" className="project-home face-swap-screen">
    <header className="home-header"><div><span className="eyebrow">Motor do Content Lab · pesquisa não comercial</span><h1><ScanFace size={28}/> Troca de rosto</h1><p>Escolha uma foto de origem e um vídeo. Use somente rostos próprios ou autorizados.</p></div><button className="button quiet" onClick={onOpenQueue}><ListOrdered size={18}/> Abrir fila</button></header>
    {error && <div className="notice error" role="alert">{error}</div>}{notice && <div className="notice" role="status">{notice}</div>}
    <section className="face-swap-install" aria-labelledby="face-engine-title">
      <div className="face-engine-heading"><ScanFace size={22} aria-hidden="true"/><h2 id="face-engine-title">Motor de troca de rosto</h2></div>
      {profiles.length ? <div className="face-profile-grid" role="group" aria-label="Modelos de troca de rosto">
        {profiles.map(profile => {
          const active = profile.id === selectedProfile?.id;
          const Icon = profile.level === 'Médio' ? Gauge : Layers;
          return <button className="face-profile-card" type="button" key={profile.id} aria-pressed={active}
            aria-label={`${profile.name}, ${profile.level}`} disabled={busy} onClick={() => chooseModel(profile)}>
            <span className="face-profile-top"><span className="face-profile-icon"><Icon size={19} aria-hidden="true"/></span>
              {active && <CircleCheck size={18} className="face-profile-check" aria-hidden="true"/>}</span>
            <span className="eyebrow">{profile.level}</span><strong>{profile.name}</strong>
            <span className={`face-profile-state ${profile.available ? 'ready' : 'blocked'}`}>{profile.available ? 'Disponível' : 'Indisponível'}</span>
          </button>;
        })}
      </div> : !error && <p role="status" className="hint">Verificando modelos neste PC…</p>}
      {selectedProfile && <div className="face-profile-detail" aria-live="polite">
        <p>{selectedProfile.description}</p>
        {unavailable && <p className="face-profile-warning"><CircleAlert size={16} aria-hidden="true"/>{selectedProfile.issue}</p>}
        {unavailable && selectedProfile.missingModels?.length > 0 && <p>Pesos ausentes: {selectedProfile.missingModels.join(', ')}</p>}
        {unavailable && config.requirements && <p className="hint">Requer: {config.requirements.join('; ')}.</p>}
        {unavailable && selectedProfile.installable && <><p className="hint">Pesos oficiais opcionais para pesquisa não comercial. HyperSwap: ResearchRAIL; XSeg: GPL-3.0. HyperSwap 1b: cerca de 403 MB. O botão autoriza o download dos pesos deste perfil.</p><button type="button" className="button quiet" disabled={busy || installing} onClick={() => act(async () => { await localApi.faceSwapInstall({ modelId: selectedProfile.id }); setConfig(await localApi.faceSwapStatus()); })}>Baixar e instalar</button></>}
        {config.installJobs?.map(job => <div key={job.id} role="status"><span>{job.label}: {job.phase} {job.total ? `${Math.round(job.received / job.total * 100)}%` : ''} {job.error}</span>{['failed', 'paused', 'cancelled'].includes(job.state) && <button type="button" className="mini-button" onClick={() => act(async () => { await localApi.setupResume({ jobId: job.id }); setConfig(await localApi.faceSwapStatus()); })}>Tentar novamente</button>}</div>)}
      </div>}
    </section>
    <form onSubmit={submit} className="face-swap-form">
      <div className="face-swap-inputs">
        <section className="face-swap-card" aria-labelledby="face-source-title"><span className="eyebrow">Passo 1</span><h2 id="face-source-title"><Image size={21}/> Foto de origem</h2><p>Foto nítida, de frente, com apenas um rosto. PNG, JPG ou WebP.</p><button type="button" className="button quiet" disabled={busy} onClick={() => pick('photo', setSource)}>Escolher foto</button><p className="face-path">{source?.path || 'Nenhuma foto selecionada'}</p>{source && <img className="face-input-preview" src={source.url} alt="Foto de origem selecionada" onError={() => setError('Não foi possível mostrar a foto. Selecione-a novamente.')}/>}</section>
        <section className="face-swap-card" aria-labelledby="face-target-title"><span className="eyebrow">Passo 2</span><h2 id="face-target-title"><Film size={21}/> Vídeo de destino</h2><p>O maior rosto do primeiro quadro será a referência. Prefira vídeos com uma pessoa, de frente, sem grandes oclusões.</p><button type="button" className="button quiet" disabled={busy} onClick={() => pick('video', setTarget)}>Escolher vídeo</button><p className="face-path">{target?.path || 'Nenhum vídeo selecionado'}</p>{target && <video className="face-input-preview" aria-label="Vídeo de entrada selecionado" controls preload="metadata" src={target.url} onError={() => setError('Prévia indisponível neste navegador. O motor verifica os codecs ao processar.')}/>}</section>
      </div>
      <section className="face-swap-card" aria-labelledby="face-output-title"><span className="eyebrow">Passo 3</span><h2 id="face-output-title">Salvar vídeo</h2><p>O destino inicial é Downloads do sistema. Arquivos existentes são preservados.</p><div className="face-output-folder"><span className="face-path">{config?.outputDirectory || 'Carregando destino…'}</span><button type="button" className="button quiet" disabled={busy || !config} onClick={chooseOutputFolder}>Alterar pasta</button></div><label>Nome do arquivo (opcional)<input value={filename} onChange={event => setFilename(event.target.value)} placeholder="Nome automático único .mp4" maxLength={184}/></label></section>
      <div className="face-swap-submit"><button className="button primary" type="submit" disabled={busy || installing || !selectedProfile?.available || !source || !target}
        aria-describedby={unavailable ? 'face-submit-reason' : undefined}><ScanFace size={18}/> {busy ? 'Aguarde…' : 'Enviar troca de rosto à fila'}</button>
        {unavailable && <p id="face-submit-reason" className="face-profile-warning"><CircleAlert size={16} aria-hidden="true"/>{selectedProfile.issue}</p>}
      </div>
    </form>
    <section aria-labelledby="face-jobs-title"><div className="section-title"><h2 id="face-jobs-title">Suas trocas de rosto</h2><span>{jobs.length} trabalhos</span></div>
      {!jobs.length ? <p className="empty-state">Os trabalhos desta ferramenta aparecem aqui e na fila de processamento.</p> : <ul className="processing-jobs">{jobs.slice(0, 8).map(job => {
        const measured = job.progress?.total > 0 && ['processing', 'encoding'].includes(job.progress?.stage);
        return <li key={job.id} className={`processing-job face-swap-job ${job.state}`}>
          <div className="processing-job-heading"><strong>{job.label}</strong><span className={`queue-state ${job.state}`}>{states[job.state]}</span></div>
          <p role="status">{job.state === 'running' && stageNames[job.progress?.stage] ? `${stageNames[job.progress.stage]} · ` : ''}{job.progress?.phase}{job.state === 'queued' && job.queuePosition ? ` · posição ${job.queuePosition}` : ''}</p>
          {job.state === 'running' && <div className="face-stage-progress"><progress aria-label={measured ? `Quadros · ${stageNames[job.progress.stage]}` : 'Preparando vídeo'} {...(measured ? { value: job.progress.done, max: job.progress.total } : {})}/>{measured && <span>{job.progress.done} / {job.progress.total} quadros</span>}</div>}
          {job.error && <p className="queue-error">{job.error}</p>}
          {job.state === 'completed' && job.output && <video className="face-result-preview" aria-label={`Resultado de ${job.label}`} src={localApi.faceSwapMediaUrl(job.id)} controls preload="metadata"/>}
          <div className="take-actions">{['queued', 'running'].includes(job.state) && <button className="mini-button" disabled={busy} onClick={() => act(async () => { await localApi.cancelProcessingJob(job.id); setJobs(facesOnly(await localApi.processingQueue())); })}>Cancelar trabalho</button>}{job.state === 'completed' && <button className="mini-button" disabled={busy} onClick={() => act(() => localApi.faceSwapReveal(job.id))}>Mostrar arquivo</button>}</div>
        </li>;
      })}</ul>}
    </section>
  </main>;
}
