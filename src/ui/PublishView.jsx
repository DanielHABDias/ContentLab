import { useEffect, useRef, useState } from 'react';
import { AudioLines, ArrowLeft, Check, Copy, Download, Film, FolderOpen, Image as ImageIcon, Loader2, PencilLine, Tag, Type, AlignLeft } from 'lucide-react';
import { localApi } from './local-api.js';
import { mediaUrl } from './MediaLibrary.jsx';
import { outputUrl } from './MotionStudio.jsx';
import { packagingVariants } from '../core/workflow.js';
import { PLATFORMS, platformCopy } from '../core/platforms.js';
import { ProductionIdTag, PublicationControl, PublishedBadge, ScheduledBadge, stateOf } from './Publication.jsx';

/** O projeto chegou ao fim da edição: a tela de apresentação substitui o fluxo ao abrir. */
export const isProjectFinished = project => project.stages.some(stage => stage.id === 'edit' && stage.state === 'approved');

/** Copia para a área de transferência; sem a API (contexto inseguro), cai no execCommand. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text }); area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select(); const ok = document.execCommand('copy'); area.remove(); return ok;
  }
}

function CopyButton({ text, label }) {
  const [state, setState] = useState('idle'); const timer = useRef(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => { const ok = await copyText(text); setState(ok ? 'done' : 'error'); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setState('idle'), 1800); };
  return <button type="button" className={`copy-button ${state}`} disabled={!text} onClick={copy} aria-label={`Copiar ${label}`}>
    {state === 'done' ? <Check size={15} aria-hidden="true"/> : <Copy size={15} aria-hidden="true"/>}
    <span aria-live="polite">{state === 'done' ? 'Copiado' : state === 'error' ? 'Não copiou' : 'Copiar'}</span>
  </button>;
}

function OpenFolder({ projectPath, folder, label }) {
  const [busy, setBusy] = useState(false);
  const open = async () => { setBusy(true); try { await localApi.revealOutput(projectPath, folder); } catch { /* a pasta ainda não existe */ } finally { setBusy(false); } };
  return <button type="button" className="button quiet" disabled={busy} onClick={open}>{busy ? <Loader2 size={17} className="spin" aria-hidden="true"/> : <FolderOpen size={17} aria-hidden="true"/>} {label}</button>;
}

function useLatestRender(projectPath, revision) {
  const [outputs, setOutputs] = useState(null);
  useEffect(() => { let active = true; localApi.productionOutputs(projectPath).then(value => active && setOutputs(value)).catch(() => active && setOutputs({ renders: [], thumbnails: [] })); return () => { active = false; }; }, [projectPath, revision]);
  return outputs;
}

/**
 * Apresentação do vídeo pronto: as thumbnails com os títulos (A e B no vídeo longo; no Short, um título e uma thumbnail), a descrição, as tags e o vídeo final,
 * tudo com um botão de copiar. Só leitura; "Editar projeto" volta ao fluxo de etapas.
 */
