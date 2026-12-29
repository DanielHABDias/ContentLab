import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { ChevronDown, Pause, Play, X } from 'lucide-react';
import { VisiblePreview } from './VisiblePreview.jsx';
import { localApi } from './local-api.js';
import { MotionKnowledgePanel } from './MotionKnowledgePanel.jsx';

const ScenePlayer = lazy(() => import('./KitPreview.jsx').then(module => ({ default: module.ScenePlayer })));
const PostPreview = lazy(() => import('./KitPreview.jsx').then(module => ({ default: module.PostPreview })));
const BackgroundPlayer = lazy(() => import('./KitPreview.jsx').then(module => ({ default: module.BackgroundPlayer })));

const COLOR_LABELS = { amarelo: 'Amarelo', vermelho: 'Vermelho', azul: 'Azul', branco: 'Branco', tinta: 'Tinta' };
const TINTED = new Set(['espiral', 'meio-tom', 'solido', 'gradiente', 'grade-neon']);

/** Carrega a Anton do kit uma vez, para as prévias usarem a mesma fonte do render. */
function useKitFont() {
  useEffect(() => {
    if (typeof FontFace === 'undefined' || [...document.fonts].some(face => face.family.replace(/["']/g, '') === 'Anton')) return;
    new FontFace('Anton', `url(${localApi.brandFileUrl('font', 'anton')})`).load().then(font => document.fonts.add(font)).catch(() => {});
  }, []);
}

/** Botão que mostra/esconde uma região (aria-expanded + aria-controls); recolhido por padrão. */
function Disclosure({ id, label, hint, open, onToggle, children }) {
  return <div className={`docs-disclosure ${open ? 'open' : ''}`}>
    <button type="button" className="docs-disclosure-toggle" aria-expanded={open} aria-controls={id} onClick={onToggle}><ChevronDown size={16} aria-hidden="true"/><span>{label}</span>{hint && <small>{hint}</small>}</button>
    <div id={id} role="region" aria-label={label} hidden={!open}>{open && children}</div>
  </div>;
}

const firstSentence = text => { const value = String(text || '').trim(); const cut = value.search(/[.!?](\s|$)/); return cut > 0 && cut < 160 ? value.slice(0, cut + 1) : value.length > 160 ? `${value.slice(0, 157)}…` : value; };
const pretty = value => JSON.stringify(value, null, 2);

/** Pacote de personagem: o que vai na pasta, os campos do catálogo em tabela e um exemplo legível. */
function CharacterDocs({ character }) {
  const [json, setJson] = useState(false);
  const example = character.exemplo;
  const poses = Object.entries(example?.poses || {});
  const pacote = String(character.pacote || '').replace(/\s*\(\{[\s\S]*?\}\)/, '');
  return <div className="character-docs">
    <h3>Pacote de personagem</h3>
    <p className="hint">{character.uso}</p>
    <p className="hint">Importado no projeto com <code>character_import</code>: {pacote.replace(/^pasta/, 'uma pasta').replace(/,\s*importada.*$/, '')}, com os direitos confirmados.</p>
    <ul className="package-files" aria-label="Arquivos do pacote">
      <li><strong translate="no">poses/*.png</strong><span>Um PNG por pose, com fundo transparente.</span></li>
      <li><strong translate="no">catalogo.json</strong><span>Descreve cada pose: arquivos, gesto e tons de fala.</span></li>
    </ul>
    {character.tons?.length > 0 && <><h4>Tons da fala</h4><p className="tone-list">{character.tons.map(tone => <span key={tone} className="tone" translate="no">{tone}</span>)}</p></>}
    {character.campos?.length > 0 && <><h4>Campos do catalogo.json</h4>
      <div className="docs-table-wrap"><table className="docs-table"><caption className="sr-only">Campos do catalogo.json</caption><thead><tr><th scope="col">Campo</th><th scope="col">Tipo</th><th scope="col">Uso</th></tr></thead>
        <tbody>{character.campos.map(field => <tr key={field.campo}><th scope="row" translate="no"><code>{field.campo}</code>{field.obrigatorio && <small className="required">obrigatório</small>}</th><td>{field.tipo}</td><td>{field.uso}</td></tr>)}</tbody></table></div></>}
    {poses.length > 0 && <><h4>Exemplo de pacote</h4>
      <div className="docs-table-wrap"><table className="docs-table"><caption className="sr-only">Poses do exemplo</caption><thead><tr><th scope="col">Pose</th><th scope="col">Arquivos</th><th scope="col">Gesto</th><th scope="col">Tons</th></tr></thead>
        <tbody>{poses.map(([name, pose]) => <tr key={name}><th scope="row" translate="no">{name}{pose.especial && <small className="required">especial: {(pose.gatilhos || []).join(', ')}</small>}</th><td translate="no">{pose.arquivos.join(', ')}</td><td>{pose.gesto}</td><td><span className="tone-list">{(pose.tons || []).map(tone => <span key={tone} className="tone" translate="no">{tone}</span>)}</span></td></tr>)}</tbody></table></div>
      <Disclosure id="docs-character-json" label="Ver catalogo.json de exemplo" open={json} onToggle={() => setJson(value => !value)}><pre className="docs-code" tabIndex={0}><code>{pretty(example)}</code></pre></Disclosure></>}
  </div>;
}

/** Documentação do kit de motion: cenas tocando ao vivo, fundos com cor, sons e regras. */
export function DocsScreen({ onBack }) {
  const [docs, setDocs] = useState(null); const [error, setError] = useState(''); const [playing, setPlaying] = useState(null); const audio = useRef(null);
  const [animatedBackground, setAnimatedBackground] = useState(null);
  const [scene, setScene] = useState(null); const [query, setQuery] = useState(''); const [vertical, setVertical] = useState(false); const [tint, setTint] = useState('amarelo');
  const [rulesOpen, setRulesOpen] = useState(false); const [openPosts, setOpenPosts] = useState(() => new Set());
  useKitFont();
  useEffect(() => { localApi.brandDocs().then(value => { setDocs(value); setScene(value.scenes.find(item => item.example)?.id || null); }).catch(issue => setError(issue.message)); return () => audio.current?.pause(); }, []);
  const play = name => {
    setError('');
    if (audio.current) { audio.current.pause(); audio.current = null; }
    if (playing === name) { setPlaying(null); return; }
    const sound = new Audio(localApi.brandFileUrl('sfx', name)); audio.current = sound; setPlaying(name);
    sound.onended = () => setPlaying(current => (current === name ? null : current));
    sound.play().catch(() => { setPlaying(null); setError(`Não deu para tocar “${name}”. Confira o som do computador e tente de novo.`); });
  };
  const header = <header className="project-header"><div><span className="eyebrow">Kit de motion</span><h1>Documentação</h1>{docs && <p className="hint">O que todo projeto traz no modo composição: cenas, fundos, sons e regras.</p>}</div>{docs && <button className="button quiet" onClick={onBack}>Voltar</button>}</header>;
  if (!docs) return <main id="main" className="workspace docs">{header}{error ? <div className="notice error" role="alert"><X size={16}/>{error}</div> : <p className="empty-state" role="status">Carregando documentação…</p>}</main>;
  const selected = docs.scenes.find(item => item.id === scene) || docs.scenes[0];
  const needle = query.trim().toLowerCase(); const shown = needle ? docs.scenes.filter(item => item.id.toLowerCase().includes(needle)) : docs.scenes;
  const loading = <p className="empty-state" role="status">Carregando prévia…</p>;
  return <main id="main" className="workspace docs">
    {header}
    <nav className="docs-index" aria-label="Seções da documentação"><a href="#docs-knowledge">Memória de edição</a><a href="#docs-scenes">Cenas</a><a href="#docs-posts">Posts</a><a href="#docs-backgrounds">Fundos</a><a href="#docs-sfx">Sons</a><a href="#docs-rules">Legenda e som</a></nav>
    <div aria-live="polite">{error && <div className="notice error" role="alert"><X size={16}/>{error}</div>}</div>

    <MotionKnowledgePanel/>
    <section className="workflow-card" aria-labelledby="docs-scenes"><div className="section-title"><h2 id="docs-scenes">Cenas do kit</h2><span>{docs.scenes.length} cenas</span></div>
      <p className="hint">Escolha uma cena na lista para ver o exemplo tocando e o que ela faz. No vídeo, as cenas usam as mídias e o personagem do projeto.</p>
      <div className="scene-docs">
        <div className="scene-picker">
          <input type="search" className="scene-search" aria-label="Buscar cena" placeholder="Buscar cena" value={query} onChange={event => setQuery(event.target.value)}/>
          <ul className="scene-picker-list" aria-label="Cenas do kit">{shown.map(item => <li key={item.id}><button type="button" className={`scene-pick ${item.id === scene ? 'active' : ''}`} aria-current={item.id === scene ? 'true' : undefined} onClick={() => setScene(item.id)}><span translate="no">{item.id}</span>{!item.example && <small>sem prévia</small>}</button></li>)}
            {!shown.length && <li className="hint">Nenhuma cena com esse nome.</li>}</ul>
        </div>
        {selected && <div className="scene-stage">
          <div className="scene-stage-head"><h3 translate="no">{selected.id}</h3>
            <div className="segmented" role="group" aria-label="Formato da prévia"><button type="button" aria-pressed={!vertical} onClick={() => setVertical(false)}>16:9</button><button type="button" aria-pressed={vertical} onClick={() => setVertical(true)}>9:16 Short</button></div></div>
          {selected.example ? <div className="docs-player" aria-label={`Prévia da cena ${selected.id}`}><VisiblePreview vertical={vertical}><Suspense fallback={loading}><ScenePlayer key={`${selected.id}-${vertical}`} scene={selected.scene || selected.id} props={selected.example} vertical={vertical} seconds={selected.seconds}/></Suspense></VisiblePreview></div> : <p className="empty-state">Esta cena não tem prévia ao vivo.</p>}
          <p className="scene-desc">{selected.use}</p>
        </div>}
      </div>
      <h3>Humores</h3><p className="hint">Escolhem a pose do personagem do projeto pelo tom da fala.</p><p className="tone-list">{docs.moods.map(mood => <span key={mood} className="tone" translate="no">{mood}</span>)}</p>
      {docs.character && <CharacterDocs character={docs.character}/>}
    </section>

    {docs.posts?.length > 0 && <section className="workflow-card" aria-labelledby="docs-posts"><div className="section-title"><h2 id="docs-posts">Posts 1:1</h2><span>{docs.posts.length} cards</span></div>
      <p className="hint">Cards do carrossel, da divulgação de vídeo, do quiz e da enquete (1080×1080, para YouTube Comunidade, Instagram e Facebook). Os posts têm a própria aba, <strong>Posts</strong>, na barra lateral ao lado de Projetos: crie um post, escolha o tipo, preencha os cards ou as respostas, importe as imagens e use Gerar post. Cada post é independente de projetos de vídeo (o vínculo com um vídeo é opcional e só puxa a thumbnail da divulgação e o personagem). A IA faz o mesmo pelas ferramentas post_list, post_media_import e post_generate. O Content Lab só gera os arquivos; quem publica é você.</p>
      {docs.postRules?.length > 0 && <Disclosure id="docs-post-rules" label={`Regras dos posts (${docs.postRules.length})`} open={rulesOpen} onToggle={() => setRulesOpen(value => !value)}><ul className="docs-rules">{docs.postRules.map(rule => <li key={rule}>{rule}</li>)}</ul></Disclosure>}
      <div className="docs-toolbar"><button type="button" className="mini-button" onClick={() => setOpenPosts(openPosts.size === docs.posts.length ? new Set() : new Set(docs.posts.map(card => card.id)))}>{openPosts.size === docs.posts.length ? 'Recolher todos' : 'Expandir todos'}</button><span className="hint">Clique no nome do card para ver o uso, as props e o exemplo.</span></div>
      <ul className="post-docs-list">{docs.posts.map(card => { const open = openPosts.has(card.id); const toggle = () => setOpenPosts(current => { const next = new Set(current); if (!next.delete(card.id)) next.add(card.id); return next; }); const props = Object.entries(card.props || {});
        return <li key={card.id} className={`post-doc ${open ? 'open' : ''}`}>
          <div className="post-doc-preview"><VisiblePreview><Suspense fallback={loading}><PostPreview props={card.example}/></Suspense></VisiblePreview></div>
          <div className="post-doc-body">
            <button type="button" className="docs-disclosure-toggle" aria-expanded={open} aria-controls={`post-doc-${card.id}`} onClick={toggle}><ChevronDown size={16} aria-hidden="true"/><strong translate="no">{card.id}</strong></button>
            <p className="hint post-doc-summary">{firstSentence(card.use)}</p>
            <div id={`post-doc-${card.id}`} role="region" aria-label={`Detalhes do card ${card.id}`} hidden={!open}>{open && <>
              <p className="scene-desc">{card.use}</p>
              {props.length > 0 && <div className="docs-table-wrap"><table className="docs-table"><caption className="sr-only">Props do card {card.id}</caption><thead><tr><th scope="col">Prop</th><th scope="col">O que faz</th></tr></thead><tbody>{props.map(([name, text]) => <tr key={name}><th scope="row" translate="no"><code>{name}</code></th><td>{String(text)}</td></tr>)}</tbody></table></div>}
              {card.example && <><h4>Exemplo</h4><pre className="docs-code" tabIndex={0}><code>{pretty(card.example)}</code></pre></>}
            </>}</div>
          </div>
        </li>; })}</ul>
    </section>}

    <section className="workflow-card" aria-labelledby="docs-backgrounds"><div className="section-title"><h2 id="docs-backgrounds">Fundos</h2><span>{docs.backgrounds.length} fundos</span></div>
      <fieldset className="docs-colors"><legend>Cor (muda espiral, meio-tom e solido)</legend>
        {docs.colors.map(color => <label key={color} className="check"><input type="radio" name="kit-color" value={color} checked={tint === color} onChange={() => setTint(color)}/> {COLOR_LABELS[color] || color}</label>)}
        <label className="check">Outra <input type="color" aria-label="Outra cor" value={/^#[0-9a-f]{6}$/i.test(tint) ? tint : '#2676e8'} onChange={event => setTint(event.target.value)}/></label>
      </fieldset>
      <p className="hint">As prévias começam paradas. Anime um fundo por vez para conferir o movimento.</p>
      <ul className="background-grid">{docs.backgrounds.map(kind => <li key={kind}><VisiblePreview><Suspense fallback={loading}><BackgroundPlayer kind={kind} tint={TINTED.has(kind) ? tint : undefined} playing={animatedBackground === kind}/></Suspense></VisiblePreview><strong translate="no">{kind === 'halftone' ? 'Half-Tone' : kind}</strong><button type="button" className="mini-button" aria-pressed={animatedBackground === kind} aria-label={`${animatedBackground === kind ? 'Pausar' : 'Animar'} fundo ${kind}`} onClick={() => setAnimatedBackground(current => current === kind ? null : kind)}>{animatedBackground === kind ? <Pause size={14} aria-hidden="true"/> : <Play size={14} aria-hidden="true"/>} {animatedBackground === kind ? 'Pausar' : 'Animar'}</button></li>)}</ul>
    </section>

    <section className="workflow-card" aria-labelledby="docs-sfx"><div className="section-title"><h2 id="docs-sfx">Sons do kit</h2><span>{docs.sfx.length} sons</span></div>
      <p className="hint">Clique para ouvir. Cada som marca um evento na tela; o plano automático já põe o som certo.</p>
      <ul className="sfx-grid">{docs.sfx.map(item => <li key={item.name}><button className={`sfx-button ${playing === item.name ? 'playing' : ''}`} aria-pressed={playing === item.name} disabled={!item.available} onClick={() => play(item.name)}>{playing === item.name ? <Pause size={16} aria-hidden="true"/> : <Play size={16} aria-hidden="true"/>}<span translate="no">{item.name}</span></button><small>{item.available ? item.use : 'Arquivo ausente em assets/kit/sfx.'}</small><small className="origin">{item.origin}</small></li>)}</ul>
    </section>

    <section className="workflow-card" aria-labelledby="docs-rules"><div className="section-title"><h2 id="docs-rules">Legenda e som</h2></div>
      <h3>Legenda</h3><ul className="docs-rules">{docs.captions.map(rule => <li key={rule}>{rule}</li>)}</ul>
      <h3>Som</h3><ul className="docs-rules">{docs.sound.map(rule => <li key={rule}>{rule}</li>)}</ul>
      <details><summary>Todas as regras do kit ({docs.rules.length})</summary><ul className="docs-rules">{docs.rules.map(rule => <li key={rule}>{rule}</li>)}</ul></details>
    </section>
  </main>;
}
