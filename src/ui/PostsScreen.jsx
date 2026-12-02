import { useEffect, useRef, useState } from 'react';
import { Images, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ConfirmDialog, useDialogFocus } from './Dialogs.jsx';
import { PostEditor } from './PostEditor.jsx';
import { POST_TYPES } from './post-types.js';
import { formatDate } from './ProjectManagement.jsx';
import { localApi } from './local-api.js';

/** Aba Posts: lista de posts 1:1 (independentes de projetos de vídeo) e, ao abrir um, o editor. */
export function PostsScreen({ initialId = null }) {
  const [posts, setPosts] = useState([]); const [directory, setDirectory] = useState(''); const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(''); const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState(initialId); const [dialog, setDialog] = useState(null);
  const refresh = async () => {
    try { const result = await localApi.postList(); setPosts(result.posts); setDirectory(result.directory || ''); setError(''); }
    catch (issue) { setError(issue.message); } finally { setLoaded(true); }
  };
  useEffect(() => {
    if (openId) return undefined;
    refresh(); const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [openId]);
  if (openId) return <PostEditor id={openId} onBack={() => setOpenId(null)} onMissing={() => { setOpenId(null); setError('Esse post não existe mais.'); }}/>;
  const created = async ({ name, tipo }) => { const post = await localApi.postCreate({ name, tipo }); setDialog(null); setOpenId(post.id); };
  const renamed = async (post, name) => { await localApi.postSave({ id: post.id, name }); setDialog(null); setStatus(`Post renomeado para “${name}”.`); await refresh(); };
  const deleted = async post => { try { await localApi.postDelete(post.id); setDialog(null); setStatus(`“${post.name}” foi movido para a lixeira.`); await refresh(); } catch (issue) { setDialog(null); setError(issue.message); } };
  return <main id="main" className="project-home posts-screen">
    <header className="home-header"><div><span className="eyebrow">Imagens 1:1 · YouTube Comunidade, Instagram e Facebook</span><h1><Images size={28} aria-hidden="true"/> Posts</h1><p>Carrossel, divulgação de vídeo, quiz e enquete. Cada post tem a sua pasta e as suas imagens, sem depender de um projeto de vídeo. O Content Lab só gera os arquivos; você publica.</p></div><button className="button primary" onClick={() => setDialog({ kind: 'new' })}><Plus size={19} aria-hidden="true"/> Novo post</button></header>
    <div aria-live="polite">{error && <div className="notice error" role="alert"><X size={16} aria-hidden="true"/><span>{error}</span></div>}{status && <div className="notice" role="status"><span>{status}</span></div>}</div>
    <section aria-labelledby="posts-title"><div className="section-title"><h2 id="posts-title">Seus posts</h2><span>{posts.length} {posts.length === 1 ? 'post' : 'posts'}</span></div>
      {!loaded ? <p className="empty-state" role="status">Carregando posts…</p> : posts.length ? <ul className="post-grid" aria-label="Posts">{posts.map(post => <li key={post.id} className="post-card">
        <button className="post-open" onClick={() => setOpenId(post.id)} aria-label={`Abrir ${post.name}`}>
          <span className="post-cover" aria-hidden="true">{post.cover ? <img src={post.cover} alt="" loading="lazy"/> : <Images size={34}/>}</span>
          <strong>{post.name}</strong>
          <small>{POST_TYPES[post.tipo]?.label || post.tipo} · {post.generatedCount ? `${post.generatedCount} ${post.generatedCount === 1 ? 'card gerado' : 'cards gerados'}` : 'ainda não gerado'}</small>
          <small>{post.mediaCount} {post.mediaCount === 1 ? 'imagem' : 'imagens'} · modificado {formatDate(post.updatedAt)}</small>
          {post.stale && <span className="post-badge">Mudou depois da geração</span>}
        </button>
        <div className="post-card-actions"><button className="icon-button" aria-label={`Renomear ${post.name}`} onClick={() => setDialog({ kind: 'rename', post })}><Pencil size={16} aria-hidden="true"/></button><button className="icon-button danger-hover" aria-label={`Apagar ${post.name}`} onClick={() => setDialog({ kind: 'delete', post })}><Trash2 size={16} aria-hidden="true"/></button></div>
      </li>)}</ul> : <div className="empty-state"><strong>Nenhum post ainda.</strong><span>Crie um post para montar um carrossel, divulgar um vídeo ou fazer um quiz ou uma enquete.</span><button className="button primary" onClick={() => setDialog({ kind: 'new' })}><Plus size={17} aria-hidden="true"/> Criar o primeiro post</button></div>}
      {directory && <p className="hint">Os posts ficam em <code>{directory}</code>, uma pasta por post (post.json, imagens e a pasta output pronta para publicar).</p>}
    </section>
    {dialog?.kind === 'new' && <NewPostDialog onClose={() => setDialog(null)} onCreate={created}/>}
    {dialog?.kind === 'rename' && <RenamePostDialog post={dialog.post} onClose={() => setDialog(null)} onRename={name => renamed(dialog.post, name)}/>}
    {dialog?.kind === 'delete' && <ConfirmDialog title="Apagar post" message={`Mover “${dialog.post.name}” para a lixeira? A pasta do post, as imagens e os arquivos gerados vão juntos. Os posts já publicados nas plataformas não são afetados.`} confirm="Mover para a lixeira" onClose={() => setDialog(null)} onConfirm={() => deleted(dialog.post)}/>}
  </main>;
}

function NewPostDialog({ onClose, onCreate }) {
  const [name, setName] = useState(''); const [tipo, setTipo] = useState('carrossel'); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const ref = useDialogFocus(onClose, busy); const nameRef = useRef(null);
  const submit = async event => {
    event.preventDefault();
    if (!name.trim()) { setError('Dê um nome ao post para criá-lo.'); nameRef.current?.focus(); return; }
    setBusy(true); setError('');
    try { await onCreate({ name: name.trim(), tipo }); } catch (issue) { setError(issue.message); setBusy(false); }
  };
  return <div className="dialog-backdrop" role="presentation"><form ref={ref} className="dialog" role="dialog" aria-modal="true" aria-labelledby="new-post-title" noValidate onSubmit={submit}>
    <div className="section-title"><div><span className="eyebrow">Post 1:1</span><h2 id="new-post-title">Novo post</h2></div><button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><X aria-hidden="true"/></button></div>
    <div aria-live="polite">{error && <div className="notice error" role="alert">{error}</div>}</div>
    <label>Nome<input ref={nameRef} autoComplete="off" autoFocus required aria-invalid={Boolean(error && !name.trim())} value={name} maxLength={60} onChange={event => setName(event.target.value)} placeholder="Ex.: Quiz do Batman"/></label>
    <fieldset><legend>Tipo</legend>{Object.entries(POST_TYPES).map(([value, info]) => <label key={value}><input type="radio" name="post-type" checked={tipo === value} onChange={() => setTipo(value)}/> {info.label}<span className="option-hint">{info.hint}</span></label>)}</fieldset>
    <div className="dialog-actions"><button type="button" className="button quiet" onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy}>{busy ? 'Criando…' : 'Criar post'}</button></div>
  </form></div>;
}

function RenamePostDialog({ post, onClose, onRename }) {
  const [name, setName] = useState(post.name); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const ref = useDialogFocus(onClose, busy);
  const submit = async event => {
    event.preventDefault();
    if (!name.trim()) { setError('O nome não pode ficar vazio.'); return; }
    setBusy(true); setError('');
    try { await onRename(name.trim()); } catch (issue) { setError(issue.message); setBusy(false); }
  };
  return <div className="dialog-backdrop" role="presentation"><form ref={ref} className="dialog" role="dialog" aria-modal="true" aria-labelledby="rename-post-title" noValidate onSubmit={submit}>
    <div className="section-title"><h2 id="rename-post-title">Renomear post</h2><button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><X aria-hidden="true"/></button></div>
    <div aria-live="polite">{error && <div className="notice error" role="alert">{error}</div>}</div>
    <label>Nome<input autoComplete="off" autoFocus required value={name} maxLength={60} onChange={event => setName(event.target.value)}/></label>
    <p className="hint">A pasta do post não muda; só o nome exibido.</p>
    <div className="dialog-actions"><button type="button" className="button quiet" onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Renomear'}</button></div>
  </form></div>;
}
