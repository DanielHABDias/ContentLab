import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { localApi } from './local-api.js';
import { packagingVariants } from '../core/workflow.js';
import { CINEMA_GRADE, HQ_DEFAULTS } from '../core/thumbnail.js';
import { ThumbnailLivePreview } from './ThumbnailLivePreview.jsx';

const GRADE_SLIDERS = [['contrast', 'Contraste', .5, 2, 1], ['saturation', 'Saturação', 0, 2, 1], ['brightness', 'Brilho', .5, 1.5, 1], ['curve', 'Curva', 0, 1, 0], ['warmth', 'Calor', 0, 1, 0], ['teal', 'Azul-petróleo', 0, 1, 0], ['sharpen', 'Nitidez', 0, 1, 0], ['vignette', 'Vinheta da cor', 0, 1, 0]];
const previewSize = vertical => {
  const w = Math.max(320, (globalThis.innerWidth || 1280) - 420 - 64); const h = Math.max(240, (globalThis.innerHeight || 800) - 150);
  return vertical ? { width: Math.round(Math.min(w, h * 9 / 16)), height: Math.round(Math.min(w * 16 / 9, h)) } : { width: Math.round(Math.min(w, h * 16 / 9)), height: Math.round(Math.min(w * 9 / 16, h)) };
};

