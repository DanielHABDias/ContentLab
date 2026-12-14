import { useState } from 'react';
import { useDialogFocus } from './Dialogs.jsx';
import { localApi } from './local-api.js';

const bytes = value => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value || 0);

export function StorageReleaseDialog({ onClose, onDone }) {
  const [days, setDays] = useState(7);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ref = useDialogFocus(onClose, busy);
  const loadPreview = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try { setPreview(await localApi.storagePublishedPreview({ days })); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const confirm = async () => {
    setBusy(true); setError('');
    try { onDone(await localApi.storagePublishedCleanup({ token: preview.token })); }
    catch (e) { setError(e.message); setPreview(null); }
    finally { setBusy(false); }
  };
  const total = preview?.projects?.reduce((sum, project) => sum + (project.bytes || 0), 0) || 0;
  return <div className="dialog-backdrop" role="presentation"><section ref={ref} className="dialog" role="dialog" aria-modal="true" aria-labelledby="storage-release-title">
    <div className="section-title"><h2 id="storage-release-title">Liberar espaço</h2><button type="button" className="icon-button" aria-label="Fechar" disabled={busy} onClick={onClose}>×</button></div>
    <p>Veja o cache recriável de projetos publicados que pode ser removido.</p>
    <label>Publicado há pelo menos (dias)<input type="number" min="1" max="3650" disabled={busy} value={days} onChange={e => {setDays(Math.max(1,Math.min(3650,Number(e.target.value)||1)));setPreview(null);}} /></label>
    {!preview && <div className="dialog-actions"><button className="button quiet" disabled={busy} onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy} onClick={loadPreview}>{busy?'Verificando…':'Ver prévia'}</button></div>}
    {preview && <><h3>Itens elegíveis</h3>{preview.projects?.length ? <ul>{preview.projects.map(project=><li key={project.id}>{project.name}: {project.count} itens, {bytes(project.bytes)} bytes</li>)}</ul> : <p role="status">{preview.unsupported ? 'A limpeza de cache por projeto está disponível no Linux.' : 'Nenhum cache elegível encontrado.'}</p>}<p>Total previsto: {bytes(total)} bytes</p>{preview.ignored?.length>0&&<details><summary>Ignorados ({preview.ignored.length})</summary><ul>{preview.ignored.map((item,i)=><li key={`${item.name}-${i}`}>{item.name}: {item.reason}</li>)}</ul></details>}<div className="dialog-actions"><button className="button quiet" disabled={busy} onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy||!preview.token} onClick={confirm}>{busy?'Limpando…':`Confirmar remoção (${bytes(total)} bytes)`}</button></div></>}
    {error&&<p className="notice error" role="alert">{error}</p>}
  </section></div>;
}
