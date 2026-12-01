import { useEffect, useState } from 'react';
import { localApi } from './local-api.js';

export function OptionalModelsSettings({ onOpenSetup }) {
  const [status, setStatus] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; localApi.setupStatus().then(value => { if (live) setStatus(value); }).catch(issue => { if (live) setError(issue.message); }); return () => { live = false; }; }, []);
  const preference = status?.optionalModels || { enabled: false, ids: [] };
  const models = (status?.items || []).filter(item => item.id.startsWith('face-'));
  const save = async next => { setBusy(true); setError(''); try { const value = await localApi.setupAutomatic(next); setStatus(previous => ({ ...previous, optionalModels: value })); } catch (issue) { setError(issue.message); } finally { setBusy(false); } };
  return <section className="workflow-card" aria-labelledby="optional-models-title">
    <h2 id="optional-models-title">Modelos opcionais de troca de rosto</h2>
    {error && <p className="notice error" role="alert">{error}</p>}
    <p>Instalação e atualização em segundo plano conforme o catálogo desta versão. Aguarda os trabalhos em execução e na fila terminarem. O download sob demanda continua disponível com esta opção desligada.</p>
    <label className="check"><input type="checkbox" disabled={busy || !status} checked={preference.enabled} onChange={event => save({ ...preference, enabled: event.target.checked })}/> Instalar e atualizar automaticamente os modelos selecionados</label>
    <ul className="media-list">{models.map(item => <li key={item.id}><label className="check"><input type="checkbox" disabled={busy} checked={preference.ids.includes(item.id)} onChange={event => save({ ...preference, ids: event.target.checked ? [...preference.ids, item.id] : preference.ids.filter(id => id !== item.id) })}/><span><strong>{item.label}</strong><small>{(item.downloadBytes / 1000000).toFixed(1)} MB · {item.license} · <a href={item.origin} target="_blank" rel="noreferrer">Origem e licença</a></small></span></label></li>)}</ul>
    <p className="hint">A seleção autoriza baixar os arquivos e suas atualizações previstas pelo catálogo instalado. Licenças declaradas pelo fornecedor; HyperSwap e ArcFace são destinados a pesquisa não comercial. Runtime Python, FFmpeg e bubblewrap são verificados separadamente.</p>
    <button className="button quiet" onClick={() => onOpenSetup?.(models.map(item => item.id))}>Acompanhar downloads</button>
  </section>;
}
