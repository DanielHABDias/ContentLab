import { createHash, randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pauseTotal } from '../motion/kit/pausas.js';
import { KIT_ASSETS } from '../render/motion-renderer.js';
import { readProjectDirectory } from './project-registry.js';

const run = promisify(execFile);
const limit = 24;
const pageSize = 8;
const fail = (message, code) => Object.assign(new Error(message), { code });
const boardRoot = directory => path.join(path.resolve(directory), 'output', 'previas', 'boards');
const idPattern = /^[a-f0-9-]{36}$/;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** A project revision is a useful display label, but workflow approvals also
 * increment it. Bind the board to the actual render inputs instead. */
export const boardFingerprint = (project, inputs) => hash([
  project.id, project.aspectRatio, project.timeline.fps, project.motion,
  project.character, project.narrationMediaId, project.media,
  project.stages.find(stage => stage.id === 'edit')?.revision,
  inputs,
]);

export const needsMotionBoard = project => Boolean(project.motion?.beats?.length &&
  (project.mode === 'review' || project.pauseAt?.includes('edit')));

export function boardFrames(project, inputs, seconds) {
  const fps = project.timeline.fps;
  const beats = project.motion.beats;
  const end = Math.max(...beats.map(beat => beat.at + beat.duration), (inputs.narrationSeconds || 0) + pauseTotal(project.motion.pausas));
  const totalFrames = Math.max(1, Math.ceil(end * fps));
  if (seconds !== undefined && (!Array.isArray(seconds) || seconds.length < 1 || seconds.length > limit || seconds.some(n => !Number.isFinite(n) || n < 0 || n >= end))) throw fail('Informe de 1 a 24 segundos dentro da composição.', 'INVALID_BOARD_FRAMES');
  // For long videos, cover the entire sequence rather than silently showing only the opening.
  const selected = beats.length <= limit ? beats : Array.from({ length: limit }, (_, index) => beats[Math.round(index * (beats.length - 1) / (limit - 1))]);
  const times = seconds || selected.map(beat => beat.at + beat.duration * 0.6);
  const numbers = [...new Set(times.map(t => Math.min(totalFrames - 1, Math.max(0, Math.round(t * fps)))))].sort((a, b) => a - b);
  return numbers.map((frame, index) => {
    const beat = beats.findLast(b => frame >= Math.round(b.at * fps) && frame < Math.round(b.at * fps) + Math.max(1, Math.round(b.duration * fps)));
    return { number: index + 1, frame, seconds: frame / fps, beatId: beat?.id ?? null, scene: beat?.scene ?? null };
  });
}