export function PublishView({ details, busy = false, onSetPublication, onBack, onEdit }) {
  const { project, path } = details;
  const packaging = project.creative?.packaging || {};
  const media = project.media || [];
  const outputs = useLatestRender(path, project.revision);
  const latest = outputs?.renders?.[0];
  const vertical = project.aspectRatio === '9:16';
  const reviewed = project.stages.find(stage => stage.id === 'review')?.state === 'approved';
  const labels = packagingVariants(project); const single = labels.length === 1;
  const variants = labels.map(label => [label, packaging[`title${label}`], packaging[`thumbnail${label}`] || (label === 'A' ? packaging.thumbnailMediaId : null)]).filter(([, title, thumb]) => title || thumb);
  const hasThumb = id => id && media.some(item => item.id === id);
  return <main id="main" className={`workspace publish-view ${vertical ? 'portrait-project' : ''}`}>
    <button className="text-button" aria-label="Voltar aos projetos" onClick={onBack}><ArrowLeft size={16}/> Projetos</button>
    <header className="publish-hero">
      <div>
        <span className="eyebrow"><ProductionIdTag id={project.productionId}/>{vertical ? 'Short · 9:16' : `Vídeo longo · ${project.aspectRatio}`}</span>
        <h1>{project.title}</h1>
        {project.publication?.published ? (stateOf(project) === 'scheduled' ? <ScheduledBadge at={project.publication.publishedAt}/> : <PublishedBadge at={project.publication.publishedAt}/>) : <span className={`publish-status ${reviewed ? 'ready' : ''}`}><Check size={14} aria-hidden="true"/> {reviewed ? 'Pronto para publicar' : 'Edição concluída'}</span>}
      </div>
      <div className="publish-actions">
        {onSetPublication && <PublicationControl project={project} busy={busy} onSet={onSetPublication} showBadge={false}/>}
        <OpenFolder projectPath={path} folder="output" label="Pasta do vídeo"/>
        <button type="button" className="button primary" onClick={onEdit}><PencilLine size={17} aria-hidden="true"/> Editar projeto</button>
      </div>
    </header>

    <section className="publish-section" aria-labelledby="publish-variants">
      <div className="publish-heading"><h2 id="publish-variants"><ImageIcon size={19} aria-hidden="true"/> {single ? 'Título e thumbnail' : 'Títulos e thumbnails'}</h2><OpenFolder projectPath={path} folder="thumbnails" label="Pasta das thumbnails"/></div>
      <div className={`publish-variants ${vertical ? 'vertical' : ''}`}>
        {variants.map(([label, title, thumb]) => <article className="publish-variant" key={label}>
          <div className="publish-thumb">{hasThumb(thumb) ? <img src={mediaUrl(path, thumb)} alt={single ? 'Thumbnail' : `Thumbnail ${label}`}/> : <span>{single ? 'Sem thumbnail' : `Sem thumbnail ${label}`}</span>}{!single && <span className="variant-tag">{label}</span>}</div>
          <div className="publish-variant-body">
            <span className="field-label"><Type size={14} aria-hidden="true"/> {single ? 'Título' : `Título ${label}`}</span>
            <p className="publish-title">{title || '—'}</p>
            <div className="publish-variant-actions">
              <CopyButton text={title} label={single ? 'título' : `título ${label}`}/>
              {hasThumb(thumb) && <a className="copy-button" href={mediaUrl(path, thumb)} download={single ? 'thumbnail.png' : `thumbnail-${label}.png`}><Download size={15} aria-hidden="true"/><span>Baixar thumbnail</span></a>}
            </div>
          </div>
        </article>)}
      </div>
    </section>

    {PLATFORMS.map(platform => {
      const copy = platformCopy(packaging, platform.id);
      const youtube = platform.id === 'youtube';
      const tags = copy.tags.split(youtube ? ',' : /[\s,]+/).map(tag => tag.trim()).filter(Boolean);
      return <section className="publish-section" key={platform.id} aria-labelledby={`publish-${platform.id}`}>
        <div className="publish-heading"><h2 id={`publish-${platform.id}`}><AlignLeft size={19} aria-hidden="true"/> {platform.label}</h2><div className="publish-variant-actions">
          <CopyButton text={copy.description} label={youtube ? 'descrição' : `legenda ${platform.label}`}/>
          {tags.length > 0 && <CopyButton text={copy.tags} label={youtube ? 'tags' : `hashtags ${platform.label}`}/>}
        </div></div>
        {copy.description ? <pre className="publish-text">{copy.description}</pre> : <p className="empty-state">Sem descrição ainda.</p>}
        {tags.length > 0 && <ul className="publish-tags"><li className="tags-icon" aria-hidden="true"><Tag size={14}/></li>{tags.map(tag => <li key={tag}>{tag}</li>)}</ul>}
      </section>;
    })}

    <section className="publish-section" aria-labelledby="publish-video">
      <div className="publish-heading"><h2 id="publish-video"><Film size={19} aria-hidden="true"/> Vídeo final</h2>{latest && <span className="muted">{latest.name}</span>}</div>
      {!outputs ? <p className="empty-state">Carregando o vídeo…</p> : latest ? <video className={`publish-video ${vertical ? 'vertical' : ''}`} controls preload="metadata" src={outputUrl(path, latest.name, latest.modifiedAt)} aria-label="Vídeo final"/> : <p className="empty-state">Nenhum vídeo renderizado ainda.</p>}
    </section>

    {(outputs?.secondaryAudio || []).length > 0 && <section className="publish-section" aria-labelledby="publish-audio">
      <div className="publish-heading"><h2 id="publish-audio"><AudioLines size={19} aria-hidden="true"/> Áudio secundário</h2><span className="muted">Só o arquivo: suba como faixa de outro idioma</span></div>
      {outputs.secondaryAudio.map(track => <div className="publish-audio" key={track.language}>
        <span className="field-label">{track.language === 'en' ? 'Inglês' : 'Português'}</span>
        <audio controls preload="metadata" src={outputUrl(path, track.name, track.createdAt)} aria-label={`Áudio secundário ${track.language}`}/>
        <a className="copy-button" href={outputUrl(path, track.name, track.createdAt)} download={`audio-${track.language}.wav`}><Download size={15} aria-hidden="true"/><span>Baixar</span></a>
        {track.outdated && <p className="empty-state">O vídeo mudou depois deste áudio. Gere de novo.</p>}
      </div>)}
    </section>}
  </main>;
}
