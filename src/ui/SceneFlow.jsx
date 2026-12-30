import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Circle, Clock, Loader2, MessageSquareText, RefreshCcw, Sparkles, X } from 'lucide-react';
import { localApi } from './local-api.js';
import { SCENES, beatSummary, clock, outputUrl } from './motion-helpers.js';

const STATE_LABEL = { pending: 'não gerada', queued: 'na fila', running: 'renderizando', completed: 'concluída', failed: 'falhou' };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** Motivo legível pelo qual o botão de avançar está bloqueado; `null` quando pode aprovar. Prioridade fixa. */
export function advanceBlocker({ rows, active, hasCurrentRender, missing = [], open = true }) {
  const failed = rows.filter(row => row.state === 'failed').length;
  if (failed) return plural(failed, 'cena falhou', 'cenas falharam');
  const stale = rows.filter(row => row.stale).length;
  if (stale) return plural(stale, 'cena desatualizada', 'cenas desatualizadas');
  const pending = rows.filter(row => row.state === 'pending').length;
  if (pending) return plural(pending, 'cena ainda não gerada', 'cenas ainda não geradas');
  if (active || rows.some(row => ['queued', 'running'].includes(row.state))) return 'Prévias em andamento';
  if (!hasCurrentRender) return 'Falta o render final desta revisão';
  if (missing.length) return `Falta: ${missing.join(', ')}`;
  if (!open) return 'Esta etapa não está aberta para aprovação';
  return null;
}

/** X pixelado (grade 8×8, bordas duras). Decorativo: o rótulo "FALHOU" sempre aparece em texto. */
const PIXELS = Array.from({ length: 8 }, (_, i) => [[i, i], [i + 1, i], [7 - i, i], [6 - i, i]]).flat().filter(([x, y]) => x >= 0 && x < 8 && y >= 0 && y < 8);
function PixelX() {
  return <svg className="pixel-x" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true" focusable="false">{PIXELS.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1"/>)}</svg>;
}

function nearestPreview(previews, beat) {
  const middle = beat.at + beat.duration / 2;
  return (previews || [])
    .filter(item => item.second >= beat.at && item.second < beat.at + beat.duration)
    .reduce((best, item) => !best || Math.abs(item.second - middle) < Math.abs(best.second - middle) ? item : best, null);
}

function SceneStill({ src }) {
  const [failed, setFailed] = useState(false);
  return failed ? <Sparkles size={22} aria-hidden="true"/> : <img loading="lazy" alt="" src={src} onError={() => setFailed(true)}/>;
}

function StateIcon({ state, stale }) {
  if (stale) return <RefreshCcw size={15} aria-hidden="true"/>;
  if (state === 'completed') return <Check size={15} aria-hidden="true"/>;
  if (state === 'failed') return <X size={15} aria-hidden="true"/>;
  if (state === 'running') return <Loader2 size={15} className="spin" aria-hidden="true"/>;
  if (state === 'queued') return <Clock size={15} aria-hidden="true"/>;
  return <Circle size={15} aria-hidden="true"/>;
}

