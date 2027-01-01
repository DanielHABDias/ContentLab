import { PLATFORMS, platformCopy } from '../core/platforms.js';
import path from 'node:path';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { GoogleAuth, readPrivate, writePrivate } from './google-auth.js';
import { GoogleApi, MIME, quote } from './google-api.js';
import { HEADERS, PROFILES } from './google-schema.js';
import { scriptChapters, BLOCK_LABELS } from '../core/script.js';
import { withProjectLock } from '../core/project-lock.js';
import { readProjectDirectory } from '../server/project-registry.js';
const hash = v => createHash('sha256').update(String(v)).digest('hex');
const profileFor = cfg => cfg.channelName ? {rootName:cfg.channelName,sheetName:`Canal do YT — V1.0 (${cfg.channelName})`} : PROFILES[cfg.profile];
const ID_LABEL = /\b(?:VD|SH)_(\d+)\b/g;
const idNumber = id => Number(String(id).split('_')[1]);
const titleWithoutLabel = title => String(title || '').replace(/^\s*(?:VD|SH)_\d{4,}\s*[—–-]\s*/, '');
/** Maior número de produção já presente na planilha (IDs VD_/SH_ em qualquer aba e marcas-d'água LAST_ID_*). VD e SH dividem uma sequência só. */
export function sheetHighestNumber(values) {
    let highest = 0;
    for (const v of Object.values(values).flat(2)) for (const m of String(v).matchAll(ID_LABEL)) highest = Math.max(highest, Number(m[1]));
    for (const r of values.Config || []) if (/^LAST_ID_(?:VD|SH)$/.test(r[0] || '') || r[0] === 'LAST_ID') { const n = Number(r[1] || 0); if (Number.isSafeInteger(n) && n > 0) highest = Math.max(highest, n); }
    if (!Number.isSafeInteger(highest)) throw new Error('ID de produção fora do intervalo suportado.');
    return highest;
}
const cell = v => ({ userEnteredValue: { stringValue: String(v ?? '') } });
export function googleId(v) { const s = String(v || '').trim(); if (!s || /^[\w-]+$/.test(s))
    return s; const u = new URL(s); if (!['drive.google.com', 'docs.google.com'].includes(u.hostname))
    throw new Error('Use um link Google válido.'); const m = u.pathname.match(/\/(?:folders|d)\/([\w-]+)/); if (!m)
    throw new Error('Link Google inválido.'); return m[1]; }
export function documentContent(project) { const p = []; const add = (text, style = 'NORMAL_TEXT') => p.push({ text: String(text || '') + '\n', style }); add(project.title, 'TITLE'); add('Briefing — NÃO NARRAR', 'HEADING_1'); for (const k of ['thesis', 'audience', 'promise', 'notes'])
    if (project.creative?.brief?.[k])
        add(project.creative.brief[k]); add('Embalagem — NÃO NARRAR', 'HEADING_1'); for (const k of ['titleA', ...(project.type === 'short' ? [] : ['titleB']), 'description'])
    if (project.creative?.packaging?.[k])
        add(project.creative.packaging[k]); for (const platform of PLATFORMS.filter(item => item.id !== 'youtube')) {
    const copy = platformCopy(project.creative?.packaging, platform.id);
    if (copy.description) { add(platform.label, 'HEADING_2'); add([copy.description, copy.tags].filter(Boolean).join('\n')); }
} for (const c of scriptChapters(project.creative?.script || {})) {
    add(c.title, 'HEADING_1');
    for (const b of c.blocks) {
        add(`${BLOCK_LABELS[b.type]}${b.type === 'narration' ? '' : ' — NÃO NARRAR'}`, 'HEADING_2');
        add(b.text);
    }
} if (project.creative?.script?.sources) {
    add('Fontes — NÃO NARRAR', 'HEADING_1');
    add(project.creative.script.sources);
} return p; }
export const docText = doc => (doc.body?.content || []).map(x => (x.paragraph?.elements || []).map(e => e.textRun?.content || '').join('')).join('');
export function schemaIssues(meta, values) { return Object.entries(HEADERS).flatMap(([name, headers]) => { const props = meta.sheets.find(s => s.properties.title === name)?.properties; if (!props)
    return [{ name, kind: 'missing' }]; const rows = values[name] || []; return JSON.stringify(rows[0]?.slice(0, headers.length) || []) === JSON.stringify(headers) ? [] : [{ name, kind: rows.length ? 'mismatch' : 'empty' }]; }); }
