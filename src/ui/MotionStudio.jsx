import { useEffect, useState } from 'react';
import { Clapperboard, FolderOpen, Image as ImageIcon, Loader2, Music, Film } from 'lucide-react';
import { localApi } from './local-api.js';
import { mediaUrl } from './MediaLibrary.jsx';
import { packagingVariants } from '../core/workflow.js';
import { SCENES, beatSummary, clock, outputUrl } from './motion-helpers.js';
import { SceneFlow } from './SceneFlow.jsx';

export { outputUrl, beatSummary };

/** Lista o que já saiu da edição (prévias, renders, thumbnails) e atualiza enquanto a IA trabalha. */
function useOutputs(projectPath, revision) {
  const [outputs, setOutputs] = useState(null);
  useEffect(() => {
    if (!projectPath) return undefined;
    let active = true;
    setOutputs(null);
    const load = () => localApi.productionOutputs(projectPath).then(value => active && setOutputs(value)).catch(() => {});
    load(); const timer = window.setInterval(load, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [projectPath, revision]);
  return outputs;
}

function FolderButton({ projectPath, folder, label }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const open = async () => { setBusy(true); setError(''); try { await localApi.revealOutput(projectPath, folder); } catch (issue) { setError(issue.message); } finally { setBusy(false); } };
  return <><button type="button" className="mini-button" disabled={busy} onClick={open}>{busy ? <Loader2 size={15} className="spin" aria-hidden="true"/> : <FolderOpen size={15} aria-hidden="true"/>} {label}</button>{error && <small className="notice error" role="alert">{error}</small>}</>;
}

/** Vídeo final, thumbnails e as pastas: o resultado que a pessoa confere antes de publicar. */
export function FinalResult({ details, outputs: given }) {
  const projectPath = details.path; const own = useOutputs(given ? null : projectPath, details.project.revision);
  const outputs = given || own;
  const packaging = details.project.creative?.packaging || {};
  const media = details.project.media || [];
  const labels = packagingVariants(details.project); const single = labels.length === 1;
  const thumbs = labels.map(label => [label, packaging[`thumbnail${label}`] || (label === 'A' ? packaging.thumbnailMediaId : null)]).filter(([, id]) => id && media.some(item => item.id === id));
  if (!outputs) return <section className="workflow-card"><p className="empty-state">Carregando o resultado…</p></section>;
  const latest = outputs.renders[0];
  return <section className={`workflow-card final-result ${details.project.aspectRatio === '9:16' ? 'portrait-result' : ''}`} aria-labelledby="final-result-title">
    <div className="section-title"><div><h2 id="final-result-title"><Film size={19} aria-hidden="true"/> Resultado final</h2><span>{latest ? `${latest.name} · ${new Date(latest.modifiedAt).toLocaleString()}` : 'O vídeo aparece aqui assim que o render terminar.'}</span></div>
      <div className="take-actions">{latest && <FolderButton projectPath={projectPath} folder="output" label="Abrir pasta do vídeo"/>}{outputs.thumbnails.length > 0 && <FolderButton projectPath={projectPath} folder="thumbnails" label="Abrir pasta das thumbnails"/>}{outputs.delivery && <FolderButton projectPath={projectPath} folder="entrega" label="Abrir pasta de entrega"/>}</div></div>
    {latest ? <video className="final-video" controls preload="metadata" src={outputUrl(projectPath, latest.name, latest.modifiedAt)} aria-label="Vídeo final"/> : <div className="empty-state"><strong>Nenhum vídeo renderizado ainda.</strong></div>}
    {outputs.renders.length > 1 && <details className="older-renders"><summary>Versões anteriores ({outputs.renders.length - 1})</summary><ul>{outputs.renders.slice(1).map(item => <li key={item.name}><a href={outputUrl(projectPath, item.name, item.modifiedAt)} target="_blank" rel="noreferrer">{item.name}</a> <small>{new Date(item.modifiedAt).toLocaleString()}</small></li>)}</ul></details>}
    <h3><ImageIcon size={17} aria-hidden="true"/> {single ? 'Thumbnail' : 'Thumbnails'}</h3>
    {thumbs.length ? <div className="thumb-variants">{thumbs.map(([label, id]) => <figure key={label}><img src={mediaUrl(projectPath, id)} alt={`Thumbnail ${label}`}/><figcaption>{single ? 'Thumbnail' : `Thumbnail ${label}`}</figcaption></figure>)}</div> : <p className="hint">Ainda sem thumbnails. Elas aparecem aqui e na aba Título e thumbnail quando a IA gerar.</p>}
  </section>;
}

/**
 * Etapa Edição no modo composição: fluxo de cenas com prévias por cena (cada cena é um nó, ligados por uma linha),
 * aprovação no rodapé e, recolhidos, os números do plano e os quadros de prévia. O resultado final fica na Revisão.
 */
export function MotionPanel({ details, approvalProps, manualEditor, mcpFirst = false }) {
  const projectPath = details.path; const plan = details.project.motion;
  const outputs = useOutputs(projectPath, details.project.revision);
  const beats = plan?.beats || [];
  const duration = beats.length ? Math.max(...beats.map(beat => beat.at + beat.duration)) : 0;
  const scenes = Object.entries(beats.reduce((count, beat) => ({ ...count, [beat.scene]: (count[beat.scene] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const music = plan?.music ? (details.project.media || []).find(item => item.id === plan.music.mediaId) || (details.project.media || []).filter(item => item.role === 'music').at(-1) : null;
  const originals = beats.filter(beat => beat.props?.som).length;
  const previews = outputs?.previews || [];
  const previewFrames = previews.length > 0 && <><div className="section-title"><div><h3>Quadros de prévia</h3><span>{previews.length} quadros gerados antes do render</span></div><FolderButton projectPath={projectPath} folder="previas" label="Abrir pasta das prévias"/></div>
    {mcpFirst && !outputs?.board && <p className="hint">Os quadros não têm revisão identificada. Confira os clipes e o render da revisão atual antes de aprovar.</p>}
    <ul className="preview-grid">{previews.map(item => <li key={item.name}><a href={outputUrl(projectPath, item.name, item.modifiedAt)} target="_blank" rel="noreferrer"><img loading="lazy" src={outputUrl(projectPath, item.name, item.modifiedAt)} alt={`Prévia em ${clock(item.second)}`}/></a><small>{item.number ? '#' + item.number + ' · ' : ''}{clock(item.second)}</small></li>)}</ul></>;
  return <>
    <SceneFlow details={details} outputs={outputs} approvalProps={approvalProps} manualEditor={manualEditor} mcpFirst={mcpFirst}/>
    <section className={`workflow-card motion-panel ${details.project.aspectRatio === '9:16' ? 'portrait-previews' : ''}`} aria-labelledby="motion-title">
      <details className="plan-details"><summary><h2 id="motion-title"><Clapperboard size={19} aria-hidden="true"/> Detalhes do plano</h2></summary>
        <dl className="motion-stats">
          <div><dt>Duração</dt><dd>{clock(duration)}</dd></div>
          <div><dt>Trocas de cena</dt><dd>{beats.length}</dd></div>
          <div><dt>Média por troca</dt><dd>{beats.length ? `${(duration / beats.length).toFixed(1).replace('.', ',')} s` : '—'}</dd></div>
          <div><dt>Trechos com áudio da obra</dt><dd>{originals}</dd></div>
          <div><dt>Tela final</dt><dd>{beats.some(beat => beat.scene === 'telafinal') ? 'Sim' : 'Não'}</dd></div>
          <div><dt><Music size={14} aria-hidden="true"/> Trilha</dt><dd className="small">{music ? music.name : 'Sem trilha'}</dd></div>
        </dl>
        <p className="scene-mix">{scenes.map(([scene, count]) => <span key={scene} className="chip">{SCENES[scene] || scene} · {count}</span>)}</p>
        {!mcpFirst && previewFrames}
      </details>
      {mcpFirst && previewFrames}
    </section>
  </>;
}


/** A registered TSX source can be reviewed before its intermediate MP4 exists.
 * Approving these samples never approves the full edit in the app. */
export function AuthoredBoardPanel({ details, readOnly }) {
  const { path: projectPath, project } = details;
  const outputs = useOutputs(projectPath, project.revision);
  const board = outputs?.authoredBoard;
  const [approvedId, setApprovedId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!board?.current || board.kind !== 'authored') return null;
  const approved = board.approved || approvedId === board.boardId;
  const approve = async () => {
    setBusy(true);setError('');
    try {
      const result = await localApi.productionMotionPreviewApprove({ path: projectPath, boardId: board.boardId, userApproved: true });
      if (result.approved) setApprovedId(board.boardId);
    } catch (error) {setError(error.message);}
    finally {setBusy(false);}
  };
  return <section className="workflow-card" aria-label="Prancha das cenas autorais">
    <h2>Prancha das cenas autorais</h2>
    <p className="hint">{board.note} Use os números para pedir mudanças antes do render das cenas.</p>
    {board.pages.map(page => <a key={page.number} href={outputUrl(projectPath, 'previas/boards/' + board.boardId + '/' + page.name, board.createdAt)} target="_blank" rel="noreferrer"><img width="100%" loading="lazy" src={outputUrl(projectPath, 'previas/boards/' + board.boardId + '/' + page.name, board.createdAt)} alt={`Quadros autorais ${page.firstFrame} a ${page.lastFrame}`}/></a>)}
    {error && <p role="alert" className="notice error">{error}</p>}
    {!readOnly && <button className="button primary" disabled={busy || approved} onClick={approve}>{approved ? 'Prancha autoral aprovada; retome a produção no chat' : 'Aprovar prancha das fontes'}</button>}
  </section>;
}
