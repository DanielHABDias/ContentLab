import { useEffect, useMemo, useRef, useState } from 'react';
import { Thumbnail as RemotionThumbnail } from '@remotion/player';
import { Thumbnail } from '../motion/kit/Thumbnail';
import { HQ_DEFAULTS, hqBoxesWithCharacter } from '../core/thumbnail.js';
import { localApi } from './local-api.js';
import { previewInputs } from './thumbnail-preview-inputs.js';

const W = 1280; const H = 720;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round = value => Math.round(value * 1000) / 1000;

/** Carrega a Anton do kit uma vez, para a prévia usar a mesma fonte do render. */
function useKitFont() {
  useEffect(() => {
    if (typeof FontFace === 'undefined' || typeof document === 'undefined' || [...document.fonts].some(face => face.family.replace(/["']/g, '') === 'Anton')) return;
    new FontFace('Anton', `url(${localApi.brandFileUrl('font', 'anton')})`).load().then(font => document.fonts.add(font)).catch(() => {});
  }, []);
}

/** Alças da receita: caixa em 1280×720 e, para cada gesto, o patch calculado sempre a partir do valor do início do arraste. */
export function handlesOf(recipe) {
  const list = []; const r = recipe || {};
  if (r.layout === 'palavra') {
    const x = r.textX ?? .5; const y = r.textY ?? .5;
    list.push({ id: 'palavra', label: 'Palavra', box: { x: x * W - 450, y: y * H - 120, w: 900, h: 240 }, move: (dx, dy) => ({ textX: round(clamp(x + dx / W, .15, .85)), textY: round(clamp(y + dy / H, .15, .85)) }) });
  }
  if (r.foregroundText) {
    const t = r.foregroundText;
    list.push({ id: 'foregroundText', label: 'Texto da frente', box: { x: t.x, y: t.y, w: t.width, h: t.size }, move: (dx, dy) => ({ foregroundText: { ...t, x: round(clamp(t.x + dx, 0, W)), y: round(clamp(t.y + dy, 0, H)) } }) });
  }
  if (r.subject) {
    const s = r.subject;
    list.push({ id: 'subject', label: 'Assunto', box: { x: s.x, y: s.y, w: s.width, h: s.height }, resizable: true,
      move: (dx, dy) => ({ subject: { ...s, x: round(s.x + dx), y: round(s.y + dy) } }),
      resize: (dx, dy) => ({ subject: { ...s, width: round(Math.max(20, s.width + dx)), height: round(Math.max(20, s.height + dy)) } }) });
  }
  if (r.characterPlacement) {
    const c = r.characterPlacement; const h = c.height * H;
    list.push({ id: 'characterPlacement', label: 'Personagem', box: { x: c.x * W, y: c.y * H, w: h * .5, h }, move: (dx, dy) => ({ characterPlacement: { ...c, x: round(clamp(c.x + dx / W, -1, 1.5)), y: round(clamp(c.y + dy / H, -1, 1.5)) } }) });
  }
  if (r.layout === 'hq') {
    for (const [key, label] of [['statement', 'Afirmação'], ['question', 'Pergunta']]) {
      if (key === 'question' ? !r.question : !String(r.text || '').trim()) continue;
      const boxes = hqBoxesWithCharacter(r.hqBoxes, r.characterCorner || r.side || 'esquerda', r.humor || r.pose);
      const b = { ...HQ_DEFAULTS[key], ...boxes?.[key] };
      list.push({ id: `hq.${key}`, label, box: { x: b.x, y: b.y, w: b.width, h: b.size * 2.4 }, move: (dx, dy) => ({ hqBoxes: { ...r.hqBoxes, [key]: { ...b, x: round(clamp(b.x + dx, 0, W)), y: round(clamp(b.y + dy, 0, H)) } } }) });
    }
  }
  return list;
}

/** Aplica o patch da alça sobre a receita (mesmo formato entregue ao onCommit). */
const merge = (recipe, patch) => ({ ...recipe, ...patch });

/**
 * Prévia ao vivo da thumbnail (aproximada: o PNG do servidor é a referência) com alças arrastáveis.
 * `onCommit(patch)` recebe os campos novos da receita e só dispara no pointerup; durante o arraste o estado é local e mantém o filtro de cor.
 */
export function ThumbnailLivePreview({ path, project, media, recipe, width = 640, height = 360, onCommit, selected, onSelect }) {
  useKitFont();
  const root = useRef(null); const drag = useRef(null);
  const [live, setLive] = useState(null);
  const base = recipe || {};
  const shown = useMemo(() => live ? merge(base, live) : base, [base, live]);
  const effective = shown;
  const { inputProps } = useMemo(() => previewInputs(path, media ? { ...project, media } : project, effective), [path, project, media, effective]);
  const handles = handlesOf(shown);

  const scale = () => ({ x: W / (root.current?.clientWidth || width), y: H / (root.current?.clientHeight || height) });
  const begin = (event, handle, mode) => {
    if (event.button) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture?.(event.pointerId);
    onSelect?.(handle.id);
    drag.current = { handle: handlesOf(base).find(item => item.id === handle.id) || handle, mode, x: event.clientX, y: event.clientY, patch: null };
  };
  const move = event => {
    const state = drag.current; if (!state) return;
    const s = scale(); const dx = (event.clientX - state.x) * s.x; const dy = (event.clientY - state.y) * s.y;
    state.patch = (state.mode === 'resize' ? state.handle.resize : state.handle.move)(dx, dy);
    setLive(state.patch);
  };
  const end = commit => event => {
    const state = drag.current; if (!state) return; drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setLive(null);
    if (commit && state.patch) onCommit?.(state.patch);
  };

  return <div className="thumbnail-live" ref={root} style={{ position: 'relative', width, height, touchAction: 'none' }}>
    <RemotionThumbnail component={Thumbnail} inputProps={inputProps} durationInFrames={1} fps={30} compositionWidth={W} compositionHeight={H} frameToDisplay={0} style={{ width: '100%', height: '100%' }}/>
    <div className="thumbnail-handles" style={{ position: 'absolute', inset: 0 }}>
      {handles.map(handle => <div key={handle.id} role="button" tabIndex={0} aria-label={`Mover ${handle.label}`} aria-pressed={selected === handle.id} data-handle={handle.id}
        onPointerDown={event => begin(event, handle, 'move')} onPointerMove={move} onPointerUp={end(true)} onPointerCancel={end(false)}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect?.(handle.id); } }}
        style={{ position: 'absolute', left: `${handle.box.x / W * 100}%`, top: `${handle.box.y / H * 100}%`, width: `${handle.box.w / W * 100}%`, height: `${handle.box.h / H * 100}%`, outline: selected === handle.id ? '2px solid #4da3ff' : '1px dashed rgba(255,255,255,.55)', cursor: 'move', boxSizing: 'border-box' }}>
        {handle.resizable && <div role="button" tabIndex={-1} aria-label={`Redimensionar ${handle.label}`} data-handle={`${handle.id}-resize`}
          onPointerDown={event => begin(event, handle, 'resize')} onPointerMove={move} onPointerUp={end(true)} onPointerCancel={end(false)}
          style={{ position: 'absolute', right: -6, bottom: -6, width: 12, height: 12, background: '#4da3ff', border: '1px solid #fff', cursor: 'nwse-resize' }}/>}
      </div>)}
    </div>
  </div>;
}
