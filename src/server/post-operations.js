import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { MEDIA_RIGHTS, POST_CONTENT_KEYS, POST_TYPES, buildPost } from '../core/post.js';
import { MotionRenderer } from '../render/motion-renderer.js';
import { readProjectDirectory } from './project-registry.js';

const run = promisify(execFile);
const SCHEMA = 'contentlab-post-v1';
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_IMAGE = 40 * 1024 ** 2;
const OBRAS = new Set(['filme', 'desenho', 'serie', 'jogo', 'hq', 'outro']);
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const AREAS = { output: 'output', midias: 'midias', previas: 'previas' };
const fail = (message, code = 'POST_INVALID', details) => Object.assign(new Error(message), { code, ...(details ? { details } : {}) });
const slug = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'post';
const sha256File = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));

/** Remove do conteúdo toda referência a uma imagem (cards, opções e vídeo); devolve quantas foram retiradas. */
function detach(value, mediaId) {
  let count = 0;
  const walk = node => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    for (const key of Object.keys(node)) { if (['midia', 'midiaFundo'].includes(key) && node[key] === mediaId) { delete node[key]; count += 1; } else walk(node[key]); }
  };
  walk(value); return count;
}

/**
 * Posts 1:1 como entidade própria: uma pasta por post em `<dados>/posts/<id>/` com post.json, `midias/` (biblioteca do
 * post), `output/` (PNGs, legenda e pacotes prontos para publicar) e `previas/` (320 px). Independe de projeto de vídeo;
 * o vínculo opcional só empresta a thumbnail da divulgação e o personagem. Só gera arquivos: a pessoa publica.
 */
export class PostOperations {
  constructor(app) { this.app = app; this.running = new Set(); this.chain = Promise.resolve(); this.locks = new Map(); }
  get root() { return path.join(this.app.dataDirectory, 'posts'); }
  get ffmpeg() { return this.app.media?.ffmpeg || 'ffmpeg'; }
  #dir(id) { if (!/^[a-z0-9][a-z0-9-]{0,70}$/.test(String(id || ''))) throw fail('Post inválido', 'POST_NOT_FOUND'); return path.join(this.root, id); }

