import { useState } from 'react';
import { CalendarCheck, CalendarClock, CheckCircle2, ExternalLink, Pencil, Rocket, Undo2, X } from 'lucide-react';
import { useDialogFocus } from './Dialogs.jsx';
import { publicationAt, publicationParts, publicationToday, publicationState } from '../core/publication.js';

/** Data da publicação para exibir (aceita só a data ou ISO completo). */
export function publishedDate(value) {
  if (!value) return '';
  const [year, month, day] = publicationParts(value).date.split('-');
  return year && month && day ? `${day}/${month}/${year}` : '';
}

/** Dia e mês (dd/mm) para o selo de agendamento. */
export function scheduledDay(value) {
  const [, month, day] = publicationParts(value).date.split('-');
  return month && day ? `${day}/${month}` : '';
}

/** Estado derivado de um cartão ou projeto: none | scheduled | published (a data de hoje decide; nada é gravado). */
export const stateOf = (item, today) => publicationState({ published: Boolean(item.published ?? item.publication?.published), publishedAt: item.publishedAt ?? item.publication?.publishedAt }, today);

/** Selo de agendado (azul-violeta, diferente do verde de publicado): a pessoa já agendou no YouTube e a data ainda não chegou. */
export function ScheduledBadge({ at, compact = false }) {
  const day = scheduledDay(at); const {time} = publicationParts(at);
  return <span className={`scheduled-badge ${compact ? 'compact' : ''}`}><CalendarClock size={compact ? 13 : 15} aria-hidden="true"/> Agendado{day && <span className="scheduled-date"> · {day}{time && ` às ${time}`}</span>}</span>;
}

/** ID de produção (VD_0003 longo, SH_0004 Short): único entre os dois formatos. */
export function ProductionIdTag({ id }) {
  return id ? <span className="production-id" title="ID de produção">{id}</span> : null;
}

/** Selo verde de vídeo publicado, usado no card e no fluxo. */
export function PublishedBadge({ at, compact = false }) {
  const date = publishedDate(at); const {time} = publicationParts(at);
  return <span className={`published-badge ${compact ? 'compact' : ''}`}><CheckCircle2 size={compact ? 13 : 15} aria-hidden="true"/> Publicado{date && <span className="published-date"> · {date}{time && ` às ${time}`}</span>}</span>;
}

/** Marca (ou edita) a publicação: data e link opcionais. O Content Lab nunca publica nada sozinho. */
export function PublicationDialog({ publication, title, onClose, onSave, today = publicationToday() }) {
  const [date, setDate] = useState(() => publicationParts(publication?.publishedAt).date || today);
  const [time, setTime] = useState(() => publicationParts(publication?.publishedAt).time);
  const future = date > today || (date === today && time && time > publicationParts(new Date().toISOString()).time);
  const editing = Boolean(publication?.published);
  const [url, setUrl] = useState(publication?.url || '');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const ref = useDialogFocus(onClose, busy);
  const submit = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try { await onSave({ published: true, publishedAt: publicationAt(date, time), url: url.trim() || null }); } catch (issue) { setError(issue.message); setBusy(false); }
  };
  return <div className="dialog-backdrop" role="presentation"><form ref={ref} className="dialog publication-dialog" role="dialog" aria-modal="true" aria-labelledby="publication-title" onSubmit={submit}>
    <div className="section-title"><div><span className="eyebrow">Publicação</span><h2 id="publication-title">{future ? (editing ? 'Editar agendamento' : 'Marcar como agendado') : (editing ? 'Editar publicação' : 'Marcar como publicado')}</h2></div><button type="button" className="icon-button" aria-label="Fechar" onClick={onClose} disabled={busy}><X/></button></div>
    <p className="publication-target"><Rocket size={16} aria-hidden="true"/> <span>{title}</span></p>
    {error && <div className="notice error" role="alert">{error}</div>}
    <label>Data de publicação ou agendamento<input type="date" required value={date} onChange={event => setDate(event.target.value)}/></label>
    <label>Horário (Brasília)<input type="time" required value={time} onChange={event => setTime(event.target.value)}/></label>
    <label><span>Link do vídeo <span className="optional">(opcional)</span></span><input type="url" inputMode="url" placeholder="https://youtube.com/…" value={url} onChange={event => setUrl(event.target.value)}/></label>
    <p className="hint">Registre aqui o agendamento que você fez no YouTube. O Content Lab nunca publica nem agenda nada por você.</p>
    <p className="hint">{future ? 'O projeto fica em “Agendados” até a data e o horário registrados.' : 'Projetos publicados saem da lista “Em produção” e ficam no filtro “Publicados”.'} Dá para desfazer quando quiser.</p>
    <div className="dialog-actions"><button type="button" className="button quiet" onClick={onClose} disabled={busy}>Cancelar</button><button className="button publish-confirm" disabled={busy || !date || !time}><CalendarCheck size={17} aria-hidden="true"/> {busy ? 'Salvando…' : editing ? 'Salvar' : future ? 'Marcar como agendado' : 'Marcar como publicado'}</button></div>
  </form></div>;
}