/** Editor em tela cheia de uma versão da thumbnail. A receita fica na embalagem; UI, MCP e render usam os mesmos campos. */
export function ThumbnailEditor({ path, project, value, media, label = 'A', onChange, onGenerated, onClose, readOnly, saving }) {
  const labels = packagingVariants(project); const [busy, setBusy] = useState(false); const [message, setMessage] = useState(''); const [selected, setSelected] = useState(null);
  const dialog = useRef(null); const [size, setSize] = useState(() => previewSize(project.aspectRatio === '9:16'));
  useLayoutEffect(() => { const d = dialog.current; if (d.open) return; if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); return () => { if (d.open) d.close?.(); }; }, []);
  useEffect(() => { const resize = () => setSize(previewSize(project.aspectRatio === '9:16')); window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize); }, [project.aspectRatio]);
  const recipes = value.thumbnailVariants || [];
  const recipe = recipes.find(v => v.label === label) || { label, text: '', layout: 'palavra', background: 'preto', texture: 'nenhuma' };
  const patch = changes => onChange('thumbnailVariants', [...recipes.filter(v => v.label !== label), { ...recipe, ...changes }]);
  const set = (key, next) => patch({[key]:next});
  const nested = (key, field, next) => set(key, { ...recipe[key], [field]: next });
  const number = (name, current, change, min, max, step = 1) => <label key={name}>{name}<input type="number" min={min} max={max} step={step} value={current} onChange={e => { if(e.target.value !== '' && e.target.validity.valid) change(Number(e.target.value)); }}/></label>;
  const grade = recipe.grade || {};
  const generate = async () => { setBusy(true); setMessage('Gerando thumbnail…'); try { await localApi.productionThumbnails({ path, variants: [recipe] }); await onGenerated(await localApi.openProject(path)); setMessage(labels.length === 1 ? 'Thumbnail atualizada.' : `Thumbnail ${label} atualizada.`); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const close = () => { if (!busy) onClose(); };
  const canGenerate = !saving && recipe.text?.trim() && recipe.mediaId;
  return <dialog ref={dialog} className="thumbnail-editor" aria-label={`Editar thumbnail ${label}`} onCancel={event => { event.preventDefault(); close(); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <header className="thumbnail-editor-top"><h2>{labels.length === 1 ? 'Thumbnail do Short' : `Thumbnail ${label}`}</h2><button type="button" className="icon-button" aria-label="Fechar editor" disabled={busy} onClick={close}><X/></button></header>
    <div className="thumbnail-editor-body">
      <div className="thumbnail-editor-stage"><ThumbnailLivePreview path={path} project={project} media={media} recipe={recipe} width={size.width} height={size.height} selected={selected} onSelect={setSelected} onCommit={readOnly ? undefined : patch}/><p className="hint">Prévia aproximada; o PNG gerado é a referência.</p></div>
      <aside className="thumbnail-editor-panel"><fieldset disabled={readOnly || busy}>
        <section><h3>Cor e filtro</h3>
          <div className="thumbnail-control-grid">{GRADE_SLIDERS.map(([key, name, min, max, neutral]) => <label key={key}>{name}<input type="range" min={min} max={max} step=".01" value={grade[key] ?? neutral} onChange={e => set('grade', { ...grade, [key]: Number(e.target.value) })}/></label>)}</div>
          <div className="thumbnail-editor-actions"><button type="button" className="button quiet" onClick={() => set('grade', { ...CINEMA_GRADE, ...grade, preset: 'cinema' })}>Look cinematográfico</button><button type="button" className="button quiet" disabled={!recipe.grade} onClick={() => set('grade', undefined)}>Remover filtro</button></div>
        </section>
        <section><h3>Composição</h3>
    <label>Imagem em destaque<select value={recipe.mediaId || ''} onChange={e => set('mediaId', e.target.value || undefined)}><option value="">Escolher imagem</option>{media.filter(v => v.kind === 'image' && !['thumbnail', 'character'].includes(v.role)).map(v => <option key={v.id} value={v.id}>{v.name || v.uri.split('/').at(-1)}</option>)}</select></label>
    <label>Composição<select value={recipe.layout || 'palavra'} onChange={e => set('layout', e.target.value)}><option value="palavra">Palavra atravessando o personagem</option><option value="centro">Rosto no centro</option><option value="lado">Texto ao lado</option><option value="hq">Caixinhas de HQ</option></select></label>
    {recipe.layout === 'hq' && <>
      {number('Zoom da imagem',recipe.zoom ?? 1,v => set('zoom',v),.5,3,.01)}
      {number('Intensidade do meio-tom',recipe.hqBoxes?.dots ?? .35,v => nested('hqBoxes','dots',v),0,1,.05)}
      {[['statement','Afirmação'],['question','Pergunta']].map(([key,name]) => <details key={key}><summary>Caixa da {name.toLowerCase()}</summary><div className="thumbnail-control-grid">{[['x','Posição horizontal',0,1280,1],['y','Posição vertical',0,720,1],['width','Largura',80,1280,1],['size','Tamanho do texto',20,200,1],['rotate','Inclinação',-12,12,.5]].map(([field,title,min,max,step]) => number(`${title} (${name.toLowerCase()})`,{...HQ_DEFAULTS[key],...recipe.hqBoxes?.[key]}[field],v => set('hqBoxes',{...recipe.hqBoxes,[key]:{...HQ_DEFAULTS[key],...recipe.hqBoxes?.[key],[field]:v}}),min,max,step))}</div></details>)}
    </>}
    {recipe.layout === 'palavra' && <>
      {project.character && <details><summary>Personagem do projeto</summary><label>Expressão<select value={recipe.humor || (recipe.pose ? 'feliz' : '')} onChange={e => patch({humor:e.target.value || undefined,pose:undefined})}><option value="">Sem personagem</option>{['bravo','feliz','surpreso','tedio','confuso','piscada','determinado','triste'].map(v => <option key={v}>{v}</option>)}</select></label>
      {(recipe.humor || recipe.pose) && <><label><input type="checkbox" checked={Boolean(recipe.characterPlacement)} onChange={e => set('characterPlacement',e.target.checked ? {x:.65,y:.5,height:.65}:undefined)}/>Posição e escala livres</label>
      {recipe.characterPlacement && <div className="thumbnail-control-grid">{number('Posição horizontal do personagem',recipe.characterPlacement.x,v=>nested('characterPlacement','x',v),-1,1.5,.01)}{number('Posição vertical do personagem',recipe.characterPlacement.y,v=>nested('characterPlacement','y',v),-1,1.5,.01)}{number('Altura do personagem',recipe.characterPlacement.height,v=>nested('characterPlacement','height',v),.1,2,.01)}</div>}</>}
      </details>}
      <label>Fundo<select value={recipe.background || 'preto'} onChange={e => patch({background:e.target.value,backgroundMediaId:undefined,backgroundEffects:recipe.backgroundEffects || {blur:3,brightness:.7,saturation:.65,vignette:.75}})}><option value="quadrinhos">Quadrinhos</option><option value="preto">Escuro</option><option value="branco">Claro</option></select></label>
      <label>Textura<select value={recipe.texture || 'tv'} onChange={e => patch({texture:e.target.value,...(e.target.value==='halftone'&&!recipe.halftone?{halftone:{spacing:9,radius:.3,opacity:.595,color:'#000000',full:true}}:{})})}><option value="halftone">Meio-tom</option><option value="tv">TV</option><option value="nenhuma">Sem textura</option></select></label>
      <div className="thumbnail-control-grid">
        {number('Desfoque do fundo',recipe.backgroundEffects?.blur ?? 3,v => nested('backgroundEffects','blur',v),0,40)}
        {number('Brilho do fundo',recipe.backgroundEffects?.brightness ?? .7,v => nested('backgroundEffects','brightness',v),0,2,.05)}
        {number('Saturação do fundo',recipe.backgroundEffects?.saturation ?? .65,v => nested('backgroundEffects','saturation',v),0,2,.05)}
        {number('Vinheta',recipe.backgroundEffects?.vignette ?? .75,v => nested('backgroundEffects','vignette',v),0,1,.05)}
      </div>
      {recipe.texture === 'halftone' && <details><summary>Ajustar o pontilhado</summary><div className="thumbnail-control-grid">
        {number('Espaçamento dos pontos',recipe.halftone?.spacing ?? 9,v => nested('halftone','spacing',v),3,50)}
        {number('Tamanho dos pontos',recipe.halftone?.radius ?? .3,v => nested('halftone','radius',v),.05,.45,.01)}
        {number('Intensidade dos pontos',recipe.halftone?.opacity ?? .595,v => nested('halftone','opacity',v),0,1,.01)}
      </div><label><input type="checkbox" checked={recipe.halftone?.full ?? recipe.background==='quadrinhos'} onChange={e => nested('halftone','full',e.target.checked)}/>Pontilhado no fundo inteiro</label></details>}
      <label><input type="checkbox" checked={Boolean(recipe.border?.width)} onChange={e => set('border', e.target.checked ? {width:7,radius:24,colors:['#2676E8','#2676E8','#F5C518','#E63946'],stops:[0,20,52,88],angle:115} : undefined)}/>Borda colorida</label>
      {recipe.border && <div className="thumbnail-control-grid">
        {number('Espessura',recipe.border.width,v => nested('border','width',v),0,30)}
        {number('Curva das quinas internas',recipe.border.radius ?? 24,v => nested('border','radius',v),0,120)}
        {recipe.border.colors.map((color,i) => <label key={i}>Cor {i+1}<input type="color" value={color} onChange={e => nested('border','colors',recipe.border.colors.map((v,j) => i===j?e.target.value:v))}/></label>)}
      </div>}
      <label>Texto complementar na frente<input value={recipe.foregroundText?.text || ''} onChange={e => set('foregroundText', e.target.value ? {x:330,y:500,width:560,size:165,tone:recipe.tone || 'amarelo',...recipe.foregroundText,text:e.target.value} : undefined)}/></label>
      {recipe.foregroundText && <details><summary>Ajustar o texto complementar</summary><div className="thumbnail-control-grid">{['x','y','size'].map((key,i) => number(['Posição horizontal do texto','Posição vertical do texto','Tamanho do texto'][i],recipe.foregroundText[key],v => nested('foregroundText',key,v),key==='size'?20:0,key==='x'?1280:key==='y'?720:300))}</div></details>}
      <label><input type="checkbox" checked={Boolean(recipe.solidText)} onChange={e => set('solidText', e.target.checked)}/>Texto sólido à frente</label>
      {number('Zoom da imagem',recipe.zoom ?? 1,v => set('zoom',v),.5,3,.01)}
      <details><summary>Posição e tamanho da imagem</summary><p className="hint">Medidas proporcionais a uma tela de 1280×720; a exportação mantém as proporções.</p><div className="thumbnail-control-grid">{['x','y','width','height'].map((key,i) => number(['Posição horizontal','Posição vertical','Largura','Altura'][i],recipe.subject?.[key] ?? [192,0,896,720][i],v => set('subject',{x:192,y:0,width:896,height:720,...recipe.subject,[key]:v}),key==='x'?-1280:key==='y'?-720:1,key==='width'?2560:key==='height'?2160:key==='x'?1280:720))}</div></details>
    </>}
    </section>
        <section><h3>Texto</h3>
          <label>Palavra principal<input value={recipe.text || ''} onChange={e => set('text', e.target.value)}/></label>
          {recipe.layout === 'hq' && <label>Pergunta<input maxLength={60} value={recipe.question || ''} onChange={e => set('question', e.target.value || undefined)}/></label>}
          <label>Cor da palavra<select value={recipe.tone || 'amarelo'} onChange={e => set('tone', e.target.value)}>{['amarelo','vermelho','azul','branco','verde'].map(c => <option key={c}>{c}</option>)}</select></label>
          {recipe.layout === 'palavra' && <div className="thumbnail-control-grid">{number('Altura da palavra principal',recipe.textY ?? .5,v => set('textY',v),.15,.85,.01)}{number('Posição horizontal da palavra principal',recipe.textX ?? .5,v => set('textX',v),.15,.85,.01)}</div>}
        </section>
        <button type="button" className="button primary" disabled={!canGenerate} onClick={generate}>{busy?'Gerando…':`Gerar somente ${label}`}</button>
      </fieldset><p role="status">{message || (saving?'Salvando ajustes…':'Os ajustes ficam salvos com esta thumbnail.')}</p></aside>
    </div>
  </dialog>;
}