const sheetUrl = value => {const s=String(value||'');const formula=s.match(/^=\s*(?:HYPERLINK|HIPERLINK)\(\s*"((?:[^"]|"")*)"\s*[,;]/i);return formula?formula[1].replaceAll('""','"'):s;};
export function safeGoogleLink(value){try{const u=new URL(sheetUrl(value));return u.protocol==='https:'&&['docs.google.com','drive.google.com'].includes(u.hostname)&&!u.port&&!u.username&&!u.password?u.href:'';}catch{return '';}}
export function safeVideoLink(value){try{const u=new URL(sheetUrl(value));return u.protocol==='https:'&&['youtube.com','www.youtube.com','youtu.be'].includes(u.hostname)&&!u.port&&!u.username&&!u.password?u.href:'';}catch{return '';}}
export class GoogleSync {
    constructor(app, { auth = null, api = null } = {}) { this.app = app; this.directory = path.join(app.dataDirectory, 'google'); this.file = path.join(this.directory, 'sync.json'); this.auth = auth || new GoogleAuth(this.directory); this.api = api || new GoogleApi(this.auth); this.chain = Promise.resolve(); this.running = false; }
    async exclusive(task) { const run = async () => { await mkdir(this.directory, { recursive: true, mode: 0o700 }); return withProjectLock(this.directory, 'sincronização Google', task); }; const p = this.chain.then(run, run); this.chain = p.catch(() => { }); return p; }
    config() { return readPrivate(this.file, { installation: randomUUID(), profile: 'contentlab', automatic: false, projects: {} }); }
    async status() { const cfg = await this.config(); const a = await this.auth.status(); const credentials = await readPrivate(this.auth.file, {}); return { ...a, profile: cfg.profile, channelName: cfg.channelName || a.channelName || '', automatic: cfg.automatic, rootId: cfg.rootId || '', spreadsheetId: cfg.spreadsheetId || '', prepared: Boolean(cfg.prepared), pickedIds: credentials.pickedIds || [], running: this.running, attempt: cfg.attempt?.state==='running'&&!this.running?{...cfg.attempt,state:'partial',error:'Tentativa interrompida; reconcilie antes de repetir.'}:cfg.attempt||null, lastSync: cfg.lastSync || null, warnings:cfg.warnings||[], error: a.error || cfg.error || null, projects: Object.values(cfg.projects).map(({ id, docId, revision, syncedAt }) => ({ id, docId, revision, syncedAt })) }; }
    async configure({ credentials, profile, automatic, resetStructure = false } = {}) {
        let bootstrap=false;
        await this.exclusive(async () => {
            if(profile!==undefined&&!PROFILES[profile])throw new Error('Perfil inválido.');
            let cfg=await this.config();
            if(resetStructure){await writePrivate(path.join(this.directory,`sync-archive-${Date.now()}.json`),cfg);cfg={installation:randomUUID(),profile:profile||cfg.profile,automatic:false,projects:{}};}
            if(credentials){
                await this.auth.configure(credentials);
                const authFile=await readPrivate(this.auth.file,{}), conn=authFile.connection;
                if(conn){
                    if(cfg.rootId&&cfg.rootId!==conn.rootId){await writePrivate(path.join(this.directory,`sync-archive-${Date.now()}.json`),cfg);cfg={projects:{}};}
                    cfg={...cfg,installation:conn.installation,profile:'contentlab',channelName:conn.channel.name,rootId:conn.rootId,spreadsheetId:conn.spreadsheetId||cfg.spreadsheetId||'',automatic:false};
                    bootstrap=true;
                } else cfg.automatic=false;
            }
            if(profile!==undefined){if(cfg.folders&&cfg.profile!==profile)throw new Error('Escolha outro destino antes de alterar o perfil vinculado.');cfg.profile=profile;}
            if(automatic!==undefined){if(typeof automatic!=='boolean')throw new Error('Opção automática inválida.');cfg.automatic=automatic;}
            await writePrivate(this.file,cfg);
        });
        if(bootstrap){await this.prepare(); if((await this.config()).automatic) await this.sync();}
        return this.status();
    }
    connect(input = {}) { return this.exclusive(() => this.auth.authorize({ picker: input.picker === true })); }
    disconnect() { return this.exclusive(async () => {
        await this.auth.disconnect();
        const cfg = await this.config();
        cfg.automatic = false; cfg.error = null;
        await writePrivate(this.file, cfg);
        return this.status();
    }); }
    inspect(input = {}) { return this.exclusive(async () => { const found = await this.discover(await this.config(), input); return { root: found.root, sheet: found.sheet, issues: found.issues, visibility: 'A busca encontra apenas arquivos autorizados para este app. Se já existe uma estrutura, selecione-a no Google antes de criar.' }; }); }
    async discover(cfg,{rootId='',spreadsheetId=''}={}) {
        const profile=profileFor(cfg), rid=googleId(rootId)||cfg.rootId;
        const root=rid?await this.api.file(rid):await this.api.find(profile.rootName,MIME.folder);
        if(root&&(root.mimeType!==MIME.folder||root.trashed))throw new Error('Escolha uma pasta raiz válida.');
        const sid=googleId(spreadsheetId)||cfg.spreadsheetId;
        let sheet=sid?await this.api.file(sid):root?await this.api.find(profile.sheetName,MIME.sheet,root.id):null;
        if(!sheet&&root){
            const candidates=await this.api.list(`mimeType='${MIME.sheet}' and '${quote(root.id)}' in parents`),compatible=[];
            for(const candidate of candidates){const snapshot=await this.snapshot(candidate.id);const recognizable=snapshot.meta.sheets.some(s=>['Produções','Ideias'].includes(s.properties.title));if(recognizable){const issues=schemaIssues(snapshot.meta,snapshot.values);if(issues.some(i=>i.kind==='mismatch'))throw new Error('Já existe uma planilha do canal com cabeçalhos incompatíveis. Confira-a antes de criar outra.');compatible.push(candidate);}}
            if(compatible.length>1)throw new Error('Há mais de uma planilha no padrão do canal. Informe a planilha correta no JSON.');
            sheet=compatible[0]||null;
        }
        if(sheet&&(sheet.mimeType!==MIME.sheet||sheet.trashed))throw new Error('Escolha uma planilha nativa Google Sheets.');
        if(sheet&&root&&!sheet.parents?.includes(root.id))throw new Error('A planilha precisa estar dentro da raiz escolhida.');
        if(sheet&&!root)throw new Error('Informe a pasta raiz que já contém essa planilha.');
        const snapshot=sheet?await this.snapshot(sheet.id):null;
        return {root,sheet,issues:snapshot?schemaIssues(snapshot.meta,snapshot.values):[]};
    }
    async snapshot(id) { const meta = await this.api.sheets(id, '?fields=spreadsheetId,sheets.properties'); const names = Object.keys(HEADERS).filter(n => meta.sheets.some(s => s.properties.title === n)); const v = names.length ? await this.api.sheets(id, '/values:batchGet?' + names.map(n => `ranges=${encodeURIComponent("'" + n + "'!A:AZ")}`).join('&') + '&valueRenderOption=FORMULA') : { valueRanges: [] }; return { meta, values: Object.fromEntries(names.map((n, i) => [n, v.valueRanges[i]?.values || []])) }; }
    /** Pasta de destino de um grupo (Roteiros/Thumbnails): plana por padrão, subpasta legada só se o Drive já a tem. */
    groupFolder(cfg, group, type) { return cfg.folders[`${group}/${type === 'short' ? 'Shorts' : 'Longos'}`] || cfg.folders[group]; }
    async ensure(name, mime, parent, key) { let f = await this.api.find(name, mime, parent); if (!f)
        f = await this.api.create(name, mime, parent, key); const verified = await this.api.file(f.id); if (verified.mimeType !== mime || verified.trashed || parent && !verified.parents?.includes(parent))
        throw new Error('Arquivo Google com identidade/pasta incompatível.'); return verified; }
    prepare(input = {}) { return this.exclusive(async () => { if ((await this.auth.status()).authorizing) throw new Error('Conclua a autorização Google antes de preparar a estrutura.'); const cfg = await this.config(); if (cfg.prepared && ((input.rootId && googleId(input.rootId) !== cfg.rootId) || (input.spreadsheetId && googleId(input.spreadsheetId) !== cfg.spreadsheetId)))
        throw new Error('Desconecte antes de trocar a estrutura vinculada.'); const found = await this.discover(cfg, input); if (found.issues.some(i => i.kind === 'mismatch'))
        throw new Error('Cabeçalhos incompatíveis. Nenhum dado foi sobrescrito.'); const profile = profileFor(cfg); const save = () => writePrivate(this.file, cfg); const root = found.root || await this.ensure(profile.rootName, MIME.folder, null, `${cfg.installation}:root`); cfg.rootId = root.id; await save(); const sheet = found.sheet || await this.ensure(profile.sheetName, MIME.sheet, root.id, `${cfg.installation}:sheet`); cfg.spreadsheetId = sheet.id; await save(); cfg.folders ||= {};
        cfg.folders.Backgrounds = (await this.ensure('Backgrounds', MIME.folder, root.id, `${cfg.installation}:Backgrounds`)).id; await save(); for (const group of ['Roteiros', 'Thumbnails']) {
        // Numeração única entre longos e Shorts: Roteiros e Thumbnails ficam planos, sem Longos/Shorts.
        // Drives já preparados com subpastas legadas continuam usando-as (ver groupFolder).
        cfg.folders[group] = (await this.ensure(group, MIME.folder, root.id, `${cfg.installation}:${group}`)).id;
        await save();
    } await this.repair(cfg); await this.#advanceCounter((await this.snapshot(cfg.spreadsheetId)).values); cfg.prepared = true; cfg.error = null; await save(); return this.status(); }); }
    row(sheetId, row, values) { return { updateCells: { range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: 0, endColumnIndex: values.length }, rows: [{ values: values.map(cell) }], fields: 'userEnteredValue' } }; }
    async repair(cfg) {
        let snap = await this.snapshot(cfg.spreadsheetId);
        const issues = schemaIssues(snap.meta, snap.values);
        if (issues.some(i => i.kind === 'mismatch'))
            throw new Error('Cabeçalhos incompatíveis.');
        const rows = snap.values.Config || [];
        if (new Set(rows.slice(1).filter(r => r[0]).map(r => r[0])).size !== rows.slice(1).filter(r => r[0]).length)
            throw new Error('Chaves duplicadas na aba Config.');
        const binding = rows.find(r => r[0] === 'CURRENT_SPREADSHEET_ID');
        if (binding && binding[1] !== cfg.spreadsheetId)
            throw new Error('Config aponta para outra planilha. Repare o vínculo da cópia antes de continuar.');
        const owner = rows.find(r => r[0] === 'CONTENTLAB_INSTALLATION_ID');
        if (owner && owner[1] !== cfg.installation)
            throw new Error('Esta planilha pertence a outra instalação do Content Lab.');
        let sid = Math.max(0, ...snap.meta.sheets.map(s => s.properties.sheetId)) + 1;
        const requests = [];
        for (const [name, headers] of Object.entries(HEADERS)) {
            let props = snap.meta.sheets.find(s => s.properties.title === name)?.properties;
            if (!props) {
                props = { sheetId: sid++, title: name, gridProperties: { rowCount: 1000, columnCount: 26, frozenRowCount: 1 }, hidden: name === 'Config' };
                requests.push({ addSheet: { properties: props } });
            }
            else
                requests.push({ updateSheetProperties: { properties: { sheetId: props.sheetId, gridProperties: { frozenRowCount: 1 }, ...(name === 'Config' ? { hidden: true } : {}) }, fields: name === 'Config' ? 'gridProperties.frozenRowCount,hidden' : 'gridProperties.frozenRowCount' } });
            if (issues.some(i => i.name === name))
                requests.push(this.row(props.sheetId, 0, headers));
        }
        if (requests.length)
            await this.api.sheets(cfg.spreadsheetId, ':batchUpdate', { method: 'POST', body: { requests } });
        snap = await this.snapshot(cfg.spreadsheetId);
        if (schemaIssues(snap.meta, snap.values).length)
            throw new Error('Falha ao validar as abas criadas.');
        const config = snap.values.Config;
        const props = snap.meta.sheets.find(s => s.properties.title === 'Config').properties;
        const links = { CURRENT_SPREADSHEET_ID: cfg.spreadsheetId, CONTENTLAB_INSTALLATION_ID: cfg.installation, ROOT_FOLDER_ID: cfg.rootId, ...Object.fromEntries(Object.entries(cfg.folders).map(([k, v]) => ['FOLDER_' + k.replace('/', '_'), v])) };
        const updates = [];
        for (const [k, v] of Object.entries(links)) {
            let i = config.findIndex(r => r[0] === k);
            if (i < 0) {
                i = config.length;
                config.push([k, v, 'Content Lab']);
            }
            else
                config[i] = [k, v, config[i][2] || 'Content Lab'];
            updates.push(this.row(props.sheetId, i, config[i]));
        }
        await this.api.sheets(cfg.spreadsheetId, ':batchUpdate', { method: 'POST', body: { requests: updates } });
        const check = await this.snapshot(cfg.spreadsheetId);
        for (const [k, v] of Object.entries(links))
            if (check.values.Config.find(r => r[0] === k)?.[1] !== v)
                throw new Error('Vínculos Google não conferem após a escrita.');
    }
    sync({ path: directory, reconcile = false } = {}) { return this.exclusive(async () => { this.running = true; const cfg = await this.config(); try {
        if ((await this.auth.status()).authorizing) throw new Error('Conclua a autorização Google antes de sincronizar.');
        if (!cfg.prepared)
            throw new Error('Prepare a estrutura primeiro.');
        const target = directory ? path.resolve(directory) : null;
        const interrupted = cfg.attempt && ['running','partial'].includes(cfg.attempt.state);
        if (interrupted && (!reconcile || cfg.attempt.path !== target)) throw new Error('Sincronização anterior incompleta. Reconcilie o mesmo escopo antes de iniciar outra.');
        const projects = directory ? [{ path: target }] : await this.app.registry.list({ withSize: false, discover: true });
        cfg.warnings=[];
        const results = [], failures = [];
        const journal = interrupted ? [...(cfg.attempt.journal || [])] : [];
        cfg.attempt = { id: randomUUID(), path: target, state: 'running', done: 0, total: projects.length, phase: 'Conferindo projetos', journal, startedAt: new Date().toISOString() };
        await writePrivate(this.file,cfg);
        const record = async (entry) => { cfg.attempt.journal.push({ ...entry, at: new Date().toISOString() }); cfg.attempt.phase = entry.phase; await writePrivate(this.file,cfg); };
        for (const entry of projects) {
            if (['missing', 'invalid'].includes(entry.status)) { cfg.attempt.done++; continue; }
            try {
                await record({ phase:'Conferindo projeto', projectPath: entry.path });
                const local = await readProjectDirectory(entry.path);
                const productionId = await this.app.registry?.productionIdFor?.(local, entry.path).catch(() => null) || local.productionId;
                results.push(await this.syncProject(cfg, productionId ? { ...local, productionId } : local, { record, manual: Boolean(directory) }));
                cfg.attempt.done++;
            } catch (error) { failures.push(`${entry.title || path.basename(entry.path)}: ${error.message}`); break; }
            await writePrivate(this.file, cfg);
        }
        if (failures.length) throw new Error(`${results.length} projeto(s) conferido(s); ${failures.length} pendência(s): ${failures.join(' · ')}`);
        cfg.attempt.state = 'completed'; cfg.attempt.phase = 'Conferido'; cfg.attempt.finishedAt = new Date().toISOString();
        cfg.lastSync = new Date().toISOString();
        cfg.error = null;
        await writePrivate(this.file, cfg);
        return { results, status: await this.status() };
    }
    catch (e) {
        cfg.error = e.message;
        if (cfg.attempt?.state === 'running') { cfg.attempt.state = 'partial'; cfg.attempt.error = e.message; cfg.attempt.finishedAt = new Date().toISOString(); }
        await writePrivate(this.file, cfg);
        throw e;
    }
    finally {
        this.running = false;
    } }); }
    async syncProject(cfg, project, { record = async () => {}, manual = false } = {}) {
        const key = hash(project.id);
        const id = project.productionId;
        const early = cfg.projects[key];
        const pack = project.creative?.packaging || {};
        const variants = [['A', pack.thumbnailA || pack.thumbnailMediaId]];
        if (project.type !== 'short') variants.push(['B', pack.thumbnailB]);
        // Older project syncs could record a revision after uploading only the selected thumbnail.
        const hasThumbnails = variants.some(([, mediaId]) => mediaId);
        if (early?.revision === project.revision && early.id === id && (!manual || early.manualRevision === project.revision) &&
            (!hasThumbnails || early.allThumbnailVariantsSynced))
            return { id: early.id, unchanged: true };
        const snap = await this.snapshot(cfg.spreadsheetId);
        if (schemaIssues(snap.meta, snap.values).length)
            throw new Error('As abas mudaram. Valide a estrutura novamente.');
        const config = structuredClone(snap.values.Config);
        if (new Set(config.slice(1).filter(r => r[0]).map(r => r[0])).size !== config.slice(1).filter(r => r[0]).length)
            throw new Error('Chaves duplicadas na aba Config.');
        if (config.find(r => r[0] === 'CURRENT_SPREADSHEET_ID')?.[1] !== cfg.spreadsheetId || config.find(r => r[0] === 'CONTENTLAB_INSTALLATION_ID')?.[1] !== cfg.installation)
            throw new Error('Vínculo da planilha alterado.');
        const rows = snap.values['Produções'];
        const prefix = project.type === 'short' ? 'SH' : 'VD';
        // O ID da linha, do Doc e das thumbnails é o ID de produção do projeto no app; a planilha nunca aloca outro.
        if (!/^(?:VD|SH)_\d{4,}$/.test(id || ''))
            throw new Error('Projeto sem ID de produção. Abra-o no app para receber o ID antes de sincronizar.');
        if (!id.startsWith(prefix + '_'))
            throw new Error('ID incompatível com o tipo do projeto.');
        const number = idNumber(id);
        if (!Number.isSafeInteger(number)) throw new Error('ID de produção fora do intervalo suportado.');
        const linked = cfg.projects[key];
        if (linked?.id && linked.id !== id) {
            if (linked.docId || linked.managed) throw new Error(`${id}: este projeto já está vinculado a ${linked.id} na planilha. Nada foi gravado; confira o vínculo antes de continuar.`);
            delete cfg.projects[key]; // só havia uma reserva antiga, sem Doc nem linha
        }
        const prior = cfg.projects[key];
        // A sequência da planilha pode estar à frente do contador do app: o contador avança, nunca volta nem reaproveita.
        const appLast = await this.#advanceCounter(snap.values);
        const ledgerKey = `CONTENTLAB_PROJECT_${key}`;
        const taken = message => new Error(`${id}: ID já usado na planilha${message}. Nada foi gravado.`);
        const owner = config.find(r => String(r[0] || '').startsWith('CONTENTLAB_PROJECT_') && r[1] === id && r[0] !== ledgerKey);
        if (owner) throw taken(' por outro projeto');
        if (config.some(r => String(r[0] || '').startsWith('OP_') && r[1] === id)) throw taken(' (reservado antes)');
        const sameNumber = rows.slice(1).find(r => r[0] !== id && /^(?:VD|SH)_\d+$/.test(r[0] || '') && idNumber(r[0]) === number);
        if (sameNumber) throw taken(` (a linha ${sameNumber[0]} tem o mesmo número; longos e Shorts dividem a sequência)`);
        const hits = rows.map((r, i) => r[0] === id ? i : -1).filter(i => i >= 0);
        if (hits.length > 1)
            throw new Error(`${id} duplicado na planilha.`);
        const index = hits[0] ?? rows.length;
        if (!prior) { cfg.projects[key] = {id}; await writePrivate(this.file,cfg); }
        if (index < rows.length && !prior?.managed && config.find(r=>r[0]===ledgerKey)?.[1]!==id) {
            const row=rows[index], pack=project.creative?.packaging||{}, thesis=project.creative?.brief?.thesis||'';
            const agrees=row[1]===(project.type==='short'?'SHORT':'LONGO')&&((pack.titleA&&row[5]===pack.titleA)||(thesis&&row[2]===thesis));
            if(!agrees)throw taken(' por outra produção (não foi sobrescrito)');
            const url=safeGoogleLink(row[9]);
            if(row[9]&&!url)throw new Error(`${id}: vínculo de roteiro inválido na planilha.`);
            if(url){const docId=googleId(url), expectedFolder=cfg.projects[key]?.folderId || this.groupFolder(cfg, 'Roteiros', project.type), f=await this.api.file(docId);if(f.mimeType!==MIME.doc||f.trashed||!f.parents?.includes(expectedFolder))throw new Error(`${id}: confira a identidade e pasta do roteiro existente.`);const remote=await this.api.docs(docId);cfg.projects[key]={...cfg.projects[key],id,docId,docHash:hash(docText(remote)),docRevision:remote.revisionId};await writePrivate(this.file,cfg);}
        }
        const existing = rows[index] || [];
        if (prior?.managed)
            for (const [c, v] of Object.entries(prior.managed).filter(([c]) => c !== '3'))
                if (String(existing[Number(c)] ?? '') !== v)
                    throw new Error(`${id}: célula editada no Google. Reconcilie antes de sincronizar.`);
        let checkpoint = cfg.projects[key];
        const folder = checkpoint?.folderId || this.groupFolder(cfg, 'Roteiros', project.type);
        if (!checkpoint?.docId) {
            const documentKey = `${cfg.installation}:${key}:script`;
            const files = await this.api.list(`appProperties has { key='contentlabKey' and value='${quote(documentKey)}' }`);
            if (files.length > 1)
                throw new Error('Documentos duplicados.');
            await record({ phase:'Localizando ou criando roteiro', id, key:documentKey });
            const f = files[0] || await this.api.create(`${id} — ${titleWithoutLabel(project.title)}`, MIME.doc, folder, documentKey);
            checkpoint = cfg.projects[key] = { ...checkpoint, id, docId: f.id };
            await writePrivate(this.file, cfg);
        }
        const docId = checkpoint.docId;
        const f = await this.api.file(docId);
        if (f.trashed || f.mimeType !== MIME.doc || !f.parents?.includes(folder))
            throw new Error('Roteiro movido ou substituído no Google.');
        const doc = await this.api.docs(docId);
        const current = docText(doc);
        if (checkpoint.pendingDocHash && checkpoint.pendingDocHash === hash(current)) {
            checkpoint.docHash = hash(current);
            checkpoint.docRevision = doc.revisionId;
            delete checkpoint.pendingDocHash;
            await writePrivate(this.file, cfg);
        }
        if (checkpoint.docHash && (checkpoint.docHash !== hash(current) || checkpoint.docRevision && checkpoint.docRevision !== doc.revisionId) || !checkpoint.docHash && current.trim())
            throw new Error(`${id}: roteiro editado no Google ou escrita anterior não confirmada. Não foi sobrescrito.`);
        const paragraphs = documentContent(project);
        const text = paragraphs.map(p => p.text).join('');
        const requests = [];
        const end = doc.body?.content?.at(-1)?.endIndex || 1;
        if (end > 2)
            requests.push({ deleteContentRange: { range: { startIndex: 1, endIndex: end - 1 } } });
        requests.push({ insertText: { location: { index: 1 }, text } });
        requests.push({ updateParagraphStyle: { range: { startIndex: 1, endIndex: text.length + 1 }, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } });
        let offset = 1;
        for (const p of paragraphs) {
            if (p.style !== 'NORMAL_TEXT')
                requests.push({ updateParagraphStyle: { range: { startIndex: offset, endIndex: offset + p.text.length }, paragraphStyle: { namedStyleType: p.style }, fields: 'namedStyleType' } });
            offset += p.text.length;
        }
        let verified = doc;
        if (current !== text + '\n') {
            checkpoint.pendingDocHash = hash(text + '\n');
            await writePrivate(this.file, cfg);
            await record({ phase:'Gravando roteiro', id, docId, expectedRevision:doc.revisionId });
            await this.api.docs(docId, ':batchUpdate', { method: 'POST', body: { writeControl: { requiredRevisionId: doc.revisionId }, requests } });
            verified = await this.api.docs(docId);
            if (docText(verified) !== text + '\n') throw new Error('Texto do roteiro divergiu na leitura de retorno.');
        }
        await record({ phase:'Roteiro conferido', id, docId, revision:verified.revisionId });
        checkpoint.docHash = hash(docText(verified));
        checkpoint.docRevision = verified.revisionId;
        delete checkpoint.pendingDocHash;
        await writePrivate(this.file, cfg);
        const managed = { 0: id, 1: project.type === 'short' ? 'SHORT' : 'LONGO', 2: project.creative?.brief?.thesis || project.title, 5: pack.titleA || '', 6: project.type === 'short' ? '' : pack.titleB || '', 9: `https://docs.google.com/document/d/${docId}/edit` };
        if (project.type === 'short') managed[8] = '';
        // Primeira adoção de uma linha preenchida à mão: tese e título B já escritos e diferentes não são sobrescritos.
        if (!prior?.managed && index < rows.length) for (const col of [2, 6]) if (String(existing[col] ?? '').trim() && String(existing[col]) !== String(managed[col] ?? '')) managed[col] = existing[col];
        for (const [variant, mediaId] of variants) {
            const column = variant === 'A' ? 7 : 8;
            if (prior?.managed?.[column] !== undefined) managed[column] = prior.managed[column];
            if(!mediaId)continue;
            const media=project.media?.find(m=>m.id===mediaId);
            if(!media||media.kind!=='image'||!['owned','licensed','authorized'].includes(media.rights)){cfg.warnings||=[];cfg.warnings.push(`${id}: thumbnail ${variant} aguarda arquivo e direitos confirmados.`);continue;}
            const file=await this.app.resolveMediaPath(media);if(!file)throw new Error(`${id}: arquivo da thumbnail ${variant} não encontrado.`);
            if((await stat(file)).size>8*1024*1024)throw new Error(`${id}: thumbnail acima de 8 MB.`);const bytes=await readFile(file);const digest=createHash('sha256').update(bytes).digest('hex');
            const mime=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':bytes[0]===255&&bytes[1]===216?'image/jpeg':bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'?'image/webp':null;
            if(!mime)throw new Error(`${id}: formato da thumbnail ${variant} inválido.`);
            const digits=String(number).padStart(4,'0'),parent=this.groupFolder(cfg, 'Thumbnails', project.type),keyName=`${cfg.installation}:${key.slice(0,24)}:${variant}:${digest.slice(0,16)}`;
            const files=await this.api.list(`appProperties has { key='contentlabKey' and value='${quote(keyName)}' }`);if(files.length>1)throw new Error('Thumbnails duplicadas no Drive.');
            await record({phase:'Enviando thumbnail '+variant,id,variant,key:keyName,parent,sha256:digest,bytes:bytes.length});
            const uploaded=files[0]||await this.api.uploadImage(project.type==='short'?`TH_${digits}`:`TH_${digits}_${variant}`,file,mime,parent,keyName);
            const verified=await this.api.file(uploaded.id);if(verified.mimeType!==mime||!verified.parents?.includes(parent)||verified.trashed)throw new Error('Thumbnail enviada para um destino incompatível.');
            await record({phase:'Thumbnail conferida '+variant,id,variant,fileId:uploaded.id,parent,sha256:digest});
            managed[column]=`https://drive.google.com/file/d/${uploaded.id}/view`;
        }
        const stage = project.stages?.find(s => s.state === 'active' || s.state === 'changes_requested')?.id;
        const status = ({ brief: 'PESQUISA', packaging: 'PLANEJADO', script: 'ROTEIRO', media: 'ASSETS', narration: 'ASSETS', edit: 'EDIÇÃO', review: 'REVISÃO FINAL' })[stage] || (project.stages?.length && project.stages.every(s => s.state === 'approved') ? 'PRONTO' : 'PLANEJADO');
        if (index === rows.length || prior?.managed?.[3] !== undefined && String(existing[3] ?? '') === prior.managed[3])
            managed[3] = status;
        const props = snap.meta.sheets.find(s => s.properties.title === 'Produções').properties;
        const cp = snap.meta.sheets.find(s => s.properties.title === 'Config').properties;
        const updates = Object.entries(managed).map(([c, v]) => ({ updateCells: { range: { sheetId: props.sheetId, startRowIndex: index, endRowIndex: index + 1, startColumnIndex: Number(c), endColumnIndex: Number(c) + 1 }, rows: [{ values: [cell(v)] }], fields: 'userEnteredValue' } }));
        if (index >= props.gridProperties.rowCount)
            updates.unshift({ appendDimension: { sheetId: props.sheetId, dimension: 'ROWS', length: 100 } });
        const watermark = Math.max(appLast, sheetHighestNumber(snap.values), number);
        for (const [k, v] of [['LAST_ID_VD', String(watermark)], [ledgerKey, id]]) {
            let i = config.findIndex(r => r[0] === k);
            if (i < 0) {
                i = config.length;
                config.push([k, v, 'Content Lab']);
            }
            else
                config[i] = [k, v, config[i][2] || 'Content Lab'];
            updates.push(this.row(cp.sheetId, i, config[i]));
        }
        const fresh = await this.snapshot(cfg.spreadsheetId);
        if (JSON.stringify(fresh.values) !== JSON.stringify(snap.values))
            throw new Error('A planilha mudou durante a sincronização. Releia e tente novamente.');
        await record({ phase:'Gravando planilha', id, spreadsheetId:cfg.spreadsheetId });
        if(this.api.atomicSheetUpdate)await this.api.atomicSheetUpdate(cfg.spreadsheetId,snap.values,updates);else await this.api.sheets(cfg.spreadsheetId, ':batchUpdate', { method: 'POST', body: { requests: updates } });
        const check = await this.snapshot(cfg.spreadsheetId);
        const confirmed = check.values['Produções'].filter(r => r[0] === id);
        if (confirmed.length !== 1 || Object.entries(managed).some(([c, v]) => String(confirmed[0][Number(c)] ?? '') !== v))
            throw new Error('Linha da produção divergiu na leitura de retorno.');
        await record({ phase:'Planilha conferida', id, spreadsheetId:cfg.spreadsheetId });
        cfg.projects[key] = { ...checkpoint, managed, revision: project.revision, allThumbnailVariantsSynced: true, ...(manual ? { manualRevision: project.revision } : {}), syncedAt: new Date().toISOString() };
        return { id, docId, revision: project.revision };
    }
    async archive({query='',type='',status=''}={}) {
        const cfg=await this.config();
        if(!cfg.spreadsheetId||!cfg.prepared)return {connected:false,records:[],next:(await this.app.registry?.productionIds?.read().then(l=>l.last+1).catch(()=>1))||1,channelName:cfg.channelName||''};
        const snapshot=await this.snapshot(cfg.spreadsheetId);
        if(schemaIssues(snapshot.meta,snapshot.values).length)throw new Error('A planilha está fora do padrão. Confira os cabeçalhos.');
        const records=snapshot.values['Produções'].slice(1).filter(row=>/^(VD|SH)_\d+$/.test(row[0]||'')).map(row=>Object.fromEntries(HEADERS['Produções'].map((name,i)=>[name,row[i]??''])));
        // Uma sequência só para longos e Shorts: o próximo número passa do maior da planilha e do contador do app.
        const appLast=await this.app.registry?.productionIds?.read().then(l=>l.last).catch(()=>0)||0;
        const next=Math.max(sheetHighestNumber(snapshot.values),appLast)+1;
        const localProjects=await this.app.registry.list({withSize:false,discover:true});
        const linked=Object.entries(cfg.projects).map(([key,p])=>({...p,key}));
        const enriched=records.map(row=>{const link=linked.find(p=>p.id===row.ID);const local=link&&localProjects.find(p=>hash(p.id)===link.key&&!['missing','invalid'].includes(p.status));return {id:row.ID,type:row.TIPO,title:row['TÍTULO A']||row['TEMA / CONTEXTO']||row.ID,status:row.STATUS,topic:row['TEMA / CONTEXTO'],scriptUrl:safeGoogleLink(row.ROTEIRO),thumbnailA:safeGoogleLink(row['THUMBNAIL A']),thumbnailB:safeGoogleLink(row['THUMBNAIL B']),videoUrl:safeVideoLink(row['LINK YOUTUBE']),kitUrl:safeGoogleLink(row['KIT PUBLICAÇÃO']),notes:row['OBSERVAÇÕES'],localPath:local?.path||null};});
        const search=String(query).toLocaleLowerCase('pt-BR');
        return {connected:true,channelName:cfg.channelName||profileFor(cfg).rootName,next,records:enriched.filter(r=>(!type||r.type===type)&&(!status||r.status===status)&&(!search||[r.id,r.title,r.topic,r.notes].join(' ').toLocaleLowerCase('pt-BR').includes(search)))};
    }
    /** Antes de atribuir o ID de um projeto novo: o contador do app alcança a sequência da planilha (só avança). Sem Drive automático, não faz nada. */
    async reconcileCounter() {
        const cfg=await this.config();
        if(!cfg.prepared||!cfg.automatic||!this.app.registry?.productionIds)return null;
        return this.exclusive(async()=>this.#advanceCounter((await this.snapshot(cfg.spreadsheetId)).values));
    }
    async #advanceCounter(values) {
        const highest=sheetHighestNumber(values), ids=this.app.registry?.productionIds;
        return ids?Math.max(highest,await ids.advanceTo(highest)):highest;
    }
    schedule(){clearTimeout(this.scheduled);this.scheduled=setTimeout(()=>this.tick(),2000);this.scheduled.unref();}
    start() { if (this.timer)
        return; this.timer = setInterval(() => this.tick(), 60000); this.timer.unref(); }
    async tick() { if (this.ticking)
        return; this.ticking = true; try {
        const cfg = await this.config();
        const auth = await this.auth.status();
        if (cfg.automatic && cfg.prepared && auth.connected && !auth.authorizing && !['running','partial'].includes(cfg.attempt?.state))
            await this.sync();
    }
    catch { /* erro visível no status, trabalho local preservado */ }
    finally {
        this.ticking = false;
    } }
    close() { clearTimeout(this.scheduled); clearInterval(this.timer); this.timer = null; this.auth.close(); }
}