export function SceneFlow({ details, outputs, approvalProps, manualEditor, mcpFirst = false }) {
  const beats = details.project.motion?.beats || [];
  const revision = details.project.revision; const projectPath = details.path;
  const manifest = outputs?.scenePreviews;
  const rowMap = useMemo(() => new Map((manifest?.scenes || []).map(row => [row.id, row])), [manifest]);
  const rows = beats.map(beat => ({ id: beat.id, ...(rowMap.get(beat.id) || { state: 'pending' }) }));
  const active = Boolean(manifest?.active);
  const [openId, setOpenId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [boardBusy, setBoardBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState(false);
  const [columns, setColumns] = useState(4);
  const listRef = useRef(null);
  const minNode = details.project.aspectRatio === '9:16' ? 118 : 168;

  useEffect(() => {
    const element = listRef.current; if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setColumns(Math.max(1, Math.floor((entry.contentRect.width + 14) / (minNode + 14)))));
    observer.observe(element); return () => observer.disconnect();
  }, [minNode]);

  const start = async beatIds => {
    setSubmitting(true); setError('');
    try { await localApi.productionScenePreview({ path: projectPath, baseRevision: revision, ...(beatIds ? { beatIds } : {}) }); }
    catch (issue) { setError(/fila/i.test(issue.message) ? 'Já existe uma prévia em andamento. Aguarde terminar para gerar outra.' : issue.message); }
    finally { setSubmitting(false); }
  };

  const completed = rows.filter(row => row.state === 'completed' && !row.stale).length;
  const renderSuffix = new RegExp(`-r${revision}(?:-full-hd|-hd)?\\.mp4$`, 'i');
  const hasCurrentRender = Boolean(outputs?.renders?.some(item => renderSuffix.test(item.name)));
  const { stage, missing = [], busy, agentWaiting, onApprove, onRequestChanges } = approvalProps || {};
  const open = Boolean(stage) && ['active', 'changes_requested', 'invalidated'].includes(stage.state);
  const reviewBoard = details.project.mode === 'review' || details.project.pauseAt?.includes('edit');
  const board = outputs?.board;
  const boardCurrent = Boolean(board?.current && board.representative);
  const blocker = reviewBoard
    ? !boardCurrent ? 'Gere a prancha atual antes do render' : missing.length ? `Falta: ${missing.join(', ')}` : !open ? 'Esta etapa não está aberta para aprovação' : null
    : advanceBlocker({ rows, active, hasCurrentRender, missing, open });
  const generateBoard = async () => {
    setBoardBusy(true); setError('');
    try { await localApi.productionMotionPreview({ path: projectPath, baseRevision: revision }); }
    catch (issue) { setError(issue.message); }
    finally { setBoardBusy(false); }
  };
  const approveBoard = async () => {
    setBoardBusy(true); setError('');
    try {
      if (reviewBoard && !board.approved) await localApi.productionMotionPreviewApprove({ path: projectPath, boardId: board.boardId, userApproved: true });
      await onApprove();
    } catch (issue) { setError(issue.message); }
    finally { setBoardBusy(false); }
  };
  const duration = beats.length ? Math.max(...beats.map(beat => beat.at + beat.duration)) : 0;
  const busyNow = submitting || active || boardBusy;

  const move = event => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }; if (!keys[event.key]) return;
    const buttons = [...listRef.current.querySelectorAll('button.scene-node-button')]; const index = buttons.indexOf(document.activeElement);
    if (index < 0) return; event.preventDefault(); buttons[Math.min(buttons.length - 1, Math.max(0, index + keys[event.key]))].focus();
  };
  const close = () => { const id = openId; setOpenId(null); window.setTimeout(() => document.getElementById(`scene-node-${id}`)?.focus(), 0); };
  const openIndex = beats.findIndex(beat => beat.id === openId);
  const openBeat = beats[openIndex]; const openRow = rows[openIndex];
  const openStill = openBeat && nearestPreview(outputs?.previews, openBeat);
  const manualToggle = <button type="button" className="mini-button" aria-pressed={manual} onClick={() => setManual(value => !value)}>Editar manualmente (avançado)</button>;
  const manualPanel = manual && manualEditor && <div className="manual-editor">{manualEditor}</div>;

  return <section className={`workflow-card scene-flow-card ${details.project.aspectRatio === '9:16' ? 'portrait-flow' : ''}`} aria-labelledby="scene-flow-title">
    <div className="section-title"><div><h2 id="scene-flow-title">Cenas</h2><span>{clock(duration)} · {plural(beats.length, 'cena', 'cenas')}. As prévias aparecem aqui conforme ficam prontas.</span></div>
      <div className="take-actions">{!mcpFirst && manualToggle}
        {reviewBoard && <button type="button" className="button primary" disabled={busyNow} onClick={generateBoard}>{boardBusy ? 'Gerando prancha…' : 'Gerar prancha'}</button>}
        <button type="button" className={reviewBoard ? 'button quiet' : 'button primary'} disabled={busyNow} onClick={() => start()}>{reviewBoard ? 'Gerar prévias em vídeo' : 'Gerar prévias'}</button></div></div>
    <div className="scene-progress"><progress max={beats.length || 1} value={completed} aria-label="Cenas prontas"/><strong>{completed} de {beats.length} prontas</strong></div>
    <p className="sr-only" role="status" aria-live="polite">{`${completed} de ${beats.length} cenas prontas${active ? ', prévias em andamento' : ''}`}</p>
    {error && <p role="alert" className="notice error">{error}</p>}
    {reviewBoard && <section aria-label="Prancha de revisão">
      <h3>Prancha de revisão antes do render</h3>
      {board?.current ? <><p className="hint">Quadros reais da revisão {board.revision}, {board.frameCount} amostras. Use os números para pedir mudanças; não é uma prévia de movimento.</p>
        {board.pages.map(page => <a key={page.number} href={outputUrl(projectPath, 'previas/boards/' + board.boardId + '/' + page.name, board.createdAt)} target="_blank" rel="noreferrer"><img width="100%" loading="lazy" src={outputUrl(projectPath, 'previas/boards/' + board.boardId + '/' + page.name, board.createdAt)} alt={`Prancha: quadros ${page.firstFrame} a ${page.lastFrame}`}/></a>)}
        {!board.representative && <p className="notice">Esta é uma inspeção pontual; gere uma prancha representativa para aprovar.</p>}
      </> : <p className="hint">{board ? 'Prancha desatualizada. Gere novamente.' : 'Gere quadros reais antes de aprovar o render.'}</p>}
    </section>}
    <ol ref={listRef} className="scene-flow" aria-label="Fluxo de cenas" onKeyDown={move} style={{ '--cols': columns }}>
      {beats.map((beat, index) => {
        const row = rows[index]; const state = row.state; const stale = Boolean(row.stale);
        const preview = nearestPreview(outputs?.previews, beat);
        const status = stale ? 'desatualizada, a revisão mudou, gere novamente' : state === 'failed' ? `falhou: ${row.error || 'erro ao renderizar'}` : state === 'completed' ? 'concluída, abrir prévia' : STATE_LABEL[state];
        const rowEnd = (index + 1) % columns === 0 && index < beats.length - 1;
        return <li key={beat.id} className={`scene-node ${state}${stale ? ' stale' : ''}${rowEnd ? ' row-end' : ''}${index === beats.length - 1 ? ' last' : ''}`} data-completed={state === 'completed' && !stale}>
          <button type="button" id={`scene-node-${beat.id}`} className="scene-node-button" tabIndex={index === 0 ? 0 : -1} aria-expanded={openId === beat.id} aria-controls="scene-player"
            title={beatSummary(beat) || undefined} aria-label={`Cena ${index + 1}, ${SCENES[beat.scene] || beat.scene}, ${clock(beat.at)}: ${status}`}
            onFocus={event => event.currentTarget.tabIndex = 0} onBlur={event => { if (index !== 0) event.currentTarget.tabIndex = -1; }}
            onClick={() => state === 'completed' || stale || preview ? setOpenId(openId === beat.id ? null : beat.id) : setOpenId(null)}>
            <span className="scene-thumb">{preview ? <SceneStill key={outputUrl(projectPath, preview.name, preview.modifiedAt)} src={outputUrl(projectPath, preview.name, preview.modifiedAt)}/> : <Sparkles size={22} aria-hidden="true"/>}
              {state === 'failed' && <><PixelX/><span className="failed-tag">FALHOU</span></>}
              {stale && <span className="stale-tag">Desatualizada</span>}</span>
            <span className="scene-meta"><strong>{index + 1}. {SCENES[beat.scene] || beat.scene}</strong><small>{clock(beat.at)}</small>
              <span className="scene-badge"><StateIcon state={state} stale={stale}/> {stale ? 'desatualizada' : STATE_LABEL[state]}</span></span>
          </button>
        </li>;
      })}
    </ol>
    {openBeat && <div id="scene-player" className="scene-player" role="region" aria-label={`Prévia da cena ${openIndex + 1}`} onKeyDown={event => { if (event.key === 'Escape') close(); }}>
      <div className="scene-player-head"><strong>{openIndex + 1}. {SCENES[openBeat.scene] || openBeat.scene}</strong><span>{beatSummary(openBeat)}</span></div>
      {openRow?.file && <video key={openRow.file} className="final-video" controls preload="metadata" aria-label={`Prévia da cena ${openIndex + 1}`} src={outputUrl(projectPath, openRow.file)}/>}
      {!openRow?.file && openStill && <img className="final-video" alt={`Quadro da cena ${openIndex + 1}`} src={outputUrl(projectPath, openStill.name, openStill.modifiedAt)}/>}
      {openRow?.stale && <p className="notice">Este clipe é de uma revisão anterior do plano. Gere a cena de novo para atualizar.</p>}
      {openRow?.lastError && <p className="notice error">A última tentativa falhou: {openRow.lastError}</p>}
      <div className="take-actions">
        <button type="button" className="mini-button" disabled={busyNow} onClick={() => start([openBeat.id])}>Gerar cena de novo</button>
        <button type="button" className="mini-button" disabled={openIndex === 0} onClick={() => setOpenId(beats[openIndex - 1].id)}>Anterior</button>
        <button type="button" className="mini-button" disabled={openIndex === beats.length - 1} onClick={() => setOpenId(beats[openIndex + 1].id)}>Próxima</button>
        <button type="button" className="mini-button" onClick={close}>Fechar</button></div></div>}
    {rows.some(row => row.state === 'failed') && <div className="failed-list"><h3>Cenas com falha</h3><ul>{rows.map((row, index) => row.state === 'failed' && <li key={row.id}><span>Cena {index + 1}: {row.error || 'erro ao renderizar'}</span> <button type="button" className="mini-button" disabled={busyNow} onClick={() => start([row.id])}>Tentar novamente</button></li>)}</ul></div>}
    {!mcpFirst && manualPanel}
    {approvalProps && <div className={`scene-footer ${agentWaiting?.stageId === stage?.id ? 'agent-waiting' : ''}`}>
      {agentWaiting?.stageId === stage?.id && <span className="agent-note" role="status"><Sparkles size={14} aria-hidden="true"/> A IA está esperando você revisar. Aprovar ou pedir mudanças avisa a IA; você também pode responder pelo chat.</span>}
      <p id="advance-why" className={blocker ? 'hint' : 'hint ok'}>{blocker || (reviewBoard ? 'Prancha atual pronta para sua aprovação.' : 'Tudo pronto: cenas e render final desta revisão.')}</p>
      <div className="take-actions"><button type="button" className="button quiet" onClick={onRequestChanges} disabled={busy}><MessageSquareText size={17}/> Pedir mudanças</button>
        <button type="button" className="button primary" aria-disabled={Boolean(blocker) || busy || boardBusy} aria-describedby="advance-why" onClick={() => { if (!blocker && !busy && !boardBusy) reviewBoard ? approveBoard() : onApprove(); }}><Check size={17}/> {reviewBoard ? 'Aprovar prancha e ir para a Revisão' : 'Aprovar cenas e ir para a Revisão'}</button></div></div>}
    {mcpFirst && <><div className="take-actions">{manualToggle}</div>{manualPanel}</>}
  </section>;
}
