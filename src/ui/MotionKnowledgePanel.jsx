import { useState, useRef } from 'react';
import { localApi } from './local-api.js';

const labels = { technique: 'Técnica', preference: 'Preferência', lesson: 'Aprendizado' };
const validScope = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function MotionKnowledgePanel() {
  const [scope, setScope] = useState('global');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [result, setResult] = useState(null);
  const [note, setNote] = useState(null);
  const [graph, setGraph] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const run = async (input, apply) => {
    const id = ++sequence.current;
    setBusy(true); setError('');
    try {
      const value = await localApi.motionKnowledge(input);
      if (id === sequence.current) apply(value);
    } catch (e) { if (id === sequence.current) setError(e.message); }
    finally { if (id === sequence.current) setBusy(false); }
  };
  const reset = () => { sequence.current += 1; setBusy(false); setResult(null); setNote(null); setGraph(null); setError(''); };
  const search = (offset = 0) => run({ action: 'search', scope, query, ...(kind ? { kind } : {}), offset, limit: 8 }, value => { setResult(value); setNote(null); setGraph(null); });
  const showNote = id => run({ action: 'get', scope, id }, value => setNote(value.note));
  const showGraph = (offset = 0) => run({ action: 'graph', scope, limit: 40, offset }, value => { setGraph(value); setNote(null); });
  const invalid = !validScope.test(scope) || scope.length > 64;

  return <section className="workflow-card" aria-labelledby="docs-knowledge">
    <div className="section-title"><h2 id="docs-knowledge">Memória de edição</h2><span>Vault Markdown</span></div>
    <p className="hint">Técnicas, preferências e aprendizados conectados. O agente consulta e atualiza esta memória pelo MCP. O escopo global é compartilhado; use o slug do canal/projeto para as preferências específicas.</p>
    <form onSubmit={event => { event.preventDefault(); search(); }} style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12}}>
      <label>Escopo <input aria-label="Escopo da memória" value={scope} maxLength={64} onChange={event => { reset(); setScope(event.target.value); }}/></label>
      <label>Tipo <select aria-label="Tipo de nota" value={kind} onChange={event => { reset(); setKind(event.target.value); }}><option value="">Todos</option>{Object.entries(labels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Busca <input type="search" aria-label="Buscar na memória" value={query} maxLength={160} onChange={event => { reset(); setQuery(event.target.value); }}/></label>
      <button className="button primary" type="submit" disabled={busy || invalid}>Buscar notas</button>
      <button className="button quiet" type="button" disabled={busy || invalid} onClick={() => showGraph()}>Ver grafo</button>
    </form>
    {invalid && <p role="alert" className="hint">Use letras minúsculas, números e hífens no escopo.</p>}
    {busy && <p role="status" className="hint">Consultando memória…</p>}
    {error && <p role="alert" className="notice error">{error}</p>}
    {(result?.vault || graph?.vault) && <p className="hint">Pasta que pode ser aberta no Obsidian: <code>{result?.vault || graph?.vault}</code></p>}
    {result && !graph && <><p>{result.total} notas</p><ul className="scene-picker-list" aria-label="Notas encontradas">{result.items.map(item => <li key={item.id}><button className="scene-pick" onClick={() => showNote(item.id)} disabled={busy}><strong>{item.title}</strong><small>{labels[item.kind]} · {item.scope}</small></button><p className="hint">{item.summary}</p></li>)}</ul>{!result.items.length && <p className="hint">Nenhuma nota corresponde à busca.</p>}{result.nextOffset !== null && <button className="mini-button" onClick={() => search(result.nextOffset)} disabled={busy}>Próxima página</button>}</>}
    {graph && <div><p>{graph.total} notas no escopo; grafo da página atual.</p><KnowledgeGraph graph={graph} onOpen={showNote}/>{graph.nextOffset !== null && <button className="mini-button" onClick={() => showGraph(graph.nextOffset)} disabled={busy}>Próxima página do grafo</button>}</div>}
    {note && <article aria-label="Nota da memória" className="workflow-card"><div className="section-title"><h3>{note.title}</h3><span>{labels[note.kind]} · {note.scope}</span></div>
      <div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{note.body}</div>
      {note.evidence && <p className="hint">Evidência: {note.evidence}</p>}
      {!!note.links.length && <><h4>Notas relacionadas</h4><ul>{note.links.map(id => <li key={id}><button type="button" className="mini-button" onClick={() => showNote(id)} disabled={busy}>{id}</button></li>)}</ul></>}
    </article>}
  </section>;
}

function KnowledgeGraph({ graph, onOpen }) {
  const radius = 175;
  const positions = Object.fromEntries(graph.nodes.map((node, index) => {
    const angle = 2 * Math.PI * index / Math.max(1,graph.nodes.length) - Math.PI/2;
    return [node.id, { x: 220 + radius * Math.cos(angle), y: 220 + radius * Math.sin(angle) }];
  }));
  return <><svg role="img" aria-label="Grafo de relações das notas" viewBox="0 0 440 440" style={{width:'100%',maxWidth:460,maxHeight:460}}><title>Relações entre notas no escopo</title>
    {graph.edges.map(edge => { const a = positions[edge.from], b = positions[edge.to]; return a && b && <line key={edge.from + ':' + edge.to} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" opacity=".25"/>; })}
    {graph.nodes.map((node,index) => { const pt = positions[node.id]; return <g key={node.id}><circle cx={pt.x} cy={pt.y} r="11" fill={node.kind === 'preference' ? '#F59E0B' : node.kind === 'lesson' ? '#22C55E' : '#60A5FA'}/><text x={pt.x} y={pt.y+4} textAnchor="middle" fontSize="9" fill="#101827">{index+1}</text><title>{node.title}</title></g>; })}
  </svg><ol aria-label="Abrir notas do grafo">{graph.nodes.map(node => <li key={node.id}><button className="mini-button" type="button" onClick={() => onOpen(node.id)}>{node.title}</button><small> · {labels[node.kind]}</small></li>)}</ol></>;
}