/**
 * Controle da publicação: botão para marcar quando ainda não foi publicado; com o vídeo no ar,
 * o selo, o link, editar e desfazer.
 */
export function PublicationControl({ project, busy, onSet, layout = 'inline', showBadge = true, today = publicationToday() }) {
  const [editing, setEditing] = useState(false);
  const publication = project.publication || {};
  const save = async value => { await onSet(value); setEditing(false); };
  const scheduled = publicationState(publication, today) === 'scheduled';
  const dialog = editing && <PublicationDialog publication={publication} title={project.title} today={today} onClose={() => setEditing(false)} onSave={save}/>;
  if (!publication.published) return <div className={`publication-control ${layout}`}>
    <button type="button" className="button publish-mark" disabled={busy} onClick={() => setEditing(true)}><Rocket size={17} aria-hidden="true"/> Marcar como publicado</button>{dialog}
  </div>;
  return <div className={`publication-control is-published ${layout}`}>
    {showBadge && (scheduled ? <ScheduledBadge at={publication.publishedAt}/> : <PublishedBadge at={publication.publishedAt}/>)}
    {publication.url && <a className="mini-button" href={publication.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} aria-hidden="true"/> Ver vídeo</a>}
    <button type="button" className="mini-button" disabled={busy} onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true"/> {scheduled ? 'Editar agendamento' : 'Editar'}</button>
    <button type="button" className="mini-button" disabled={busy} onClick={() => onSet({ published: false })}><Undo2 size={14} aria-hidden="true"/> Desfazer</button>
    {dialog}
  </div>;
}

export const PROJECT_FILTERS = [['production', 'Em produção'], ['scheduled', 'Agendados'], ['published', 'Publicados'], ['all', 'Todos']];
// Agendado não conta como Publicado nem como Em produção.
export const matchesFilter = (project, filter, today) => filter === 'all' || stateOf(project, today) === ({ production: 'none', scheduled: 'scheduled', published: 'published' })[filter];

/** Filtro segmentado da lista de projetos; o padrão mostra só o que está em produção. */
export function ProjectFilter({ value, items, onChange, today = publicationToday() }) {
  return <div className="project-filter" role="radiogroup" aria-label="Filtrar projetos">
    {PROJECT_FILTERS.map(([id, label]) => {
      const count = items.filter(item => matchesFilter(item, id, today)).length;
      return <button key={id} type="button" role="radio" aria-checked={value === id} className={value === id ? 'active' : ''} onClick={() => onChange(id)}>
        {id === 'published' && <CheckCircle2 size={14} aria-hidden="true"/>}{id === 'scheduled' && <CalendarClock size={14} aria-hidden="true"/>}{label}<span className="count">{count}</span>
      </button>;
    })}
  </div>;
}