  async #read(id) {
    const file = path.join(this.#dir(id), 'post.json');
    let post;
    try { post = JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') throw fail('Post não encontrado', 'POST_NOT_FOUND'); throw fail(`post.json ilegível: ${error.message}`, 'POST_CORRUPT'); }
    if (post.schema !== SCHEMA || post.id !== id) throw fail('post.json não é um post do Content Lab', 'POST_CORRUPT');
    return post;
  }
  async #write(post) {
    const dir = this.#dir(post.id); await mkdir(dir, { recursive: true });
    const file = path.join(dir, 'post.json'); const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temp, `${JSON.stringify({ ...post, updatedAt: new Date().toISOString() }, null, 2)}\n`); await rename(temp, file);
  }
  /** Serializa as gravações do mesmo post (tela e MCP podem salvar ao mesmo tempo). */
  async #mutate(id, change) {
    const previous = this.locks.get(id) || Promise.resolve();
    const next = previous.catch(() => {}).then(async () => { const post = await this.#read(id); const result = await change(post); await this.#write(post); return result ?? post; });
    this.locks.set(id, next); try { return await next; } finally { if (this.locks.get(id) === next) this.locks.delete(id); }
  }

  /** Impressão do que entra na imagem: tipo, conteúdo, vínculo e os direitos das imagens que o conteúdo usa (importar uma imagem solta não desatualiza). */
  #hash(post) { const text = JSON.stringify(post.conteudo); return createHash('sha1').update(JSON.stringify({ t: post.tipo, c: post.conteudo, l: post.link?.path || null, m: post.media.filter(item => text.includes(item.id)).map(item => [item.id, item.rights]) })).digest('hex').slice(0, 16); }

  async #view(post, { detail = false } = {}) {
    const dir = this.#dir(post.id); const stale = Boolean(post.generated) && post.generated.hash !== this.#hash(post);
    const url = (area, name) => `/api/v1/posts/file?id=${encodeURIComponent(post.id)}&area=${area}&name=${encodeURIComponent(name)}`;
    const files = (post.generated?.pacotes || []).flatMap(pack => pack.arquivos);
    const summary = { id: post.id, name: post.name, tipo: post.tipo, createdAt: post.createdAt, updatedAt: post.updatedAt, path: dir, link: post.link || null, mediaCount: post.media.length, generatedCount: files.length, generatedAt: post.generated?.at || null, stale, running: this.running.has(post.id), cover: files[0] ? url('output', files[0]) : post.media[0] ? url('midias', post.media[0].file) : null };
    if (!detail) return summary;
    let linkTitle = null; let linkProblem = null;
    if (post.link?.path) { try { linkTitle = (await readProjectDirectory(post.link.path)).title; } catch (error) { linkProblem = error.message; } }
    const legendaFile = path.join(dir, 'output', 'legenda.txt');
    return { ...summary, conteudo: post.conteudo, link: post.link ? { ...post.link, title: linkTitle, problem: linkProblem } : null, outputPath: path.join(dir, 'output'),
      media: post.media.map(item => ({ ...item, url: url('midias', item.file) })),
      generated: post.generated ? { ...post.generated, pacotes: post.generated.pacotes.map(pack => ({ ...pack, arquivos: pack.arquivos.map(name => ({ name, url: url('output', name) })) })), previas: (post.generated.previas || []).map(name => ({ name, url: url('previas', name) })) } : null,
      legendaTexto: existsSync(legendaFile) ? await readFile(legendaFile, 'utf8') : '' };
  }

  async list() {
    const names = (await readdir(this.root).catch(() => [])).filter(name => /^[a-z0-9][a-z0-9-]*$/.test(name));
    const posts = [];
    for (const name of names) { try { posts.push(await this.#view(await this.#read(name))); } catch { /* pasta que não é um post */ } }
    return { posts: posts.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))), directory: this.root };
  }

  async get({ id }) { return this.#view(await this.#read(id), { detail: true }); }

  async create({ name, tipo = 'carrossel', link = null, conteudo = null } = {}) {
    const title = String(name || '').trim().slice(0, 60);
    if (!title) throw fail('Dê um nome ao post para criá-lo.');
    if (!POST_TYPES.includes(tipo)) throw fail(`Tipo inválido. Use: ${POST_TYPES.join(', ')}`);
    await mkdir(this.root, { recursive: true });
    let id = slug(title); for (let attempt = 0; existsSync(path.join(this.root, id)); attempt += 1) id = `${slug(title).slice(0, 32)}-${randomBytes(2).toString('hex')}`;
    const now = new Date().toISOString();
    const post = { schema: SCHEMA, id, name: title, tipo, createdAt: now, updatedAt: now, link: null, media: [], conteudo: {}, generated: null };
    if (link?.path) post.link = await this.#link(link.path);
    if (conteudo) post.conteudo = this.#content(conteudo);
    await mkdir(path.join(this.#dir(id), 'midias'), { recursive: true });
    await this.#write(post);
    return this.#view(post, { detail: true });
  }

  async #link(projectPath) {
    const project = await readProjectDirectory(projectPath).catch(error => { throw fail(`Projeto de vídeo não encontrado: ${error.message}`, 'PROJECT_NOT_FOUND'); });
    return { path: path.resolve(projectPath), title: project.title };
  }
  #content(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('Conteúdo inválido');
    const result = {}; for (const key of POST_CONTENT_KEYS) if (value[key] !== undefined && value[key] !== null && value[key] !== '') result[key] = value[key];
    if (JSON.stringify(result).length > 200_000) throw fail('Conteúdo grande demais');
    return result;
  }

  /** Salva rascunho: sem validação de regras (isso acontece ao gerar), só de forma. */
  async save({ id, name, tipo, conteudo, link, mediaRights }) {
    const post = await this.#mutate(id, async current => {
      if (name !== undefined) { const title = String(name).trim().slice(0, 60); if (!title) throw fail('O nome não pode ficar vazio.'); current.name = title; }
      if (tipo !== undefined) { if (!POST_TYPES.includes(tipo)) throw fail(`Tipo inválido. Use: ${POST_TYPES.join(', ')}`); current.tipo = tipo; }
      if (conteudo !== undefined) current.conteudo = this.#content(conteudo);
      if (link !== undefined) current.link = link?.path ? await this.#link(link.path) : null;
      if (mediaRights) for (const [mediaId, rights] of Object.entries(mediaRights)) {
        const item = current.media.find(entry => entry.id === mediaId); if (!item) throw fail(`Imagem não está no post: ${mediaId}`, 'MEDIA_MISSING');
        if (!MEDIA_RIGHTS.includes(rights)) throw fail('Direitos inválidos: use pending, owned, licensed ou authorized'); item.rights = rights;
      }
    });
    return this.#view(post, { detail: true });
  }

  async remove({ id }) {
    const dir = this.#dir(id); await this.#read(id);
    if (this.running.has(id)) throw fail('O post está sendo gerado; espere terminar.', 'POST_BUSY');
    await this.app.trash.trash(dir);
    return { id, deleted: true, method: 'trash', path: dir };
  }

  async reveal({ id, folder = 'post' }) {
    const dir = this.#dir(id); await this.#read(id);
    const target = folder === 'post' ? dir : path.join(dir, AREAS[folder] || (() => { throw fail('Pasta desconhecida'); })());
    if (!existsSync(target)) throw fail('Essa pasta ainda não existe', 'NOT_FOUND');
    await this.app.opener.reveal(target); return { revealed: target };
  }

  async file({ id, area, name }) {
    const dir = this.#dir(id); const base = path.join(dir, AREAS[area] || (() => { throw fail('Área desconhecida'); })());
    const file = path.resolve(base, String(name || '')); const type = TYPES[path.extname(file).toLowerCase()];
    if (!file.startsWith(base + path.sep) || !type) throw fail('Arquivo fora do post', 'FORBIDDEN_PATH');
    const info = await stat(file).catch(() => null); if (!info?.isFile()) throw fail('Arquivo não encontrado', 'NOT_FOUND');
    return { file, size: info.size, contentType: type };
  }

  // ---- Biblioteca de imagens do post ----

  async #addImage(post, source, { rights, name, obra, origin }) {
    const extension = path.extname(source).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(extension)) throw fail(`Formato não suportado (${extension || 'sem extensão'}): use PNG, JPG ou WEBP.`);
    const info = await stat(source); if (!info.isFile()) throw fail('A origem precisa ser um arquivo');
    if (info.size > MAX_IMAGE) throw fail('Imagem maior que 40 MB');
    const hash = await sha256File(source); const id = `img_${hash.slice(0, 12)}`;
    const duplicate = post.media.find(item => item.id === id);
    if (duplicate) { if (rights && MEDIA_RIGHTS.includes(rights) && duplicate.rights !== rights) { duplicate.rights = rights; return { status: 'updated', mediaId: id, name: duplicate.name, rights }; } return { status: 'duplicate', mediaId: id, name: duplicate.name }; }
    const file = `${id}${extension}`; const target = path.join(this.#dir(post.id), 'midias', file);
    await mkdir(path.dirname(target), { recursive: true }); await copyFile(source, target);
    let width; let height;
    try { const { stdout } = await run(this.app.media?.ffprobe || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', target], { timeout: 20_000 }); const stream = JSON.parse(stdout).streams?.[0]; width = stream?.width; height = stream?.height; }
    catch (error) { await rm(target, { force: true }); throw fail(`Imagem inválida: ${String(error.stderr || error.message).split('\n')[0]}`); }
    if (!(width > 0)) { await rm(target, { force: true }); throw fail('Imagem inválida ou ilegível'); }
    const item = { id, file, name: name || path.basename(source), rights: MEDIA_RIGHTS.includes(rights) ? rights : 'pending', sha256: hash, metadata: { width, height, sizeBytes: info.size }, ...(OBRAS.has(obra) ? { obra } : {}), source: origin, importedAt: new Date().toISOString() };
    post.media.push(item);
    return { status: 'imported', mediaId: id, name: item.name, rights: item.rights };
  }

  /** Importa imagens do computador (`sources`) e/ou de um projeto de vídeo (`fromProject`). Duplicadas só atualizam os direitos. */
  async importMedia({ id, sources = [], fromProject, rights, obra }) {
    await this.app.requireFeature('media.import');
    if ((!Array.isArray(sources) || sources.some(item => typeof item !== 'string') || sources.length > 100)) throw fail('Escolha de 1 a 100 arquivos');
    if (!sources.length && !fromProject?.mediaIds?.length) throw fail('Informe arquivos (sources) ou imagens de um projeto (fromProject).');
    if (rights !== undefined && !MEDIA_RIGHTS.includes(rights)) throw fail('Direitos inválidos: use pending, owned, licensed ou authorized');
    const results = [];
    const post = await this.#mutate(id, async current => {
      for (const source of sources) { try { results.push({ source, ...(await this.#addImage(current, path.resolve(source), { rights, obra, origin: { type: 'file', value: path.resolve(source) } })) }); } catch (error) { results.push({ source, status: 'failed', error: error.message }); } }
      if (fromProject?.mediaIds?.length) {
        const project = await readProjectDirectory(fromProject.path).catch(error => { throw fail(`Projeto de vídeo não encontrado: ${error.message}`, 'PROJECT_NOT_FOUND'); });
        for (const mediaId of fromProject.mediaIds) {
          const item = project.media.find(entry => entry.id === mediaId);
          if (!item || item.kind !== 'image') { results.push({ source: mediaId, status: 'failed', error: 'Não é uma imagem deste projeto' }); continue; }
          try { const uri = (await this.app.resolveMediaPath(item)) || item.uri; results.push({ source: mediaId, ...(await this.#addImage(current, uri, { rights: rights || (item.rights !== 'pending' ? item.rights : 'pending'), obra: obra || item.obra, name: item.name, origin: { type: 'project', value: path.resolve(fromProject.path), mediaId } })) }); }
          catch (error) { results.push({ source: mediaId, status: 'failed', error: error.message }); }
        }
      }
    });
    const count = status => results.filter(item => item.status === status).length;
    return { ...(await this.#view(post, { detail: true })), results, imported: count('imported'), updated: count('updated'), duplicates: count('duplicate'), failed: count('failed') };
  }

  /** Arquivo enviado pela tela (arrastar ou escolher no navegador): grava em staging e cai no mesmo caminho da importação. */
  async upload({ id, name, stream, size, rights }) {
    await this.#read(id);
    if (!(size > 0) || size > MAX_IMAGE) throw fail('Envie uma imagem de até 40 MB');
    const safeName = path.basename(String(name || 'imagem')).replace(/[^\w.\- ]+/g, '_').slice(-120) || 'imagem';
    const staging = await mkdtemp(path.join(os.tmpdir(), 'contentlab-post-upload-')); const file = path.join(staging, safeName);
    try {
      let received = 0; stream.on('data', chunk => { received += chunk.length; if (received > size) stream.destroy(new Error('Tamanho maior que o anunciado')); });
      await pipeline(stream, createWriteStream(file, { mode: 0o600 }));
      if (received !== size) throw fail('Envio incompleto');
      const results = [];
      const post = await this.#mutate(id, async current => { results.push(await this.#addImage(current, file, { rights, name: safeName, origin: { type: 'upload', value: safeName } })); });
      return { ...results[0], post: await this.#view(post, { detail: true }) };
    } finally { await rm(staging, { recursive: true, force: true }); }
  }

  async removeMedia({ id, mediaId }) {
    let detached = 0;
    const post = await this.#mutate(id, async current => {
      const item = current.media.find(entry => entry.id === mediaId); if (!item) throw fail(`Imagem não está no post: ${mediaId}`, 'MEDIA_MISSING');
      current.media = current.media.filter(entry => entry.id !== mediaId); detached = detach(current.conteudo, mediaId);
      await rm(path.join(this.#dir(id), 'midias', item.file), { force: true });
    });
    return { ...(await this.#view(post, { detail: true })), detached };
  }

  // ---- Geração ----

  /** Mídias do post (prioridade na escolha automática) mais, se há vínculo, as do projeto de vídeo, o pacote do personagem e a embalagem. */
  async #project(post) {
    const dir = this.#dir(post.id);
    const own = post.media.map(item => ({ id: item.id, kind: 'image', role: 'content', rights: item.rights, name: item.name, uri: path.join(dir, 'midias', item.file), metadata: item.metadata, ...(item.obra ? { obra: item.obra } : {}), source: item.source, library: 'post' }));
    const project = { media: own, creative: { packaging: {} } };
    if (post.link?.path) {
      const linked = await readProjectDirectory(post.link.path).catch(error => { throw fail(`O projeto de vídeo vinculado não abre (${error.message}). Troque ou remova o vínculo.`, 'PROJECT_NOT_FOUND'); });
      const resolved = await Promise.all(linked.media.map(async item => ({ ...item, uri: (await this.app.resolveMediaPath(item)) || item.uri })));
      project.media.push(...resolved.filter(item => !own.some(mine => mine.id === item.id)));
      project.creative = linked.creative || project.creative; if (linked.character) project.character = linked.character;
    }
    return project;
  }

  /**
   * Valida o conteúdo (regras, limites e direitos), renderiza os cards com o kit (`KitPost`, 1080×1080) e grava em
   * `output/` (e as prévias de 320 px em `previas/`). Chamada direta: são só stills, rápidos; não usa a Fila de processamento.
   * Com campos de conteúdo no pedido (uso do MCP), eles substituem o conteúdo salvo.
   */
  async generate({ id, tipo, ...rest }) {
    await this.app.requireFeature('media.import');
    if (this.running.has(id)) throw fail('Este post já está sendo gerado.', 'POST_BUSY');
    this.running.add(id);
    const task = this.chain.catch(() => {}).then(() => this.#generate(id, tipo, rest));
    this.chain = task; // um post por vez: dois Chromiums + bundle ao mesmo tempo disputam memória
    try { return await task; } finally { this.running.delete(id); }
  }

  async #generate(id, tipo, rest) {
    let post = await this.#read(id);
    const given = this.#content(Object.fromEntries(POST_CONTENT_KEYS.filter(key => rest[key] !== undefined).map(key => [key, rest[key]])));
    if (tipo && !POST_TYPES.includes(tipo)) throw fail(`Tipo inválido. Use: ${POST_TYPES.join(', ')}`);
    const project = await this.#project(post);
    // Valida antes de gravar: um pedido recusado não troca o conteúdo salvo do post.
    const built = buildPost({ tipo: tipo || post.tipo, ...clone(Object.keys(given).length ? given : post.conteudo) }, project);
    if (tipo || Object.keys(given).length) post = await this.#mutate(id, current => { if (tipo) current.tipo = tipo; if (Object.keys(given).length) current.conteudo = given; });
    const dir = this.#dir(id); const output = path.join(dir, 'output'); const previewDir = path.join(dir, 'previas');
    const staging = await mkdtemp(path.join(os.tmpdir(), 'contentlab-posts-')); const phonePreviews = [];
    try {
      const renderer = new MotionRenderer(path.join(this.app.dataDirectory, 'render'), { ffmpeg: this.ffmpeg });
      await renderer.posts(project, { cards: built.cards, directory: staging });
      await rm(output, { recursive: true, force: true }); await rm(previewDir, { recursive: true, force: true }); await mkdir(previewDir, { recursive: true });
      for (const card of built.cards) {
        const target = path.join(output, card.file); await mkdir(path.dirname(target), { recursive: true }); await copyFile(path.join(staging, card.file), target);
        const small = path.join(previewDir, `${card.file.replace(/\.png$/, '').replace(/[\\/]/g, '_')}-celular.png`);
        await run(this.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', target, '-vf', 'scale=320:-2:flags=lanczos', small], { timeout: 60_000 });
        phonePreviews.push(small);
      }
      if (built.legenda) await writeFile(path.join(output, 'legenda.txt'), built.legenda);
      if (built.textoYoutube) await writeFile(path.join(output, 'pacote-youtube', 'texto-youtube.txt'), `${built.textoYoutube}\n`);
    } finally { await rm(staging, { recursive: true, force: true }); }
    const previewNames = phonePreviews.map(file => path.basename(file));
    post = await this.#mutate(id, current => { current.generated = { at: new Date().toISOString(), hash: this.#hash(current), tipo: built.tipo, pacotes: built.pacotes.map(pack => ({ nome: pack.nome, pasta: pack.pasta, arquivos: pack.arquivos })), legenda: Boolean(built.legenda), ...(built.escolhas.length ? { escolhasAutomaticas: built.escolhas } : {}), previas: previewNames }; });
    return { postId: id, nome: post.name, tipo: built.tipo, pasta: output, formato: '1080x1080 (1:1, margem segura de 90 px)', pacotes: built.pacotes.map(pack => ({ ...pack, pasta: path.join(output, pack.pasta) })), legenda: built.legenda ? path.join(output, 'legenda.txt') : null, ...(built.escolhas.length ? { escolhasAutomaticas: built.escolhas } : {}), phonePreviews, post: await this.#view(post, { detail: true }), hint: 'Abra as versões de celular (320 px) e confira se cada card se lê em 1 segundo. Nada foi publicado: a pessoa publica manualmente. O post aparece na aba Posts do app.' };
  }

  /** Uso do MCP: cria o post se preciso (nome, vínculo com projeto) e gera. */
  async generateOrCreate({ postId, path: projectPath, nome, ...rest }) {
    let id = postId;
    if (!id) {
      const created = await this.create({ name: nome || [rest.tipo || 'post', rest.titulo || rest.pergunta || rest.cards?.[0]?.titulo].filter(Boolean).join(' ').slice(0, 60), tipo: rest.tipo || 'carrossel', link: projectPath ? { path: projectPath } : null });
      id = created.id;
    } else if (projectPath) await this.save({ id, link: { path: projectPath } });
    try { return await this.generate({ id, ...rest }); }
    catch (error) { throw Object.assign(error, { details: { ...(error.details || {}), postId: id } }); }
  }
}
