import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X, Image as ImageIcon, MessageSquareText, Type, Layers, LayoutTemplate, Eye, Lock } from 'lucide-react';
import { localApi } from './local-api.js';
import { mediaUrl } from './MediaLibrary.jsx';
import { packagingVariants } from '../core/workflow.js';
import { CINEMA_GRADE, HQ_DEFAULTS } from '../core/thumbnail.js';
import { ThumbnailLivePreview } from './ThumbnailLivePreview.jsx';

const GRADE_PRESETS = [
  ['original', 'Original', undefined],
  ['cinema', 'Cinema', { ...CINEMA_GRADE, preset: 'cinema' }],
  ['dramatico', 'Dramático', { contrast: 1.3, saturation: 1.1, brightness: .95, curve: .5, warmth: .15, teal: .2, sharpen: .3, vignette: .65 }],
  ['suave', 'Suave', { contrast: .95, saturation: .92, brightness: 1.05, curve: 0, warmth: .1, teal: 0, sharpen: 0, vignette: 0 }],
];
const MAIN_SLIDERS = [['contrast', 'Contraste', .5, 2, 1], ['saturation', 'Saturação', 0, 2, 1], ['brightness', 'Brilho', .5, 1.5, 1]];
const MORE_SLIDERS = [['curve', 'Curva', 0, 1, 0], ['warmth', 'Calor', 0, 1, 0], ['teal', 'Azul-petróleo', 0, 1, 0], ['sharpen', 'Nitidez', 0, 1, 0], ['vignette', 'Vinheta da cor', 0, 1, 0]];
const LAYOUTS = [['imagem', 'Só a imagem', 'O arquivo como está, com filtro.', ImageIcon], ['hq', 'Caixinhas de HQ', 'Afirmação e pergunta em caixas.', MessageSquareText], ['palavra', 'Palavra atravessando o personagem', 'Palavra grande entre fundo e personagem.', Type], ['centro', 'Rosto no centro', 'Imagem central e texto em volta.', Layers], ['lado', 'Texto ao lado', 'Imagem de um lado, texto do outro.', LayoutTemplate]];
const TABS = [['filtro', 'Cor e filtro'], ['texto', 'Texto'], ['layout', 'Layout']];
const SAME = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const BLANK = label => ({ label, layout: 'hq', text: '', tone: 'branco', zoom: 1, background: 'cena' });

const previewSize = vertical => {
  const w = Math.max(280, Math.min(1180, (globalThis.innerWidth || 1280) * .94) - 400 - 56); const h = Math.max(220, (globalThis.innerHeight || 800) * .9 - 190);
  return vertical ? { width: Math.round(Math.min(w, h * 9 / 16)), height: Math.round(Math.min(w * 16 / 9, h)) } : { width: Math.round(Math.min(w, h * 16 / 9)), height: Math.round(Math.min(w * 9 / 16, h)) };
};

/** Decide de onde o editor parte: receita (a imagem veio dela), arquivo importado (modo imagem) ou em branco. */
function startingPoint(recipes, label, linkedId) {
  const saved = recipes.find(v => v.label === label);
  if (!linkedId) return { mode: 'branco', draft: { ...BLANK(label) } };
  if (saved && saved.renderedMediaId === linkedId) return { mode: 'receita', draft: saved };
  return { mode: 'imagem', draft: { ...BLANK(label), mediaId: linkedId } };
}

