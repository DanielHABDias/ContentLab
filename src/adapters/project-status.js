// Resumo de uma chamada para o agente responder "como está?" sem juntar várias ferramentas nem contar arquivos.
const ACTIVE = ['queued', 'running'];
const brief = job => ({ id: job.id, kind: job.kind, label: job.label ?? null, state: job.state, phase: job.progress?.phase ?? job.phase ?? null, done: job.progress?.done ?? null, total: job.progress?.total ?? null, remainingSeconds: job.remainingSeconds ?? null, error: job.error ?? null });

export async function projectStatus(api, path) {
  const [summary, jobs, renders, outputs, narration] = await Promise.all([
    api('/production/summary', { path }),
    api(`/jobs?path=${encodeURIComponent(path)}`).then(value => value.jobs),
    api('/render/jobs', { path }).then(value => value.jobs),
    api('/production/outputs', { path }),
    api('/narration/state', { path }).catch(() => null),
  ]);
  const all = [...jobs, ...renders.map(job => ({ ...job, kind: 'render' }))];
  const running = all.filter(job => ACTIVE.includes(job.state)).map(brief);
  // Só a falha mais recente de cada tipo, e apenas se nada do mesmo tipo terminou depois.
  const latest = new Map();
  for (const job of [...all].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) latest.set(job.kind, job);
  const failed = [...latest.values()].filter(job => job.state === 'failed').map(brief);
  const takes = narration?.scenes?.length ? { ready: narration.scenes.filter(scene => narration.narration.takes.some(take => take.sceneId === scene.id && !take.stale)).length, total: narration.scenes.length, assembled: Boolean(narration.narration.assembled && !narration.narration.assembled.outdated) } : null;
  return {
    title: summary.title, productionId: summary.productionId, mode: summary.mode, revision: summary.revision,
    stage: summary.currentStage, done: summary.done, changeRequests: summary.changeRequests,
    running, failed, narration: takes,
    video: outputs.renders?.find(item => !item.name.includes('/'))?.name ?? null,
    secondaryAudio: (outputs.secondaryAudio || []).map(({ language, name, outdated }) => ({ language, name, outdated })),
    delivery: outputs.delivery,
    next: nextStep(summary, running, failed),
  };
}

export function nextStep(summary, running, failed) {
  if (running.some(job => job.kind === 'render')) return 'Render na fila: avise e encerre o turno; consulte de novo quando a pessoa voltar.';
  if (running.length) return `Aguarde com job_wait (${running[0].id}).`;
  if (failed.length) return `Resolva a falha de ${failed[0].kind}: ${failed[0].error}`;
  if (summary.done) return 'Etapas aprovadas: deliverable_build monta a entrega.';
  const stage = summary.currentStage;
  if (!stage) return 'Sem etapa ativa.';
  if (stage.missing?.length) return `Etapa ${stage.id}: falta ${stage.missing.join(', ')}.`;
  return summary.mode === 'autonomous' ? `Etapa ${stage.id} completa: stage_approve.` : `Etapa ${stage.id} completa: mostre e espere a aprovação (stage_wait_decision).`;
}
