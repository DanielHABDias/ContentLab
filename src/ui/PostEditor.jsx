import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Check, ClipboardCopy, FolderOpen, Images, Plus, Save, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { ConfirmDialog, useDialogFocus } from './Dialogs.jsx';
import { mediaUrl } from './MediaLibrary.jsx';
import { BACKGROUNDS, CARD_KINDS, LIMITS, POST_TYPES, RIGHTS, TONES, prune, visibleLength, withDefaults } from './post-types.js';
import { localApi } from './local-api.js';

const LETTERS = 'ABCD';
const PACK_HINTS = {
  'YouTube (nativo)': 'Na Comunidade do YouTube, crie o quiz ou a enquete e coloque cada imagem na sua opção; o texto de cada opção está em texto-youtube.txt.',
  'Instagram e Facebook (imagens)': 'Publique como carrossel, na ordem. As imagens pedem a resposta nos comentários.',
};

/** Tela de um post: tipo, conteúdo, biblioteca de imagens, vínculo opcional com um vídeo, geração e prévias. */
export function PostEditor({ id, onBack, onMissing }) {
  const [post, setPost] = useState(null); const [draft, setDraft] = useState(null);
  const [saveState, setSaveState] = useState('Salvo em disco'); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [generating, setGenerating] = useState(false); const [rights, setRights] = useState('pending'); const [projects, setProjects] = useState([]);
  const [dialog, setDialog] = useState(null); const [dragging, setDragging] = useState(false); const [importing, setImporting] = useState(false);
  const draftRef = useRef(null); const dirtyRef = useRef(false); const postRef = useRef(null); const timer = useRef(null); const saving = useRef(Promise.resolve());
  const busyRef = useRef(false); busyRef.current = generating || importing;
  const adopt = detail => { postRef.current = detail; setPost(detail); const next = { tipo: detail.tipo, conteudo: withDefaults(detail.tipo, structuredClone(detail.conteudo || {})) }; draftRef.current = next; dirtyRef.current = false; setDraft(next); };

  useEffect(() => {
    let live = true;
    localApi.postGet(id).then(detail => { if (live) adopt(detail); }).catch(issue => { if (!live) return; if (issue.code === 'POST_NOT_FOUND') onMissing(); else setError(issue.message); });
    localApi.listProjects().then(({ projects: list }) => { if (live) setProjects(list.filter(item => !['missing', 'invalid'].includes(item.status))); }).catch(() => {});
    // Ao vivo: se a IA (MCP) mudou o post e não há edição pendente, a tela acompanha.
    const poll = window.setInterval(async () => {
      if (dirtyRef.current || busyRef.current || !postRef.current) return;
      try { const latest = await localApi.postGet(id); if (live && !dirtyRef.current && !busyRef.current && latest.updatedAt !== postRef.current.updatedAt) adopt(latest); } catch { /* app offline: o aviso global cuida disso */ }
    }, 3000);
    return () => { live = false; window.clearInterval(poll); window.clearTimeout(timer.current); if (dirtyRef.current && draftRef.current) localApi.postSave({ id, tipo: draftRef.current.tipo, conteudo: prune(draftRef.current.conteudo) }).catch(() => {}); };
  }, [id]);

  const flush = () => {
    window.clearTimeout(timer.current);
    saving.current = saving.current.catch(() => {}).then(async () => {
      if (!dirtyRef.current) return;
      const snapshot = draftRef.current;
      try {
        const updated = await localApi.postSave({ id, tipo: snapshot.tipo, conteudo: prune(snapshot.conteudo) });
        postRef.current = updated; setPost(updated);
        if (draftRef.current === snapshot) { dirtyRef.current = false; setSaveState('Salvo em disco'); }
      } catch (issue) { setSaveState(`Erro ao salvar: ${issue.message}`); throw issue; }
    });
    return saving.current;
  };
  const change = patch => {
    const next = { ...draftRef.current, ...patch }; if (patch.tipo) next.conteudo = withDefaults(patch.tipo, next.conteudo); draftRef.current = next; dirtyRef.current = true; setDraft(next); setSaveState('Salvando…');
    window.clearTimeout(timer.current); timer.current = window.setTimeout(() => { flush().catch(() => {}); }, 700);
  };
  const edit = change2 => { const copy = structuredClone(draftRef.current.conteudo); change2(copy); change({ conteudo: copy }); };
  const act = async task => { setError(''); setNotice(''); try { return await task(); } catch (issue) { setError(issue.message); return null; } };

  if (!post || !draft) return <main id="main" className="workspace post-editor"><button className="text-button" onClick={onBack}><ArrowLeft size={16}/> Posts</button>{error ? <div className="notice error" role="alert">{error}</div> : <p className="empty-state" role="status">Carregando post…</p>}</main>;
  const { tipo, conteudo } = draft; const media = post.media; const linked = Boolean(post.link?.path);

  const generate = () => act(async () => {
    setGenerating(true);
    try { await flush(); const result = await localApi.postGenerate(id); adopt(result.post); setNotice(`Post gerado: ${result.post.generatedCount} ${result.post.generatedCount === 1 ? 'imagem' : 'imagens'} em 1080×1080.`); }
    finally { setGenerating(false); }
  });
  const report = result => { const failed = result.results?.filter(item => item.status === 'failed') || []; const done = result.imported + (result.updated || 0); setNotice(`${done} ${done === 1 ? 'imagem importada' : 'imagens importadas'}${result.duplicates ? `, ${result.duplicates} já estava${result.duplicates === 1 ? '' : 'm'} no post` : ''}.`); if (failed.length) setError(failed.map(item => `${String(item.source).split('/').at(-1)}: ${item.error}`).join(' · ')); };
  const importFromComputer = () => act(async () => {
    const choice = await localApi.chooseMedia('Importar imagens para o post', true, 'image'); if (!choice.paths?.length) return;
    setImporting(true); try { await flush(); const result = await localApi.postMediaImport({ id, sources: choice.paths, rights }); setPost(result); postRef.current = result; report(result); } finally { setImporting(false); }
  });
  const uploadFiles = files => act(async () => {
    const images = [...files].filter(file => /\.(png|jpe?g|webp)$/i.test(file.name)); if (!images.length) throw new Error('Escolha imagens PNG, JPG ou WEBP.');
    setImporting(true); const failed = [];
    try { for (const file of images) { try { const result = await localApi.postUpload({ id, file, rights }); postRef.current = result.post; setPost(result.post); } catch (issue) { failed.push(`${file.name}: ${issue.message}`); } } } finally { setImporting(false); }
    setNotice(`${images.length - failed.length} de ${images.length} ${images.length === 1 ? 'imagem enviada' : 'imagens enviadas'}.`); if (failed.length) setError(failed.join(' · '));
  });
  const importFromProject = (path, mediaIds) => act(async () => {
    setImporting(true); try { await flush(); const result = await localApi.postMediaImport({ id, fromProject: { path, mediaIds } }); setPost(result); postRef.current = result; setDialog(null); report(result); } finally { setImporting(false); }
  });
  const setMediaRights = (mediaId, value) => act(async () => { const updated = await localApi.postSave({ id, mediaRights: { [mediaId]: value } }); postRef.current = updated; setPost(updated); });
  const removeMedia = async item => { await flush(); const result = await localApi.postMediaRemove({ id, mediaId: item.id }); adopt(result); setDialog(null); setNotice(`“${item.name}” saiu do post${result.detached ? `; ${result.detached} ${result.detached === 1 ? 'uso foi retirado' : 'usos foram retirados'} do conteúdo` : ''}.`); };
  const setLink = path => act(async () => { await flush(); const updated = await localApi.postSave({ id, link: path ? { path } : null }); postRef.current = updated; setPost(updated); });
  const reveal = folder => act(async () => { await localApi.postReveal(id, folder); });
  const copyCaption = () => act(async () => { await copyText(post.legendaTexto); setNotice('Legenda copiada.'); });

  const cardEditors = (cards, { firstIsCover }) => cards.map((card, index) => <CardForm key={index} card={card} index={index} count={cards.length} firstIsCover={firstIsCover} media={media}
    onChange={patch => edit(copy => { copy.cards[index] = { ...copy.cards[index], ...patch }; })}
    onRemove={() => edit(copy => { copy.cards.splice(index, 1); })}
    onMove={step => edit(copy => { const [item] = copy.cards.splice(index, 1); copy.cards.splice(index + step, 0, item); })}/>);
  const cards = conteudo.cards || []; const options = conteudo.opcoes || []; const quiz = tipo === 'quiz'; const maxCards = tipo === 'divulgacao' ? LIMITS.carrosselCards - 1 : LIMITS.carrosselCards;
  const setField = key => value => edit(copy => { copy[key] = value; });

  return <main id="main" className="workspace post-editor">
    <button className="text-button" onClick={onBack}><ArrowLeft size={16}/> Posts</button>
    <header className="project-header"><div><span className="eyebrow">{POST_TYPES[tipo]?.label || tipo} · 1080×1080</span><h1>{post.name}</h1></div>
      <div className="header-actions"><span className="save-state" role="status"><Save size={15} aria-hidden="true"/>{saveState}</span><button className="button quiet" onClick={() => reveal('post')}><FolderOpen size={18} aria-hidden="true"/> Abrir pasta do post</button><button className="button primary" onClick={generate} disabled={generating || importing}><Sparkles size={18} aria-hidden="true"/> {generating ? 'Gerando…' : post.generated ? 'Gerar de novo' : 'Gerar post'}</button></div></header>
    <div aria-live="polite">{error && <div className="notice error" role="alert"><X size={16} aria-hidden="true"/><span>{error}</span></div>}{notice && <div className="notice" role="status"><span>{notice}</span></div>}{generating && <div className="notice info" role="status"><span>Gerando as imagens com o kit… leva alguns segundos por card. Você pode esperar nesta tela.</span></div>}</div>

    <section className="workflow-card post-form" aria-labelledby="post-type-title"><div className="section-title"><h2 id="post-type-title">Tipo de post</h2></div>
      <div className="post-type-grid" role="radiogroup" aria-labelledby="post-type-title">{Object.entries(POST_TYPES).map(([value, info]) => <label key={value} className={`post-type ${tipo === value ? 'active' : ''}`}><input type="radio" name="post-type" value={value} checked={tipo === value} onChange={() => change({ tipo: value })}/><strong>{info.label}</strong><small>{info.hint}</small></label>)}</div></section>

    <section className="workflow-card post-form" aria-labelledby="post-content-title"><div className="section-title"><h2 id="post-content-title">{{ carrossel: 'Cards do carrossel', divulgacao: 'Divulgação do vídeo', quiz: 'Pergunta e respostas do quiz', enquete: 'Pergunta e opções da enquete' }[tipo]}</h2></div>
      {tipo === 'carrossel' && <>
        <p className="hint">De 2 a {LIMITS.carrosselCards} cards. Um assunto por card, texto curto: tem que ler em 1 segundo no celular. Use *asteriscos* para pôr uma palavra em neon.</p>
        <ol className="post-cards">{cardEditors(cards, { firstIsCover: true })}</ol>
        <button className="button quiet" disabled={cards.length >= maxCards} onClick={() => edit(copy => { copy.cards = [...(copy.cards || []), {}]; })}><Plus size={16} aria-hidden="true"/> Adicionar card</button>{cards.length >= maxCards && <span className="hint"> Limite de {maxCards} cards.</span>}
      </>}
      {tipo === 'divulgacao' && <>
        <div className="post-grid-fields">
          <TextField label="Título do post" hint="A chamada principal do vídeo. Se ficar vazio, vale o título A do projeto vinculado." value={conteudo.titulo} limit={LIMITS.titulo} onChange={setField('titulo')}/>
          <ImageSelect label="Imagem do vídeo" value={conteudo.video?.midia || ''} media={media} emptyLabel={linked ? 'Thumbnail do projeto vinculado' : 'Escolha uma imagem do post'} onChange={value => edit(copy => { copy.video = { ...(copy.video || {}), midia: value }; })}/>
          {linked && !conteudo.video?.midia && <label>Qual thumbnail<select value={conteudo.video?.thumbnail || 'A'} onChange={event => edit(copy => { copy.video = { ...(copy.video || {}), thumbnail: event.target.value }; })}><option value="A">A</option><option value="B">B</option></select></label>}
          <TextField label="Chamada" hint="Padrão: ASSISTE AGORA." value={conteudo.video?.chamada} limit={40} onChange={value => edit(copy => { copy.video = { ...(copy.video || {}), chamada: value }; })}/>
          <TextField label="Selo" hint="Padrão: NOVO VÍDEO." value={conteudo.video?.selo} limit={18} onChange={value => edit(copy => { copy.video = { ...(copy.video || {}), selo: value }; })}/>
        </div>
        {!linked && !conteudo.video?.midia && <p className="notice info" role="status">Sem imagem: escolha uma imagem da biblioteca abaixo ou vincule um projeto de vídeo com thumbnail.</p>}
        <h3>Cards extras (opcional)</h3><p className="hint">Viram um carrossel depois do card principal, até {maxCards} cards.</p>
        {cards.length > 0 && <ol className="post-cards">{cardEditors(cards, { firstIsCover: false })}</ol>}
        <button className="button quiet" disabled={cards.length >= maxCards} onClick={() => edit(copy => { copy.cards = [...(copy.cards || []), {}]; })}><Plus size={16} aria-hidden="true"/> Adicionar card extra</button>
      </>}
      {(tipo === 'quiz' || tipo === 'enquete') && <>
        <TextField label="Pergunta" hint={quiz ? 'Curta, com uma resposta que dê vontade de comentar.' : 'Ex.: O que você prefere?'} value={conteudo.pergunta} limit={LIMITS.pergunta} onChange={setField('pergunta')}/>
        <fieldset className="post-options"><legend>{quiz ? 'Respostas (marque a certa)' : 'Opções'} · de {LIMITS.opcoes[0]} a {LIMITS.opcoes[1]}</legend>
          {options.map((option, index) => <div key={index} className="post-option">
            <strong aria-hidden="true">{LETTERS[index]}</strong>
            <TextField label={`${quiz ? 'Resposta' : 'Opção'} ${LETTERS[index]}`} value={option.texto} limit={quiz ? LIMITS.opcaoQuiz : LIMITS.opcaoEnquete} hint={quiz ? 'Limite de 30 caracteres no YouTube (resposta com imagem).' : 'Limite de 36 caracteres no YouTube (opção com imagem).'} onChange={value => edit(copy => { copy.opcoes[index].texto = value; })}/>
            <ImageSelect label={`Imagem da ${quiz ? 'resposta' : 'opção'} ${LETTERS[index]}`} value={option.midia || ''} media={media} emptyLabel={quiz ? 'Escolha automática (pelo nome do arquivo)' : 'Sem imagem (só texto)'} extra={quiz ? [] : [['auto', 'Escolha automática']]} onChange={value => edit(copy => { copy.opcoes[index].midia = value; })}/>
            <div className="post-option-side">{quiz && <label className="check"><input type="radio" name="resposta-certa" checked={Boolean(option.correta)} onChange={() => edit(copy => { copy.opcoes.forEach((item, other) => { item.correta = other === index; }); })}/> Resposta certa</label>}
              <button className="icon-button danger-hover" aria-label={`Remover ${quiz ? 'resposta' : 'opção'} ${LETTERS[index]}`} disabled={options.length <= LIMITS.opcoes[0]} onClick={() => edit(copy => { copy.opcoes.splice(index, 1); })}><Trash2 size={16} aria-hidden="true"/></button></div>
          </div>)}
          <button type="button" className="button quiet" disabled={options.length >= LIMITS.opcoes[1]} onClick={() => edit(copy => { copy.opcoes = [...(copy.opcoes || []), {}]; })}><Plus size={16} aria-hidden="true"/> Adicionar {quiz ? 'resposta' : 'opção'}</button>
        </fieldset>
        {quiz && <>
          <TextField label="Gabarito" multiline rows={3} hint="Explica a resposta certa: vai no texto do YouTube e no card de gabarito." value={conteudo.gabarito} limit={LIMITS.gabarito} onChange={setField('gabarito')}/>
          <label className="check"><input type="checkbox" checked={Boolean(conteudo.gabaritoCard)} onChange={event => edit(copy => { copy.gabaritoCard = event.target.checked; })}/> Gerar também o card de gabarito (Instagram e Facebook)</label>
        </>}
      </>}
    </section>

    <section className="workflow-card post-form" aria-labelledby="post-look-title"><div className="section-title"><h2 id="post-look-title">Aparência</h2></div>
      <div className="post-grid-fields">
        <label>Cor do neon<select value={conteudo.tom || ''} onChange={event => edit(copy => { copy.tom = event.target.value; })}>{Object.entries(TONES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Fundo<select value={conteudo.fundo || ''} onChange={event => edit(copy => { copy.fundo = event.target.value; })}>{Object.entries(BACKGROUNDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Pose do personagem<span className="field-hint">{linked ? 'Opcional: nome de uma pose do personagem do projeto vinculado.' : 'Só aparece com um projeto vinculado que tenha o personagem.'}</span><input value={conteudo.pose || ''} maxLength={60} autoComplete="off" onChange={event => edit(copy => { copy.pose = event.target.value; })}/></label>
      </div></section>

    <section className="workflow-card post-form" aria-labelledby="post-caption-title"><div className="section-title"><h2 id="post-caption-title">Legenda e hashtags</h2></div>
      <TextField label="Legenda" multiline rows={4} hint="Texto que acompanha o post. Vai para o arquivo legenda.txt." value={conteudo.legenda} limit={LIMITS.legenda} onChange={setField('legenda')}/>
      <label>Hashtags<span className="field-hint">Separe por espaço ou vírgula; o # é opcional.</span><input value={(conteudo.hashtags || []).join(' ')} autoComplete="off" onChange={event => edit(copy => { copy.hashtags = event.target.value.split(/[\s,]+/).map(tag => tag.replace(/^#+/, '')); })}/></label></section>

    <section className={`workflow-card post-form post-library ${dragging ? 'dragging' : ''}`} aria-labelledby="post-library-title" onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); uploadFiles(event.dataTransfer.files); }}>
      <div className="section-title"><div><h2 id="post-library-title">Imagens do post</h2><p className="hint">Biblioteca só deste post (PNG, JPG ou WEBP). Direitos pendentes bloqueiam a geração.</p></div><span>{media.length} {media.length === 1 ? 'imagem' : 'imagens'}</span></div>
      <div className="post-import">
        <label className="mode-select">Direitos das novas imagens <select value={rights} onChange={event => setRights(event.target.value)}>{Object.entries(RIGHTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button className="button primary" onClick={importFromComputer} disabled={importing}><Plus size={17} aria-hidden="true"/> Importar do computador</button>
        <label className="button quiet file-button"><Upload size={16} aria-hidden="true"/> Enviar pelo navegador<input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={event => { uploadFiles(event.target.files); event.target.value = ''; }}/></label>
        <button className="button quiet" onClick={() => setDialog({ kind: 'project' })} disabled={importing || !projects.length} title={projects.length ? '' : 'Nenhum projeto de vídeo disponível'}><Images size={16} aria-hidden="true"/> Usar mídia de um projeto</button>
      </div>
      <p className="hint">Também dá para soltar imagens aqui.</p>
      {media.length ? <ul className="post-media" aria-label="Imagens do post">{media.map(item => <li key={item.id}>
        <img src={item.url} alt={`Imagem ${item.name}`} loading="lazy"/>
        <span><strong title={item.name}>{item.name}</strong><small>{item.metadata?.width}×{item.metadata?.height} · {item.id}</small></span>
        <label>Direitos<select aria-label={`Direitos de ${item.name}`} value={item.rights} onChange={event => setMediaRights(item.id, event.target.value)}>{Object.entries(RIGHTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button className="icon-button danger-hover" aria-label={`Remover ${item.name}`} onClick={() => setDialog({ kind: 'remove', item })}><Trash2 size={16} aria-hidden="true"/></button>
      </li>)}</ul> : <div className="empty-state"><strong>Nenhuma imagem no post.</strong><span>Importe do computador, envie pelo navegador, solte aqui ou use uma mídia de um projeto de vídeo.</span></div>}
    </section>

    <section className="workflow-card post-form" aria-labelledby="post-link-title"><div className="section-title"><h2 id="post-link-title">Projeto de vídeo vinculado</h2><span>Opcional</span></div>
      <p className="hint">O post existe sem vídeo. O vínculo só serve para puxar a thumbnail da divulgação e o personagem do projeto.</p>
      <label>Projeto<select value={post.link?.path || ''} onChange={event => setLink(event.target.value)}><option value="">Nenhum (post independente)</option>{post.link?.path && !projects.some(item => item.path === post.link.path) && <option value={post.link.path}>{post.link.title || post.link.path}</option>}{projects.map(item => <option key={item.path} value={item.path}>{item.title}</option>)}</select></label>
      {post.link?.problem && <p className="notice error" role="alert">O projeto vinculado não abre: {post.link.problem}. Troque ou remova o vínculo.</p>}</section>

    <PostResult post={post} generating={generating} onReveal={reveal} onCopy={copyCaption}/>
    {dialog?.kind === 'project' && <ProjectMediaDialog projects={projects} onClose={() => setDialog(null)} onImport={importFromProject}/>}
    {dialog?.kind === 'remove' && <ConfirmDialog title="Remover imagem" message={`Tirar “${dialog.item.name}” do post? Os cards e as opções que a usam ficam sem imagem. O arquivo original no seu computador não é tocado.`} confirm="Remover" onClose={() => setDialog(null)} onConfirm={() => act(() => removeMedia(dialog.item))}/>}
  </main>;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* sem permissão de área de transferência: usa o plano B */ }
  const area = document.createElement('textarea'); area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0'; document.body.append(area); area.select();
  const ok = document.execCommand?.('copy'); area.remove(); if (!ok) throw new Error('Não consegui copiar; selecione o texto da legenda e copie à mão.');
}

function TextField({ label, hint, value = '', limit, onChange, multiline = false, rows = 3 }) {
  const count = visibleLength(value); const over = limit && count > limit; const countId = useId();
  const Control = multiline ? 'textarea' : 'input';
  return <label className="post-field">{label}{hint && <span className="field-hint">{hint}</span>}
    <Control value={value} rows={multiline ? rows : undefined} autoComplete="off" aria-invalid={over || undefined} aria-describedby={limit ? countId : undefined} onChange={event => onChange(event.target.value)}/>
    {limit && <small id={countId} className={`char-count ${over ? 'over' : ''}`}>{count}/{limit}{over ? ' · passou do limite' : ''}</small>}</label>;
}

function ImageSelect({ label, value, media, emptyLabel, extra = [], onChange }) {
  const picked = media.find(item => item.id === value);
  return <div className="image-select"><label>{label}<select value={value} onChange={event => onChange(event.target.value)}><option value="">{emptyLabel}</option>{extra.map(([id, text]) => <option key={id} value={id}>{text}</option>)}{media.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}{value && value !== 'auto' && !picked && <option value={value}>{value} (ausente)</option>}</select></label>
    {picked && <img src={picked.url} alt={`Prévia: ${picked.name}`} loading="lazy"/>}</div>;
}

function CardForm({ card, index, count, firstIsCover, media, onChange, onRemove, onMove }) {
  const last = index === count - 1;
  const kind = card.card || (firstIsCover && index === 0 ? 'capa' : 'conteudo');
  const heading = `Card ${index + 1} · ${CARD_KINDS[kind] || kind}`;
  return <li className="post-card-form"><div className="section-title"><h3>{heading}</h3>
    <div className="take-actions"><button className="icon-button" aria-label={`Subir card ${index + 1}`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp size={16} aria-hidden="true"/></button><button className="icon-button" aria-label={`Descer card ${index + 1}`} disabled={last} onClick={() => onMove(1)}><ArrowDown size={16} aria-hidden="true"/></button><button className="icon-button danger-hover" aria-label={`Remover card ${index + 1}`} onClick={onRemove}><Trash2 size={16} aria-hidden="true"/></button></div></div>
    <div className="post-grid-fields">
      <label>Tipo do card<select value={card.card || ''} aria-label={`Tipo do card ${index + 1}`} onChange={event => onChange({ card: event.target.value })}>{Object.entries(CARD_KINDS).map(([value, text]) => <option key={value} value={value}>{value ? text : `Automático (${CARD_KINDS[kind]})`}</option>)}</select></label>
      {kind !== 'citacao' && <TextField label={`Título do card ${index + 1}`} hint={kind === 'capa' ? 'O gancho: até ~6 palavras. *palavra* fica em neon.' : undefined} value={card.titulo} limit={LIMITS.titulo} onChange={value => onChange({ titulo: value })}/>}
      {(kind === 'conteudo' || kind === 'citacao') && <TextField label={kind === 'citacao' ? `Frase do card ${index + 1}` : `Texto do card ${index + 1}`} multiline rows={2} value={card.texto} limit={LIMITS.texto} onChange={value => onChange({ texto: value })}/>}
      {kind === 'lista' && <label className="post-field">Itens do card {index + 1}<span className="field-hint">Um por linha, até 5, até 60 caracteres cada.</span><textarea rows={4} value={(card.itens || []).join('\n')} onChange={event => onChange({ itens: event.target.value.split('\n') })}/></label>}
      {kind === 'citacao' && <TextField label={`Autor do card ${index + 1}`} hint="Para falas reais, cite a fonte." value={card.autor} limit={40} onChange={value => onChange({ autor: value })}/>}
      {kind === 'fecho' && <TextField label={`Chamada do card ${index + 1}`} hint="Ex.: SEGUE O CANAL, COMENTA, SALVA." value={card.chamada} limit={40} onChange={value => onChange({ chamada: value })}/>}
      {(kind === 'capa' || kind === 'conteudo') && <ImageSelect label={`Imagem do card ${index + 1}`} value={card.midia || ''} media={media} emptyLabel="Sem imagem" onChange={value => onChange({ midia: value })}/>}
    </div></li>;
}

function ProjectMediaDialog({ projects, onClose, onImport }) {
  const [projectPath, setProjectPath] = useState(''); const [images, setImages] = useState([]); const [chosen, setChosen] = useState(new Set()); const [error, setError] = useState(''); const [loading, setLoading] = useState(false); const [busy, setBusy] = useState(false);
  const ref = useDialogFocus(onClose, busy);
  const pick = async path => {
    setProjectPath(path); setImages([]); setChosen(new Set()); setError(''); if (!path) return;
    setLoading(true); try { const details = await localApi.openProject(path); setImages(details.project.media.filter(item => item.kind === 'image')); } catch (issue) { setError(issue.message); } finally { setLoading(false); }
  };
  const toggle = mediaId => setChosen(previous => { const next = new Set(previous); if (next.has(mediaId)) next.delete(mediaId); else next.add(mediaId); return next; });
  return <div className="dialog-backdrop" role="presentation"><form ref={ref} className="dialog post-project-dialog" role="dialog" aria-modal="true" aria-labelledby="project-media-title" onSubmit={async event => { event.preventDefault(); setBusy(true); try { await onImport(projectPath, [...chosen]); } finally { setBusy(false); } }}>
    <div className="section-title"><h2 id="project-media-title">Usar mídia de um projeto</h2><button type="button" className="icon-button" aria-label="Fechar" disabled={busy} onClick={onClose}><X aria-hidden="true"/></button></div>
    <label>Projeto<select value={projectPath} onChange={event => pick(event.target.value)}><option value="">Escolha um projeto</option>{projects.map(item => <option key={item.path} value={item.path}>{item.title}</option>)}</select></label>
    <div aria-live="polite">{error && <div className="notice error" role="alert">{error}</div>}{loading && <p className="hint" role="status">Carregando imagens…</p>}</div>
    {projectPath && !loading && (images.length ? <ul className="post-media pick" aria-label="Imagens do projeto">{images.map(item => <li key={item.id}><label className="check"><input type="checkbox" checked={chosen.has(item.id)} onChange={() => toggle(item.id)}/><img src={mediaUrl(projectPath, item.id)} alt="" loading="lazy"/><span>{item.name || item.id}</span></label></li>)}</ul> : !error && <p className="empty-state">Este projeto não tem imagens importadas.</p>)}
    <p className="hint">As imagens são copiadas para o post, com os mesmos direitos que têm no projeto.</p>
    <div className="dialog-actions"><button type="button" className="button quiet" disabled={busy} onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy || !chosen.size}>{busy ? 'Copiando…' : chosen.size ? `Copiar ${chosen.size} ${chosen.size === 1 ? 'imagem' : 'imagens'}` : 'Copiar imagens'}</button></div>
  </form></div>;
}

function PostResult({ post, generating, onReveal, onCopy }) {
  const generated = post.generated;
  return <section className="workflow-card post-result" aria-labelledby="post-result-title" aria-busy={generating}>
    <div className="section-title"><div><h2 id="post-result-title">Prévias geradas</h2>{generated && <p className="hint">1080×1080, gerado em {new Date(generated.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.</p>}</div>
      {generated && <div className="header-actions"><button className="button quiet" onClick={onCopy} disabled={!post.legendaTexto}><ClipboardCopy size={17} aria-hidden="true"/> Copiar legenda</button><button className="button quiet" onClick={() => onReveal('output')}><FolderOpen size={17} aria-hidden="true"/> Abrir pasta dos arquivos</button></div>}</div>
    {!generated ? <div className="empty-state"><strong>Nada gerado ainda.</strong><span>Preencha o conteúdo e use “Gerar post”. As imagens aparecem aqui.</span></div> : <>
      {post.stale && <div className="notice info" role="status"><span>O conteúdo mudou depois desta geração. Gere de novo para atualizar as imagens.</span></div>}
      {generated.pacotes.map(pack => <div key={pack.nome} className="post-pack"><h3>{pack.nome}</h3>{PACK_HINTS[pack.nome] && <p className="hint">{PACK_HINTS[pack.nome]}</p>}
        <ul className="post-previews" aria-label={`Imagens: ${pack.nome}`}>{pack.arquivos.map(file => <li key={file.name}><a href={file.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${file.name} em tamanho real`}><img src={`${file.url}&v=${encodeURIComponent(generated.at)}`} alt={`Prévia ${file.name}`} loading="lazy" width="1080" height="1080"/></a><small>{file.name.split('/').at(-1)}</small></li>)}</ul></div>)}
      {generated.escolhasAutomaticas?.length > 0 && <div className="post-pack"><h3>Imagens escolhidas automaticamente</h3><ul className="hint">{generated.escolhasAutomaticas.map(item => <li key={item.opcao}>{item.opcao} ({item.texto}): {post.media.find(entry => entry.id === item.midia)?.name || item.midia} — {item.motivo}</li>)}</ul></div>}
      {post.legendaTexto && <details className="post-caption"><summary>Ver legenda e hashtags</summary><pre>{post.legendaTexto}</pre></details>}
    </>}
  </section>;
}