/** Editor modal de uma versão da thumbnail. Edita um rascunho local; só "Aplicar" grava a receita e gera o PNG. */
export function ThumbnailEditor({ path, project, value, media, label = 'A', onChange, onGenerated, onClose, readOnly, saving }) {
  const labels = packagingVariants(project); const short = labels.length === 1;
  const recipes = value.thumbnailVariants || [];
  const linkedId = value[`thumbnail${label}`] || (label === 'A' ? value.thumbnailMediaId : null) || null;
  const [start] = useState(() => startingPoint(recipes, label, linkedId));
  const { mode } = start; const initial = start.draft;
  const [recipe, setRecipe] = useState(initial);
  const [tab, setTab] = useState('filtro'); const [pick, setPick] = useState(initial.layout === 'hq' && (initial.text || initial.question) ? 'hq' : 'imagem');
  const [busy, setBusy] = useState(false); const [applying, setApplying] = useState(false); const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null); const [original, setOriginal] = useState(false); const [askDiscard, setAskDiscard] = useState(false);
  const dialog = useRef(null); const started = useRef(false); const [size, setSize] = useState(() => previewSize(project.aspectRatio === '9:16'));
  const dirty = !SAME(recipe, initial);
  const title = short ? 'Thumbnail do Short' : `Thumbnail ${label}`;

  useLayoutEffect(() => { const d = dialog.current; if (d.open) return; if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); return () => { if (d.open) d.close?.(); }; }, []);
  useEffect(() => { const resize = () => setSize(previewSize(project.aspectRatio === '9:16')); window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize); }, [project.aspectRatio]);

  const patch = changes => setRecipe(current => ({ ...current, ...changes }));
  const set = (key, next) => patch({ [key]: next });
  const nested = (key, field, next) => set(key, { ...recipe[key], [field]: next });
  const grade = recipe.grade || {};
  const locked = readOnly || busy || applying;

  // Aplicar: grava a receita na embalagem, espera o salvamento terminar e só então gera
  // (o servidor grava renderedMediaId; um salvamento atrasado do rascunho o sobrescreveria).
  const apply = () => { started.current = false; setMessage('Salvando…'); setApplying(true); onChange('thumbnailVariants', [...recipes.filter(v => v.label !== label), recipe]); };
  useEffect(() => {
    if (!applying || saving || started.current) return; started.current = true;
    (async () => {
      setBusy(true); setMessage('Gerando thumbnail…');
      try { await localApi.productionThumbnails({ path, variants: [recipe] }); const details = await localApi.openProject(path); await onGenerated(details); onClose(); }
      catch (e) { setMessage(e.message); setApplying(false); }
      finally { setBusy(false); }
    })();
  }, [applying, saving]);
  const canApply = !readOnly && !saving && !busy && !applying && Boolean(recipe.mediaId) && (recipe.layout === 'hq' || Boolean(recipe.text?.trim()));

  const requestClose = () => { if (busy || applying) return; if (dirty && !readOnly) setAskDiscard(true); else onClose(); };

  const number = (name, current, change, min, max, step = 1) => <label key={name}>{name}<input type="number" min={min} max={max} step={step} value={current} onChange={e => { if (e.target.value !== '' && e.target.validity.valid) change(Number(e.target.value)); }}/></label>;
  const slider = ([key, name, min, max, neutral]) => { const current = grade[key] ?? neutral; return <div className="thumbnail-slider" key={key}><label htmlFor={`grade-${key}`}>{name}</label><output htmlFor={`grade-${key}`}>{Number(current).toFixed(2)}</output><input id={`grade-${key}`} type="range" min={min} max={max} step=".01" value={current} onChange={e => set('grade', { ...grade, [key]: Number(e.target.value) })}/></div>; };
  const activePreset = !recipe.grade ? 'original' : GRADE_PRESETS.find(([, , g]) => g && Object.entries(g).every(([k, v]) => k === 'preset' || recipe.grade[k] === v))?.[0];
  const chosenLayout = recipe.layout === 'hq' ? (recipe.text || recipe.question || pick === 'hq' ? 'hq' : 'imagem') : recipe.layout || 'palavra';
  const chooseLayout = id => {
    if (id === 'imagem') { patch({ layout: 'hq', text: '', question: undefined }); setPick('imagem'); }
    else if (id === 'hq') { set('layout', 'hq'); setPick('hq'); setTab('texto'); }
    else { set('layout', id); setTab('texto'); }
  };
  const images = media.filter(v => (v.kind === 'image' && !['thumbnail', 'character'].includes(v.role)) || v.id === recipe.mediaId);
  const textSize = recipe.layout === 'hq' ? { ...HQ_DEFAULTS.statement, ...recipe.hqBoxes?.statement }.size : recipe.textStyle?.size ?? 160;
  const setTextSize = next => recipe.layout === 'hq' ? set('hqBoxes', { ...recipe.hqBoxes, statement: { ...HQ_DEFAULTS.statement, ...recipe.hqBoxes?.statement, size: next } }) : set('textStyle', { ...recipe.textStyle, size: next });

  return <dialog ref={dialog} className="thumbnail-editor" aria-label={`Editar thumbnail ${label}`} onCancel={event => { event.preventDefault(); requestClose(); }}
    onClick={event => { if (event.target === dialog.current) requestClose(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); requestClose(); } }}>
    <div className="thumbnail-editor-frame">
      <header className="thumbnail-editor-top"><h2>{title}</h2><button type="button" className="icon-button" aria-label="Fechar editor" disabled={busy || applying} onClick={requestClose}><X/></button></header>
      <div className="thumbnail-editor-body">
        <div className="thumbnail-editor-stage">
          <div className="thumbnail-editor-canvas" style={{ width: size.width, height: size.height }}>
            <ThumbnailLivePreview path={path} project={project} media={media} recipe={recipe} width={size.width} height={size.height} selected={selected} onSelect={setSelected} onCommit={locked ? undefined : patch}/>
            {original && linkedId && <img className="thumbnail-editor-original" src={mediaUrl(path, linkedId)} alt="Thumbnail original, sem as edições"/>}
          </div>
          <div className="thumbnail-editor-compare">
            <span className="thumbnail-editor-badge">{original ? 'Antes' : 'Depois'}</span>
            <button type="button" className="button quiet" disabled={!linkedId}
              onPointerDown={() => setOriginal(true)} onPointerUp={() => setOriginal(false)} onPointerLeave={() => setOriginal(false)} onBlur={() => setOriginal(false)}
              onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); setOriginal(true); } }} onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') setOriginal(false); }}><Eye size={16} aria-hidden="true"/> Segurar para ver o original</button>
          </div>
          <p className="hint">Prévia aproximada; o PNG gerado é a referência.</p>
        </div>
        <aside className="thumbnail-editor-panel">
          {readOnly && <p className="thumbnail-editor-note locked" role="status"><Lock size={15} aria-hidden="true"/> Esta etapa está aprovada. Peça mudanças para editar.</p>}
          {!readOnly && mode === 'imagem' && <p className="thumbnail-editor-note" role="note">Esta thumbnail é um arquivo importado. Você está editando em cima dela; textos que já estão na imagem não podem ser movidos.</p>}
          {!readOnly && mode === 'branco' && <p className="thumbnail-editor-note" role="note">Ainda não há thumbnail vinculada. Escolha a imagem em destaque na aba Layout.</p>}
          <div className="thumbnail-editor-tabs" role="tablist" aria-label="Ajustes da thumbnail" onKeyDown={event => { const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; if (!step) return; event.preventDefault(); const ids = TABS.map(([id]) => id); const next = ids[(ids.indexOf(tab) + step + ids.length) % ids.length]; setTab(next); document.getElementById(`thumb-tab-${next}`)?.focus(); }}>
            {TABS.map(([id, name]) => <button key={id} type="button" role="tab" id={`thumb-tab-${id}`} aria-selected={tab === id} aria-controls={`thumb-panel-${id}`} tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>{name}</button>)}
          </div>
          <fieldset disabled={locked} className="thumbnail-editor-fields">
            {tab === 'filtro' && <div role="tabpanel" id="thumb-panel-filtro" aria-labelledby="thumb-tab-filtro" className="thumbnail-editor-tabpanel">
              <div className="thumbnail-presets" role="group" aria-label="Predefinições de filtro">{GRADE_PRESETS.map(([id, name, g]) => <button key={id} type="button" className="button quiet" aria-pressed={activePreset === id} onClick={() => set('grade', g)}>{name}</button>)}</div>
              <div className="thumbnail-sliders">{MAIN_SLIDERS.map(slider)}</div>
              <details><summary>Mais ajustes</summary><div className="thumbnail-sliders">{MORE_SLIDERS.map(slider)}</div></details>
              <div className="thumbnail-editor-actions"><button type="button" className="button quiet" disabled={!recipe.grade} onClick={() => set('grade', undefined)}>Restaurar</button></div>
            </div>}
            {tab === 'texto' && <div role="tabpanel" id="thumb-panel-texto" aria-labelledby="thumb-tab-texto" className="thumbnail-editor-tabpanel">
              <p className="hint">Arraste o texto na imagem.</p>
              <label>{recipe.layout === 'hq' ? 'Afirmação' : 'Palavra principal'}<input value={recipe.text || ''} onChange={e => set('text', e.target.value)}/></label>
              {recipe.layout === 'hq' && <label>Pergunta<input maxLength={60} value={recipe.question || ''} onChange={e => set('question', e.target.value || undefined)}/></label>}
              <label>Cor da palavra<select value={recipe.tone || 'amarelo'} onChange={e => set('tone', e.target.value)}>{['amarelo', 'vermelho', 'azul', 'branco', 'verde'].map(c => <option key={c}>{c}</option>)}</select></label>
              {number('Tamanho do texto', textSize, setTextSize, 20, 500)}
              {recipe.layout === 'palavra' && <div className="thumbnail-control-grid">{number('Altura da palavra principal', recipe.textY ?? .5, v => set('textY', v), .15, .85, .01)}{number('Posição horizontal da palavra principal', recipe.textX ?? .5, v => set('textX', v), .15, .85, .01)}</div>}
            </div>}
            {tab === 'layout' && <div role="tabpanel" id="thumb-panel-layout" aria-labelledby="thumb-tab-layout" className="thumbnail-editor-tabpanel">
              <label>Imagem em destaque<select value={recipe.mediaId || ''} onChange={e => set('mediaId', e.target.value || undefined)}><option value="">Escolher imagem</option>{images.map(v => <option key={v.id} value={v.id}>{v.name || v.uri?.split('/').at(-1) || v.id}</option>)}</select></label>
              <div className="thumbnail-layout-cards" role="group" aria-label="Layout">{LAYOUTS.map(([id, name, hint, Icon]) => <button key={id} type="button" aria-pressed={chosenLayout === id} onClick={() => chooseLayout(id)}><Icon size={22} aria-hidden="true"/><strong>{name}</strong><small>{hint}</small></button>)}</div>
              {number('Zoom da imagem', recipe.zoom ?? 1, v => set('zoom', v), .5, 3, .01)}
              <details><summary>Posição e tamanho da imagem</summary>
                <p className="hint">Medidas proporcionais a uma tela de 1280×720; a exportação mantém as proporções.</p>
                <div className="thumbnail-control-grid">{['x', 'y', 'width', 'height'].map((key, i) => number(['Posição horizontal', 'Posição vertical', 'Largura', 'Altura'][i], recipe.subject?.[key] ?? [192, 0, 896, 720][i], v => set('subject', { x: 192, y: 0, width: 896, height: 720, ...recipe.subject, [key]: v }), key === 'x' ? -1280 : key === 'y' ? -720 : 1, key === 'width' ? 2560 : key === 'height' ? 2160 : key === 'x' ? 1280 : 720))}</div>
              </details>
              {recipe.layout === 'hq' && <details><summary>Caixas de HQ</summary>
                {number('Intensidade do meio-tom', recipe.hqBoxes?.dots ?? .35, v => nested('hqBoxes', 'dots', v), 0, 1, .05)}
                {[['statement', 'Afirmação'], ['question', 'Pergunta']].map(([key, name]) => <details key={key}><summary>Caixa da {name.toLowerCase()}</summary><div className="thumbnail-control-grid">{[['x', 'Posição horizontal', 0, 1280, 1], ['y', 'Posição vertical', 0, 720, 1], ['width', 'Largura', 80, 1280, 1], ['size', 'Tamanho do texto', 20, 200, 1], ['rotate', 'Inclinação', -12, 12, .5]].map(([field, title2, min, max, step]) => number(`${title2} (${name.toLowerCase()})`, { ...HQ_DEFAULTS[key], ...recipe.hqBoxes?.[key] }[field], v => set('hqBoxes', { ...recipe.hqBoxes, [key]: { ...HQ_DEFAULTS[key], ...recipe.hqBoxes?.[key], [field]: v } }), min, max, step))}</div></details>)}
              </details>}
              {recipe.layout === 'palavra' && <>
                {project.character && <details><summary>Personagem do projeto</summary><label>Expressão<select value={recipe.humor || (recipe.pose ? 'feliz' : '')} onChange={e => patch({ humor: e.target.value || undefined, pose: undefined })}><option value="">Sem personagem</option>{['bravo', 'feliz', 'surpreso', 'tedio', 'confuso', 'piscada', 'determinado', 'triste'].map(v => <option key={v}>{v}</option>)}</select></label>
                  {(recipe.humor || recipe.pose) && <><label><input type="checkbox" checked={Boolean(recipe.characterPlacement)} onChange={e => set('characterPlacement', e.target.checked ? { x: .65, y: .5, height: .65 } : undefined)}/>Posição e escala livres</label>
                    {recipe.characterPlacement && <div className="thumbnail-control-grid">{number('Posição horizontal do personagem', recipe.characterPlacement.x, v => nested('characterPlacement', 'x', v), -1, 1.5, .01)}{number('Posição vertical do personagem', recipe.characterPlacement.y, v => nested('characterPlacement', 'y', v), -1, 1.5, .01)}{number('Altura do personagem', recipe.characterPlacement.height, v => nested('characterPlacement', 'height', v), .1, 2, .01)}</div>}</>}
                </details>}
                <details><summary>Fundo e textura</summary>
                  <label>Fundo<select value={recipe.background || 'preto'} onChange={e => patch({ background: e.target.value, backgroundMediaId: undefined, backgroundEffects: recipe.backgroundEffects || { blur: 3, brightness: .7, saturation: .65, vignette: .75 } })}><option value="quadrinhos">Quadrinhos</option><option value="preto">Escuro</option><option value="branco">Claro</option><option value="cena">Cena</option></select></label>
                  <label>Textura<select value={recipe.texture || 'tv'} onChange={e => patch({ texture: e.target.value, ...(e.target.value === 'halftone' && !recipe.halftone ? { halftone: { spacing: 9, radius: .3, opacity: .595, color: '#000000', full: true } } : {}) })}><option value="halftone">Meio-tom</option><option value="tv">TV</option><option value="nenhuma">Sem textura</option></select></label>
                  <div className="thumbnail-control-grid">
                    {number('Desfoque do fundo', recipe.backgroundEffects?.blur ?? 3, v => nested('backgroundEffects', 'blur', v), 0, 40)}
                    {number('Brilho do fundo', recipe.backgroundEffects?.brightness ?? .7, v => nested('backgroundEffects', 'brightness', v), 0, 2, .05)}
                    {number('Saturação do fundo', recipe.backgroundEffects?.saturation ?? .65, v => nested('backgroundEffects', 'saturation', v), 0, 2, .05)}
                    {number('Vinheta', recipe.backgroundEffects?.vignette ?? .75, v => nested('backgroundEffects', 'vignette', v), 0, 1, .05)}
                  </div>
                  {recipe.texture === 'halftone' && <details><summary>Ajustar o pontilhado</summary><div className="thumbnail-control-grid">
                    {number('Espaçamento dos pontos', recipe.halftone?.spacing ?? 9, v => nested('halftone', 'spacing', v), 3, 50)}
                    {number('Tamanho dos pontos', recipe.halftone?.radius ?? .3, v => nested('halftone', 'radius', v), .05, .45, .01)}
                    {number('Intensidade dos pontos', recipe.halftone?.opacity ?? .595, v => nested('halftone', 'opacity', v), 0, 1, .01)}
                  </div><label><input type="checkbox" checked={recipe.halftone?.full ?? recipe.background === 'quadrinhos'} onChange={e => nested('halftone', 'full', e.target.checked)}/>Pontilhado no fundo inteiro</label></details>}
                </details>
                <details><summary>Borda</summary>
                  <label><input type="checkbox" checked={Boolean(recipe.border?.width)} onChange={e => set('border', e.target.checked ? { width: 7, radius: 24, colors: ['#2676E8', '#2676E8', '#F5C518', '#E63946'], stops: [0, 20, 52, 88], angle: 115 } : undefined)}/>Borda colorida</label>
                  {recipe.border && <div className="thumbnail-control-grid">
                    {number('Espessura', recipe.border.width, v => nested('border', 'width', v), 0, 30)}
                    {number('Curva das quinas internas', recipe.border.radius ?? 24, v => nested('border', 'radius', v), 0, 120)}
                    {recipe.border.colors.map((color, i) => <label key={i}>Cor {i + 1}<input type="color" value={color} onChange={e => nested('border', 'colors', recipe.border.colors.map((v, j) => i === j ? e.target.value : v))}/></label>)}
                  </div>}
                </details>
                <details><summary>Texto complementar na frente</summary>
                  <label>Texto complementar na frente<input value={recipe.foregroundText?.text || ''} onChange={e => set('foregroundText', e.target.value ? { x: 330, y: 500, width: 560, size: 165, tone: recipe.tone || 'amarelo', ...recipe.foregroundText, text: e.target.value } : undefined)}/></label>
                  {recipe.foregroundText && <div className="thumbnail-control-grid">{['x', 'y', 'size'].map((key, i) => number(['Posição horizontal do texto', 'Posição vertical do texto', 'Tamanho do texto complementar'][i], recipe.foregroundText[key], v => nested('foregroundText', key, v), key === 'size' ? 20 : 0, key === 'x' ? 1280 : key === 'y' ? 720 : 300))}</div>}
                  <label><input type="checkbox" checked={Boolean(recipe.solidText)} onChange={e => set('solidText', e.target.checked)}/>Texto sólido à frente</label>
                </details>
              </>}
            </div>}
          </fieldset>
          <p className="thumbnail-editor-status" role="status">{message}</p>
        </aside>
      </div>
      <footer className="thumbnail-editor-footer">
        {askDiscard ? <div className="thumbnail-editor-discard" role="alertdialog" aria-label="Descartar alterações?"><span>Descartar as alterações desta thumbnail?</span>
          <button type="button" className="button quiet" onClick={() => setAskDiscard(false)}>Continuar editando</button>
          <button type="button" className="button danger" onClick={onClose}>Descartar</button></div>
          : <><button type="button" className="button quiet" disabled={busy || applying} onClick={requestClose}>Cancelar</button>
            <button type="button" className="button primary" disabled={!canApply} onClick={apply}>{busy || applying ? 'Gerando…' : short ? 'Aplicar e gerar' : `Aplicar e gerar ${label}`}</button></>}
      </footer>
    </div>
  </dialog>;
}
