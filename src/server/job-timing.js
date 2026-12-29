// Estimates are advisory. Duration is measured only between actual start and
// termination in this process, not from submission or inferred restart times.
import os from 'node:os';
import { createHash } from 'node:crypto';
const machine=createHash('sha256').update(JSON.stringify([os.hostname(),os.platform(),os.arch(),os.cpus()[0]?.model,os.availableParallelism(),os.totalmem()])).digest('hex').slice(0,16);
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const seconds = value => Math.round(value * 10) / 10;

export function workEstimate(basisSeconds, factor, key, overhead = 15, source = 'heuristica') {
  if (!positive(basisSeconds) || !positive(factor)) return null;
  return { basisSeconds: seconds(basisSeconds), seconds: Math.ceil(basisSeconds * factor + overhead), key, source, machine };
}

export function calibrateEstimate(estimate, jobs, kind) {
  if (!estimate) return null;
  // Require comparable completed measured work; review checkpoints and failed
  // or cancelled jobs are not throughput samples. Upper median + margin.
  const ratios = jobs.filter(job => job.kind === kind && job.state === 'completed' &&
    job.result?.nextAction !== 'review' && !(job.result?.cached > 0) && (kind !== 'render' || (job.result?.uncachedRender===true && job.attempt===1)) && positive(job.durationSeconds) &&
    (!job.estimate?.machine || job.estimate.machine===estimate.machine) &&
    (job.estimate?.key === estimate.key || (kind==='scene.render' && job.result?.fps && job.result?.componentId && estimate.key===job.estimate?.key+'@'+job.result.fps+':'+job.result.componentId)) && positive(job.estimate.basisSeconds) &&
    job.estimate.basisSeconds / estimate.basisSeconds >= 0.5 &&
    job.estimate.basisSeconds / estimate.basisSeconds <= 2)
    .slice(-8).map(job => job.durationSeconds / job.estimate.basisSeconds).sort((a,b) => a-b);
  if (ratios.length < 2) return estimate;
  return { ...estimate, seconds: Math.ceil(Math.max(10, estimate.seconds*.35, estimate.basisSeconds * ratios[Math.floor(ratios.length * .75)] * 1.2)), source: 'historico' };
}

export function videoSeconds(project) {
  const beats = project?.motion?.beats;
  if (beats?.length) return Math.max(...beats.map(beat => Number(beat.at) + Number(beat.duration)));
  const { durationInFrames, fps } = project?.timeline || {};
  return positive(durationInFrames) && positive(fps) ? durationInFrames / fps : null;
}

export function renderEstimate(project, presetId) {
  return workEstimate(videoSeconds(project), presetId === 'hd' ? 6 : 10,
    `render:${presetId}:${project?.motion?.beats?.length ? 'motion' : 'timeline'}:${project?.aspectRatio || 'unknown'}@${project?.timeline?.fps || 30}`, 35);
}

export function sceneEstimate(durationSeconds, scale, aspectRatio, fps, componentId) {
  return workEstimate(durationSeconds,5+5*scale*scale,`scene:${scale}:${aspectRatio}@${fps}:${componentId}`,30);
}
export function voiceEstimate(basis, hardwareFactor, key = 'voice') {
  return workEstimate(basis, positive(hardwareFactor) ? hardwareFactor : 8, key, 15, positive(hardwareFactor) ? 'hardware' : 'heuristica');
}

export function timingFields(job, now = Date.now()) {
  const startedAt = job.startedAt ?? null, finishedAt = job.code === 'INTERRUPTED' ? null : job.finishedAt ?? null;
  const elapsed = startedAt ? (now - Date.parse(startedAt)) / 1000 : NaN;
  const legacy = startedAt && finishedAt ? (Date.parse(finishedAt) - Date.parse(startedAt)) / 1000 : NaN;
  const terminal = ['completed', 'cancelled', 'failed'].includes(job.state);
  const durationSeconds = terminal && job.code !== 'INTERRUPTED' && !job.interruptedAt
    ? (Number.isFinite(job.durationSeconds) && job.durationSeconds >= 0 ? job.durationSeconds :
      Number.isFinite(legacy) && legacy >= 0 ? seconds(legacy) : null) : null;
  const elapsedSeconds = job.state === 'running' && Number.isFinite(elapsed) && elapsed >= 0 ? seconds(elapsed) : null;
  let estimatedSeconds = positive(job.estimate?.seconds) ? job.estimate.seconds : null;
  let estimateSource = estimatedSeconds === null ? null : job.estimate.source;
  // Only use progress for render/transcription where progress is a fraction
  // of processing, not arbitrary unequal script blocks or composite steps.
  const fraction = typeof job.progress === 'number' ? job.progress
    : job.kind === 'transcription' && job.progress?.total > 0 ? job.progress.done / job.progress.total : null;
  if (job.state === 'running' && elapsedSeconds >= 15 && fraction >= .15 && fraction <= .9 &&
      ['render','transcription'].includes(job.kind)) {
    const observed = Math.ceil(elapsedSeconds / fraction * 1.15);
    if (!estimatedSeconds || observed > estimatedSeconds) { estimatedSeconds = observed; estimateSource = 'progresso'; }
  }
  // A measured, duration-weighted rate may adjust both ways. Cache hits count
  // towards completed workload, but never train the synthesis throughput.
  const work=job.workProgress ?? job.progress?.workProgress;
  if(job.state==='running' && elapsedSeconds>=15 && work?.samples>=2 && positive(work.measuredBasisSeconds) && positive(work.measuredSeconds) && positive(work.totalBasisSeconds) && work.completedBasisSeconds>=work.totalBasisSeconds*.15 && work.completedBasisSeconds<work.totalBasisSeconds){
    const remainingBasis=Math.max(0,work.totalBasisSeconds-work.completedBasisSeconds);
    estimatedSeconds=Math.ceil(elapsedSeconds+remainingBasis*work.measuredSeconds/work.measuredBasisSeconds*1.15+(work.tailSeconds ?? 5));
    estimateSource='progresso';
  }
  if(job.state==='running' && positive(job.tailEstimateSeconds) && job.tailStartedAt && elapsedSeconds!==null){
    const tailElapsed=(now-Date.parse(job.tailStartedAt))/1000;
    if(Number.isFinite(tailElapsed) && tailElapsed>=0){
      estimatedSeconds=Math.ceil(elapsedSeconds+Math.max(0,job.tailEstimateSeconds-tailElapsed));
      estimateSource='progresso';
    }
  }
  const remainingSeconds = job.state === 'running' && estimatedSeconds !== null && elapsedSeconds !== null && estimatedSeconds > elapsedSeconds
    ? Math.ceil(estimatedSeconds - elapsedSeconds) : null;
  return { createdAt: job.createdAt ?? null, startedAt, finishedAt, interruptedAt: job.interruptedAt ?? (job.code === 'INTERRUPTED' ? job.finishedAt ?? null : null),
    durationSeconds, elapsedSeconds, estimatedSeconds, remainingSeconds, estimateSource };
}