async function rootForWrite(directory) {
  const root = boardRoot(directory);
  const projectRoot = await realpath(directory);
  // Do not write through an output/previas symlink to a destination outside the project.
  for (const folder of [path.join(directory, 'output'), path.join(directory, 'output', 'previas'), root]) {
    await mkdir(folder, { recursive: true });
    const resolved = await realpath(folder);
    if (!resolved.startsWith(projectRoot + path.sep) || !(await lstat(folder)).isDirectory()) throw fail('Pasta de prancha inválida.', 'FORBIDDEN_PATH');
  }
  return root;
}
async function atomicJson(file, value) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try { await writeFile(temp, JSON.stringify(value), { flag: 'wx' }); await rename(temp, file); }
  finally { await rm(temp, { force: true }); }
}
function compact(board, directory, current = true) {
  const { authoring, ...summary } = board;
  return { ...summary, current, approved: current && Boolean(board.approval),
    frames: board.frames.map(frame => ({ ...frame, file: path.join(boardRoot(directory), board.boardId, frame.name) })),
    contactSheet: path.join(boardRoot(directory), board.boardId, board.pages[0].name),
    pages: board.pages.map(page => ({ ...page, file: path.join(boardRoot(directory), board.boardId, page.name) })),
    files: board.frames.map(frame => path.join(boardRoot(directory), board.boardId, frame.name)),
    seconds: board.frames.map(frame => frame.seconds),
  };
}
async function readCurrent(directory, kind = 'composition') {
  const root = boardRoot(directory);
  const rootInfo = await lstat(root).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (!rootInfo) return null;
  if (!rootInfo.isDirectory() || !(await realpath(root)).startsWith(await realpath(directory) + path.sep)) throw fail('Pasta da prancha inválida.', 'FORBIDDEN_PATH');
  const pointer = await readFile(path.join(root, kind === 'authored' ? 'current-authored.json' : 'current.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (!pointer) return null;
  if (!idPattern.test(pointer.boardId)) throw fail('Manifesto da prancha inválido.', 'BOARD_INVALID');
  const folder = path.join(root, pointer.boardId);
  const expected = await realpath(directory);
  if (!(await realpath(folder)).startsWith(expected + path.sep) || !(await lstat(folder)).isDirectory()) throw fail('Pasta da prancha inválida.', 'FORBIDDEN_PATH');
  const board = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8'));
  if (board.boardId !== pointer.boardId || !Array.isArray(board.frames) || !Array.isArray(board.pages) || !board.pages.length) throw fail('Manifesto da prancha inválido.', 'BOARD_INVALID');
  const approval = await readFile(path.join(folder, 'approval.json'), 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  return { ...board, approval: approval?.boardId === board.boardId && approval?.visualFingerprint === board.visualFingerprint ? approval : null };
}
async function imagePath(directory, board, name) {
  if (!/^(frame|sheet)-[0-9]+\.png$/.test(name)) throw fail('Imagem da prancha inválida.', 'FORBIDDEN_PATH');
  const folder = path.join(boardRoot(directory), board.boardId);
  const file = path.join(folder, name);
  const info = await lstat(file).catch(() => null);
  if (!info?.isFile() || info.size < 32 || !(await realpath(file)).startsWith(await realpath(folder) + path.sep)) throw fail('Imagem da prancha ausente.', 'BOARD_MISSING_IMAGE');
  return file;
}

async function makeSheets(folder, frames, aspect, ffmpeg) {
  const pages = [];
  const w = aspect === '9:16' || aspect === '4:5' ? 224 : 384;
  const h = aspect === '9:16' ? 398 : aspect === '4:5' ? 280 : aspect === '1:1' ? 384 : 216;
  const cols = 2;
  const font = path.join(folder, 'label-font.ttf');
  await copyFile(path.join(KIT_ASSETS, 'fonts/Anton-Regular.ttf'), font);
  try {
    for (let i = 0; i < frames.length; i += pageSize) {
      const chunk = frames.slice(i, i + pageSize);
      const out = 'sheet-' + (pages.length + 1) + '.png';
      const rows = chunk.map((frame, j) => {
        const label = '#' + String(frame.number).padStart(2, '0') + '  ' + frame.seconds.toFixed(2) + 's';
        return `[${j}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h + 32}:(ow-iw)/2:0:color=0x10131a,setsar=1,drawtext=fontfile=label-font.ttf:text='${label}':fontsize=18:fontcolor=white:x=10:y=${h + 5}[v${j}]`;
      });
      const labels = chunk.map((_, j) => '[v' + j + ']').join('');
      const layout = chunk.map((_, j) => (j % cols) * w + '_' + Math.floor(j / cols) * (h + 32)).join('|');
      const graph = rows.join(';') + (chunk.length > 1 ? ';' + labels + `xstack=inputs=${chunk.length}:layout=${layout}:fill=0x10131a[out]` : ';[v0]null[out]');
      await run(ffmpeg, ['-hide_banner','-loglevel','error','-filter_complex_threads','1','-y',
        ...chunk.flatMap(frame => ['-i',frame.name]),'-filter_complex',graph,'-map','[out]','-frames:v','1','-threads','1',out], { cwd: folder, timeout: 60000 });
      pages.push({ number: pages.length + 1, name: out, firstFrame: chunk[0].number, lastFrame: chunk.at(-1).number });
    }
  } finally { await rm(font, { force: true }); }
  return pages;
}

export class MotionBoard {
  constructor(app, { renderer, ffmpeg }) { this.app = app; this.renderer = renderer; this.ffmpeg = ffmpeg; this.active = new Set(); }
  async inputs(directory, project) {
    return this.app.productionOps.motionInputs(directory, project);
  }
  async status(directory, stored = null, kind = 'composition') {
    const project = stored || await readProjectDirectory(directory);
    const board = await readCurrent(directory, kind);
    if (!board) return null;
    const current = kind === 'authored'
      ? board.visualFingerprint === this.authoredFingerprint(project, board.authoring)
      : Boolean(project.motion?.beats?.length) && board.visualFingerprint === boardFingerprint(project, await this.inputs(directory, project));
    return compact(board, directory, current);
  }
  authoredFingerprint(project, authoring) {
    return hash([boardFingerprint(project, null), authoring]);
  }
  async getCurrent(directory, boardId) {
    const composition = await this.status(directory);
    if (composition?.current && (!boardId || boardId === composition.boardId)) return composition;
    const authored = await this.status(directory, null, 'authored');
    if (authored?.current && (!boardId || boardId === authored.boardId)) return authored;
    throw fail('Não existe prancha atual para esta edição. Gere uma nova prancha.', 'MOTION_BOARD_STALE');
  }
  async assertApproved(directory, project) {
    if (!needsMotionBoard(project)) return;
    const board = await this.status(directory, project);
    if (!board?.approved) throw fail('Gere e aprove a prancha atual antes de aprovar a edição ou renderizar.', 'MOTION_BOARD_APPROVAL_REQUIRED');
    for (const frame of board.frames) await imagePath(directory, board, frame.name);
    for (const page of board.pages) await imagePath(directory, board, page.name);
    return board;
  }
  async generate({ path: directory, seconds, baseRevision }) {
    const key = path.resolve(directory);
    if (this.active.has(key)) throw fail('Já existe uma prancha em geração neste projeto.', 'PROJECT_BUSY');
    this.active.add(key);
    try {
      await this.app.requireFeature('render');
      await this.app.ready();
      const stored = await readProjectDirectory(key);
      if (baseRevision !== undefined && baseRevision !== stored.revision) throw fail('O projeto mudou. Releia a edição.', 'REVISION_CONFLICT');
      if (!stored.motion?.beats?.length) throw fail('Sem plano de motion.', 'MOTION_MISSING');
      const project = { ...stored, media: await Promise.all(stored.media.map(async item => ({ ...item, uri: (await this.app.resolveMediaPath(item)) || item.uri }))) };
      project.motionInputs = await this.inputs(key, project);
      const fingerprint = boardFingerprint(stored, project.motionInputs);
      const frames = boardFrames(project, project.motionInputs, seconds);
      const boardId = randomUUID();
      const root = await rootForWrite(key);
      const folder = path.join(root, boardId);
      await mkdir(folder);
      try {
        await this.app.activities.track(key, 'prancha de revisão', signal => this.app.workScheduler.run({ id: 'board_' + boardId, signal, run: async () => {
          const result = await this.renderer().stills(project, { seconds: frames.map(frame => frame.seconds), directory: folder, signal });
          if (result.status !== 'completed' || result.files?.length !== frames.length) throw fail('A composição não produziu todos os quadros.', 'BOARD_RENDER_FAILED');
          for (const [index, frame] of frames.entries()) {
            frame.name = 'frame-' + String(frame.number).padStart(3, '0') + '.png';
            await rename(result.files[index], path.join(folder, frame.name));
          }
          signal.throwIfAborted();
          const pages = await makeSheets(folder, frames, stored.aspectRatio, this.ffmpeg());
          signal.throwIfAborted();
          const current = await readProjectDirectory(key);
          if (boardFingerprint(current, await this.inputs(key, current)) !== fingerprint) throw fail('O conteúdo mudou durante a geração; gere uma nova prancha.', 'REVISION_CONFLICT');
          const board = { kind: 'composition', boardId, revision: stored.revision, visualFingerprint: fingerprint, aspectRatio: stored.aspectRatio, frameCount: frames.length, totalBeats: stored.motion.beats.length,
            representative: seconds === undefined, frames, pages, createdAt: new Date().toISOString() };
          await atomicJson(path.join(folder, 'manifest.json'), board);
          await atomicJson(path.join(root, 'current.json'), { boardId });
        } }), { cancellable: true });
        return await this.status(key);
      } catch (error) {
        await rm(folder, { recursive: true, force: true });
        throw error;
      }
    } finally { this.active.delete(key); }
  }
  /** Authored MP4s can themselves take hours. A review pipeline first shows the
   * registered source frames, without substituting approximations for a final
   * composition (which can add transitions, overlays, captions and framing). */
  async authored({ path: directory, aligned, signal }) {
    const key = path.resolve(directory);
    const project = await readProjectDirectory(key);
    const authoring = { plan: aligned.plan, scenes: aligned.authoredScenes };
    const fingerprint = this.authoredFingerprint(project, authoring);
    const prior = await this.status(key, project, 'authored');
    if (prior?.current && prior.visualFingerprint === fingerprint) return prior;
    // A generated scene used as an input of another registered scene needs the
    // actual underlying asset; do not show a fake still for this dependency.
    if (authoring.scenes.some(scene => /"scene:[a-z0-9_-]+"/i.test(JSON.stringify(scene.props)))) return null;
    if (this.active.has(key)) throw fail('Já existe uma prancha em geração neste projeto.', 'PROJECT_BUSY');
    this.active.add(key);
    try {
      const boardId = randomUUID(), root = await rootForWrite(key), folder = path.join(root, boardId);
      await mkdir(folder);
      try {
        const scenes = authoring.scenes;
        const selected = scenes.length <= limit ? scenes : Array.from({ length: limit }, (_, index) => scenes[Math.round(index * (scenes.length - 1) / (limit - 1))]);
        const fps = project.timeline.fps, frames = [];
        for (const [index, scene] of selected.entries()) {
          signal?.throwIfAborted();
          const beat = authoring.plan.beats.find(b => JSON.stringify(b).includes('"scene:' + scene.alias + '"'));
          const durationInFrames = Math.max(1, Math.round(scene.durationSeconds * fps));
          const frame = Math.min(durationInFrames - 1, Math.round(durationInFrames * 0.6));
          const name = 'frame-' + String(index + 1).padStart(3, '0') + '.png';
          await this.app.customScenes.preview({ project, componentId: scene.componentId, props: scene.props,
            durationSeconds: scene.durationSeconds, frame, output: path.join(folder, name), signal });
          frames.push({ number: index + 1, frame, seconds: frame / fps, beatId: beat?.id ?? null, scene: scene.alias,
            componentId: scene.componentId, name, localTime: true });
        }
        const pages = await makeSheets(folder, frames, project.aspectRatio, this.ffmpeg());
        const current = await readProjectDirectory(key);
        if (this.authoredFingerprint(current, authoring) !== fingerprint) throw fail('O conteúdo mudou durante a geração.', 'REVISION_CONFLICT');
        const board = { kind: 'authored', boardId, revision: project.revision, visualFingerprint: fingerprint, aspectRatio: project.aspectRatio, frameCount: frames.length, totalBeats: scenes.length,
          representative: true, frames, pages, authoring, createdAt: new Date().toISOString(),
          note: 'Quadros reais das cenas autorais, em tempo local de cada fonte. Sobreposições, legendas, enquadramentos e transições do plano ainda não estão compostos.' };
        await atomicJson(path.join(folder, 'manifest.json'), board);
        await atomicJson(path.join(root, 'current-authored.json'), { boardId });
        return await this.status(key, null, 'authored');
      } catch (error) { await rm(folder, { recursive: true, force: true }); throw error; }
    } finally { this.active.delete(key); }
  }

  /** If the early authored board and final composition have equivalent
   * sampled visual evidence, keep that human decision. Otherwise pause.
   * A strict threshold is deliberately conservative; never infer approval just
   * from matching IDs or filenames. */
  async carryAuthoredApproval(directory, authored, composed) {
    if (!authored?.approved || !composed?.current || !composed.representative || authored.frames.length !== composed.frames.length) return false;
    for (const [index, early] of authored.frames.entries()) {
      const final = composed.frames[index];
      if (!early.beatId || early.beatId !== final.beatId) return false;
      try {
        const earlyFile = await imagePath(directory, authored, early.name);
        const finalFile = await imagePath(directory, composed, final.name);
        const { stderr } = await run(this.ffmpeg(), ['-hide_banner','-filter_complex_threads','1','-i',earlyFile,'-i',finalFile,'-lavfi','ssim','-frames:v','1','-f','null','-'], { timeout: 20000 });
        const result = Number(stderr.match(/All:([0-9.]+)/)?.[1]);
        if (!(result >= 0.985)) return false;
      } catch { return false; }
    }
    await this.approve({ path: directory, boardId: composed.boardId, userApproved: true, carriedFrom: authored.boardId });
    return true;
  }

  async get({ path: directory, boardId, number, page = 1, metadataOnly = false }) {
    const board = await this.getCurrent(directory, boardId);
    if (metadataOnly) return board;
    const item = number !== undefined ? board.frames.find(f => f.number === number) : board.pages.find(p => p.number === page);
    if (!item) throw fail('Quadro ou página inexistente nesta prancha.', 'BOARD_FRAME_NOT_FOUND');
    const data = await readFile(await imagePath(directory, board, item.name));
    if (data.length > 8 * 1024 * 1024) throw fail('Imagem grande demais para MCP. Use o arquivo PNG local.', 'BOARD_IMAGE_TOO_LARGE');
    return { kind: board.kind, boardId: board.boardId, revision: board.revision, visualFingerprint: board.visualFingerprint, ...(number === undefined ? { page: item } : { frame: item }), image: data.toString('base64') };
  }
  async approve({ path: directory, boardId, userApproved, carriedFrom }) {
    if (userApproved !== true) throw fail('Aprovação explícita da pessoa necessária.', 'USER_APPROVAL_REQUIRED');
    const board = await this.getCurrent(directory, boardId);
    // A custom seek is a detail check, not evidence of an entire representative board.
    if (!board.representative) throw fail('Gere a prancha representativa completa (sem seconds) antes de aprovar.', 'MOTION_BOARD_INCOMPLETE');
    for (const frame of board.frames) await imagePath(directory, board, frame.name);
    for (const page of board.pages) await imagePath(directory, board, page.name);
    const approval = { boardId, visualFingerprint: board.visualFingerprint, approvedAt: new Date().toISOString(), ...(carriedFrom ? { carriedFrom } : {}) };
    await atomicJson(path.join(boardRoot(directory), boardId, 'approval.json'), approval);
    const latest = await this.getCurrent(directory, boardId);
    if (!latest?.current || latest.boardId !== boardId || !latest.approved) throw fail('A edição mudou durante a aprovação.', 'MOTION_BOARD_STALE');
    return latest;
  }
}
