import { useEffect, useState } from 'react';
import { Image, Film, ScanFace, ListOrdered, Settings2 } from 'lucide-react';
import { localApi } from './local-api.js';

const states = { queued: 'Aguardando', running: 'Em execução', completed: 'Concluído', failed: 'Falhou', cancelled: 'Cancelado' };
const stageNames = { analysing: 'Análise do vídeo', preparing: 'Preparação', processing: 'Processamento', encoding: 'Codificação', validating: 'Verificação', completed: 'Concluído' };
const facesOnly = result => result.jobs.filter(job => job.kind === 'face.swap');

export function FaceSwapScreen({ onOpenQueue }) {
  const [config, setConfig] = useState(null);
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
  const act = async task => { setBusy(true); setError(''); setNotice(''); try { await task(); } catch (issue) { setError(issue.message); } finally { setBusy(false); } };
  const pick = (kind, setter) => act(async () => { const result = await localApi.faceSwapSelect(kind); if (result.id) setter(result); });
  const configure = input => localApi.faceSwapConfigure(input).then(setConfig);
  const folder = kind => act(async () => {
    const result = await localApi.chooseDirectory(kind === 'modelsDirectory' ? 'Pasta dos modelos do perfil neural' : 'Escolher pasta do vídeo final');
    if (result.path) await configure({ [kind]: result.path });
  });
  const choosePython = () => act(async () => { const result = await localApi.faceSwapSelect('python'); if (result.path) await configure({ python: result.path }); });
  const submit = event => { event.preventDefault(); act(async () => {
    await localApi.faceSwapStart({ sourceId: source.id, targetId: target.id, filename: filename.trim() || undefined, outputDirectory: config.outputDirectory });
    setNotice('Trabalho enviado à fila. Você pode continuar usando o Content Lab.'); setJobs(facesOnly(await localApi.processingQueue()));
  }); };
  return <main id="main" className="project-home face-swap-screen">
    <header className="home-header"><div><span className="eyebrow">Motor do Content Lab · pesquisa não comercial</span><h1><ScanFace size={28}/> Troca de rosto</h1><p>Escolha uma foto de origem e um vídeo. Use somente rostos próprios ou autorizados.</p></div><button className="button quiet" onClick={onOpenQueue}><ListOrdered size={18}/> Abrir fila</button></header>
    {error && <div className="notice error" role="alert">{error}</div>}{notice && <div className="notice" role="status">{notice}</div>}
    <section className="face-swap-install" aria-labelledby="face-engine-title">
      <div><h2 id="face-engine-title">Motor independente</h2><p>{config?.ready ? 'Runtime e modelos localizados. As dependências serão conferidas ao processar.' : 'Prepare o runtime NumPy/OpenCV/ONNX Runtime e os modelos locais do perfil HyperSwap/ArcFace. Sem downloads automáticos.'}</p>
        {config?.issue && <p className="queue-error">{config.issue}</p>}
        <details><summary><Settings2 size={16}/> Configurar motor</summary>
          <div className="face-engine-setting"><span>Python <small className="face-path">{config?.python || 'Carregando…'}</small></span><button className="button quiet" disabled={busy || !config} onClick={choosePython}>Escolher Python</button></div>
          <div className="face-engine-setting"><span>Modelos <small className="face-path">{config?.modelsDirectory || 'Carregando…'}</small></span><button className="button quiet" disabled={busy || !config} onClick={() => folder('modelsDirectory')}>Escolher pasta dos modelos</button></div>
        <p className="face-path">Perfil: HyperSwap 1a, ArcFace w600k_r50, YOLO Face, 2DFAN4, FAN 68/5 e três modelos de análise de conteúdo.</p></details>
      </div>
    </section>
    <form onSubmit={submit} className="face-swap-form">
      <div className="face-swap-inputs">
        <section className="face-swap-card" aria-labelledby="face-source-title"><span className="eyebrow">Passo 1</span><h2 id="face-source-title"><Image size={21}/> Foto de origem</h2><p>Foto nítida, de frente, com apenas um rosto. PNG, JPG ou WebP.</p><button type="button" className="button quiet" disabled={busy} onClick={() => pick('photo', setSource)}>Escolher foto</button><p className="face-path">{source?.path || 'Nenhuma foto selecionada'}</p>{source && <img className="face-input-preview" src={source.url} alt="Foto de origem selecionada" onError={() => setError('Não foi possível mostrar a foto. Selecione-a novamente.')}/>}</section>
        <section className="face-swap-card" aria-labelledby="face-target-title"><span className="eyebrow">Passo 2</span><h2 id="face-target-title"><Film size={21}/> Vídeo de destino</h2><p>O maior rosto do primeiro quadro será a referência. Prefira vídeos com uma pessoa, de frente, sem grandes oclusões.</p><button type="button" className="button quiet" disabled={busy} onClick={() => pick('video', setTarget)}>Escolher vídeo</button><p className="face-path">{target?.path || 'Nenhum vídeo selecionado'}</p>{target && <video className="face-input-preview" aria-label="Vídeo de entrada selecionado" controls preload="metadata" src={target.url} onError={() => setError('Prévia indisponível neste navegador. O motor verifica os codecs ao processar.')}/>}</section>
      </div>
      <section className="face-swap-card" aria-labelledby="face-output-title"><span className="eyebrow">Passo 3</span><h2 id="face-output-title">Salvar vídeo</h2><p>O destino inicial é Downloads do sistema. Arquivos existentes são preservados.</p><div className="face-output-folder"><span className="face-path">{config?.outputDirectory || 'Carregando destino…'}</span><button type="button" className="button quiet" disabled={busy || !config} onClick={() => folder('outputDirectory')}>Alterar pasta</button></div><label>Nome do arquivo (opcional)<input value={filename} onChange={event => setFilename(event.target.value)} placeholder="Nome automático único .mp4" maxLength={184}/></label></section>
      <div className="face-swap-policy"><strong>Síntese neural em 256 px · perfil de pesquisa</strong><p>HyperSwap 1a com identidade ArcFace, landmarks refinados e seleção por referência. Vídeo H.264, FPS e áudio preservados conforme o formato; áudio incompatível com MP4 é convertido para AAC. Acelerador compatível quando disponível, com fallback CPU.</p><p>Implementação independente, com os modelos do perfil padrão 3.9.2. O filtro automático de nudez/conteúdo sexual avalia amostras do vídeo antes da síntese e pode apresentar falsos positivos. Expressão, perfil e oclusões afetam o resultado; equivalência visual ainda precisa de medição.</p><small>Use apenas mídias e rostos autorizados. Tudo é processado localmente, sem telemetria e com rede isolada no Linux.</small></div>
      <button className="button primary" type="submit" disabled={busy || !config?.ready || !source || !target}><ScanFace size={18}/> {busy ? 'Aguarde…' : 'Enviar troca de rosto à fila'}</button>
    </form>
    <section aria-labelledby="face-jobs-title"><div className="section-title"><h2 id="face-jobs-title">Suas trocas de rosto</h2><span>{jobs.length} trabalhos</span></div>
      {!jobs.length ? <p className="empty-state">Os trabalhos desta ferramenta aparecem aqui e na fila de processamento.</p> : <ul className="processing-jobs">{jobs.slice(0, 8).map(job => {
        const measured = job.progress?.total > 0 && ['processing', 'encoding', 'analysing'].includes(job.progress?.stage);
        const units = job.progress?.stage === 'analysing' ? 'amostras' : 'quadros';
        return <li key={job.id} className={`processing-job face-swap-job ${job.state}`}>
          <div className="processing-job-heading"><strong>{job.label}</strong><span className={`queue-state ${job.state}`}>{states[job.state]}</span></div>
          <p role="status">{job.state === 'running' && stageNames[job.progress?.stage] ? `${stageNames[job.progress.stage]} · ` : ''}{job.progress?.phase}{job.state === 'queued' && job.queuePosition ? ` · posição ${job.queuePosition}` : ''}</p>
          {job.state === 'running' && <div className="face-stage-progress"><progress aria-label={measured ? `${units === 'amostras' ? 'Amostras' : 'Quadros'} · ${stageNames[job.progress.stage]}` : 'Preparando vídeo'} {...(measured ? { value: job.progress.done, max: job.progress.total } : {})}/>{measured && <span>{job.progress.done} / {job.progress.total} {units}</span>}</div>}
          {job.error && <p className="queue-error">{job.error}</p>}
          {job.state === 'completed' && job.output && <video className="face-result-preview" aria-label={`Resultado de ${job.label}`} src={localApi.faceSwapMediaUrl(job.id)} controls preload="metadata"/>}
          <div className="take-actions">{['queued', 'running'].includes(job.state) && <button className="mini-button" disabled={busy} onClick={() => act(async () => { await localApi.cancelProcessingJob(job.id); setJobs(facesOnly(await localApi.processingQueue())); })}>Cancelar trabalho</button>}{job.state === 'completed' && <button className="mini-button" disabled={busy} onClick={() => act(() => localApi.faceSwapReveal(job.id))}>Mostrar arquivo</button>}</div>
        </li>;
      })}</ul>}
    </section>
  </main>;
}
