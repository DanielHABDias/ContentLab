const formatCountdown = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function QueueShutdownOption({ status, busy, onChange }) {
  const enabled = status?.enabled === true;
  const supported = status?.supported === true;
  const message = status?.phase === 'countdown' ? 'Fila encerrada. Você ainda pode cancelar.'
    : status?.phase === 'verifying' ? 'Conferindo se todos os trabalhos foram salvos.'
      : status?.phase === 'working' ? 'Aguardando a conclusão de todos os trabalhos.'
        : status?.phase === 'waiting' ? 'Aguardando o primeiro trabalho da fila.'
          : status?.reason;
  return <section aria-label="Desligamento automático" className={`notice queue-shutdown${enabled ? " info" : ""}`}>
    <div>
      <label className="check">
        <input type="checkbox" checked={enabled} disabled={busy || !supported} onChange={event => onChange(event.target.checked)}/>
        Desligar o computador 5 minutos após terminar toda a fila
      </label>
      <p className="hint">Opcional, desmarcado ao abrir o Content Lab. Se chegar trabalho novo, a contagem recomeça após a fila. Falhas ou cancelamentos desarmam a opção.</p>
      {status && !supported && <p className="hint">Indisponível neste sistema.</p>}
      {message && <p role="status">{message}</p>}
      {enabled && status?.phase === 'countdown' && <strong aria-label="Tempo restante para desligar">{formatCountdown(status.remainingSeconds ?? 0)}</strong>}
    </div>
    {enabled && <button className="button quiet" disabled={busy} onClick={() => onChange(false)}>Cancelar desligamento</button>}
  </section>;
}
