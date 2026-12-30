import { sceneEstimate } from './job-timing.js';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { sceneRegisterSchema, sceneRenderSchema } from '../core/custom-scenes.js';
import { CANVASES } from '../render/render-plan.js';
import { mediaRefs, sanitizeProps } from '../render/remotion-component-runtime.js';
import { readProjectDirectory } from './project-registry.js';

const customId = input => 'custom_' + createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 48);
const sourceLimit = 256 * 1024;
const isWithin = (root, file) => {
  const relative = path.relative(root, file);
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

/** Somente módulos authored pelo operador/agente local. Não baixa código e
 * não executa Node enviado pelo MCP; a composição roda no worker Remotion. */
export class CustomSceneOperations {
  constructor(app) { this.app = app; this.registering = new Map(); }

  async register(input) {
    const { label, path: projectPath, sourceFile, exportName, propsSchema, rights, source: inline } = sceneRegisterSchema.parse(input);
    let source = inline;
    if (sourceFile) {
      await readProjectDirectory(projectPath);
      const root = await realpath(projectPath);
      const candidate = path.resolve(root, sourceFile);
      if (!isWithin(root, candidate)) throw new Error('sourceFile precisa estar dentro do projeto');
      const file = await realpath(candidate);
      if (!isWithin(root, file) || !/\.(tsx|jsx)$/i.test(file)) throw new Error('sourceFile deve ser um .tsx/.jsx local dentro do projeto');
      const info = await stat(file);
      if (!info.isFile() || info.size > sourceLimit) throw new Error('sourceFile ausente ou excede 256 KiB');
      source = await readFile(file, 'utf8');
    }
    const inputSnapshot = { source, label, exportName, propsSchema, rights };
    const id = customId(inputSnapshot);
    await this.app.ready();
    let pending = this.registering.get(id);
    if (!pending) {
      pending = (async () => {
        try { return await this.app.components.inspect(id); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        return this.app.components.register({ ...inputSnapshot, id });
      })();
      this.registering.set(id, pending);
      pending.finally(() => { if (this.registering.get(id) === pending) this.registering.delete(id); }).catch(() => {});
    }
    const { sourcePath, ...manifest } = await pending;
    return { ...manifest, mode: 'authored-tsx', hint: 'Use scene_render para gerar mídia de qualquer composição; scene_add é opcional na timeline sem beats.' };
  }

  /** Real sampled frame of an immutable TSX registration, before expensive MP4 rendering. */
  async preview({ project, componentId, props, durationSeconds, frame, output, signal }) {
    const manifest = await this.app.components.inspect(componentId);
    const cleanProps = sanitizeProps(manifest.propsSchema, props);
    for (const key of Object.keys(props)) if (!Object.hasOwn(manifest.propsSchema, key)) throw new Error('Prop não declarada no schema: ' + key);
    const media = {};
    for (const id of mediaRefs(cleanProps)) {
      const item = project.media.find(asset => asset.id === id);
      if (!item || item.rights === 'pending') throw new Error('Mídia ausente ou com direitos pendentes: ' + id);
      media[id] = { source: (await this.app.resolveMediaPath(item)) || item.uri, sha256: item.sha256 };
    }
    const fps = project.timeline.fps;
    const durationInFrames = Math.max(1, Math.round(fps * durationSeconds));
    const { width, height } = CANVASES[project.aspectRatio];
    return this.app.componentRuntime.renderSceneStill({ componentId, props, media, fps, durationInFrames, width, height, frame, output, signal });
  }

  async render(input) {
    const { path: directory, componentId, props, durationSeconds, scale } = sceneRenderSchema.parse(input);
    await this.app.requireFeature('render');
    await this.app.requireFeature('media.import');
    await this.app.ready();
    const project = await readProjectDirectory(directory);
    const manifest = await this.app.components.inspect(componentId);
    const cleanProps = sanitizeProps(manifest.propsSchema, props);
    // Reject unknown supplied props rather than silently losing an asset or a creative parameter.
    for (const key of Object.keys(props)) if (!Object.hasOwn(manifest.propsSchema, key)) throw new Error('Prop não declarada no schema: ' + key);
    const media = {};
    const sourceRights = [manifest.rights || 'owned'];
    for (const id of mediaRefs(cleanProps)) {
      const item = project.media.find(asset => asset.id === id);
      if (!item) throw new Error('Mídia não encontrada no projeto: ' + id);
      if (item.rights === 'pending') throw new Error('Direitos da mídia pendentes: ' + id);
      media[id] = { source: item.uri, sha256: item.sha256 };
      sourceRights.push(item.rights);
    }
    const rights = sourceRights.includes('licensed') ? 'licensed' : sourceRights.includes('authorized') ? 'authorized' : 'owned';
    const fps = project.timeline.fps;
    const durationInFrames = Math.max(1, Math.round(fps * durationSeconds));
    const { width, height } = CANVASES[project.aspectRatio];
    return this.app.mediaOps.jobs.start({ kind: 'scene.render', projectPath: directory, estimate: sceneEstimate(durationSeconds,scale,project.aspectRatio,fps,componentId), label: 'Renderizar cena: ' + manifest.label,
      run: ({ signal, progress }) => this.app.activities.track(directory, 'render de cena autoral', async activitySignal => {
        const combined = AbortSignal.any([signal, activitySignal]);
        const root = this.app.componentRuntime.root;
        await mkdir(root, { recursive: true });
        const staging = await mkdtemp(path.join(root, 'authored-scene-'));
        const output = path.join(staging, 'scene.mp4');
        try {
          progress({ phase: 'Renderizando cena autoral', done: 0, total: 2 });
          const result = await this.app.componentRuntime.renderScene({ componentId, props, media, fps,
            durationInFrames, width, height, output, scale, signal: combined });
          if (combined.aborted) throw new DOMException('Cancelado', 'AbortError');
          progress({ phase: 'Importando cena pronta', done: 1, total: 2 });
          const imported = await this.app.media.importFile(result.output);
          if (combined.aborted) throw new DOMException('Cancelado', 'AbortError');
          const attached = await this.app.mediaOps.attach(directory, imported, {
            rights, role: 'content', obra: 'outro', source: { type: 'generated', value: componentId },
            name: manifest.label + '.mp4',
          });
          progress({ done: 2, total: 2, phase: 'Cena pronta' });
          return { ...attached, componentId, mediaRef: 'media:' + attached.mediaId, durationSeconds: durationInFrames / fps, fps, width: result.width, height: result.height };
        } finally { await rm(staging, { recursive: true, force: true }); }
      }, { cancellable: true }) });
  }
}
