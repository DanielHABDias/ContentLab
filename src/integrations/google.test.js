// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GoogleAuth, readPrivate, writePrivate } from './google-auth.js';
import { GoogleApi, MIME } from './google-api.js';
import { GoogleSync, documentContent, googleId, schemaIssues } from './google-sync.js';
import { HEADERS } from './google-schema.js';
import { ProductionIds } from '../core/production-ids.js';
const dirs = [];
const services = [];
async function temp() { const d = await mkdtemp(path.join(os.tmpdir(), 'contentlab-google-')); dirs.push(d); return d; }
afterEach(async () => { services.splice(0).forEach(s => s.close()); for (const d of dirs.splice(0))
    await rm(d, { recursive: true, force: true }); });
const credentials = { installed: { client_id: 'test.apps.googleusercontent.com', client_secret: 'private-test' } };
test('credencial desktop privada, sem segredo no status; rejeita conta de serviço', async () => { const auth = new GoogleAuth(await temp()); services.push(auth); await expect(auth.configure({ type: 'service_account' })).rejects.toThrow('conta de serviço'); await auth.configure(credentials); expect(JSON.stringify(await auth.status())).not.toContain('private-test'); expect((await stat(auth.file)).mode & 0o777).toBe(0o600); });
test('OAuth usa navegador, PKCE e state; retorno falso não troca tokens', async () => { const fetcher = vi.fn(); const auth = new GoogleAuth(await temp(), { fetcher }); services.push(auth); await auth.configure(credentials); const { url } = await auth.authorize({ picker: true }); const u = new URL(url); expect(u.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/drive.file'); expect(u.searchParams.get('trigger_onepick')).toBe('true'); expect(u.searchParams.has('client_secret')).toBe(false); expect(u.searchParams.get('code_challenge_method')).toBe('S256'); const r = await fetch(u.searchParams.get('redirect_uri') + '?state=wrong&code=bad'); expect(r.status).toBe(400); expect(fetcher).not.toHaveBeenCalled(); });
test('OAuth troca código e renova acesso sem retornar token à interface', async () => { const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ access_token: 'access', refresh_token: 'refresh', expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive.file' }) }); const auth = new GoogleAuth(await temp(), { fetcher }); services.push(auth); await auth.configure(credentials); const u = new URL((await auth.authorize()).url); await fetch(u.searchParams.get('redirect_uri') + '?state=' + u.searchParams.get('state') + '&code=good'); expect(await auth.accessToken()).toBe('access'); expect(await auth.status()).toMatchObject({ connected: true, authorizing: false }); expect(JSON.stringify(await auth.status())).not.toContain('refresh'); });
test('paginação completa e ambiguidade bloqueiam descoberta', async () => { const responses = [{ files: [{ id: '1' }], nextPageToken: 'two' }, { files: [{ id: '2' }] }]; const fetcher = vi.fn().mockImplementation(async () => ({ ok: true, json: async () => responses.shift() })); const api = new GoogleApi({ accessToken: async () => 'secret' }, { fetcher }); await expect(api.find('Root', MIME.folder)).rejects.toThrow('duplicados'); expect(fetcher).toHaveBeenCalledTimes(2); expect(fetcher.mock.calls[1][0]).toContain('pageToken=two'); });
test('schema preserva abas extras e detecta cabeçalho com dados incompatíveis', () => { const meta = { sheets: Object.keys(HEADERS).concat('Minha aba').map((title, sheetId) => ({ properties: { title, sheetId } })) }; const values = Object.fromEntries(Object.entries(HEADERS).map(([k, v]) => [k, [v]])); expect(schemaIssues(meta, values)).toEqual([]); values['Produções'][0] = ['ID', 'MINHAS COLUNAS']; expect(schemaIssues(meta, values)).toEqual([{ name: 'Produções', kind: 'mismatch' }]); });
test('documento distingue cena/direção da fala e Shorts não ganham título B', () => { const text = documentContent({ title: 'Short', type: 'short', creative: { packaging: { titleA: 'A', titleB: 'B-PROIBIDO' }, script: { chapters: [{ title: 'Capítulo', blocks: [{ type: 'narration', text: 'fala' }, { type: 'scene', text: 'cena' }, { type: 'direction', text: 'direção' }] }] } } }).map(p => p.text).join(''); expect(text).toContain('Cena / som original — NÃO NARRAR'); expect(text).toContain('Direção visual — NÃO NARRAR'); expect(text).not.toContain('B-PROIBIDO'); });
test('links validam host e identificam pasta/planilha', () => { expect(googleId('https://docs.google.com/spreadsheets/d/abc-123/edit')).toBe('abc-123'); expect(() => googleId('https://example.com/d/abc')).toThrow('Google'); });
function fakeApi() { let next = 1; const files = []; let meta = { sheets: [] }; let values = {}; const docs = new Map(); const calls = []; return { files, docStore: docs, calls, get values() { return values; }, file: async (id) => { const f = files.find(f => f.id === id); if (!f)
        throw Error('not found'); return structuredClone(f); }, find: async (name, mime, parent) => { const fs = files.filter(f => f.name === name && f.mimeType === mime && (!parent || f.parents.includes(parent))); if (fs.length > 1)
        throw Error('duplicados'); return fs[0] || null; }, list: async (q) => files.filter(f => q.includes(f.appProperties?.contentlabKey)), create: async (name, mime, parent, key) => { const f = { id: 'file' + next++, name, mimeType: mime, parents: parent ? [parent] : [], appProperties: { contentlabKey: key } }; files.push(f); if (mime === MIME.doc)
        docs.set(f.id, { revisionId: 'r0', body: { content: [{ endIndex: 2, paragraph: { elements: [{ textRun: { content: '\n' } }] } }] } }); return structuredClone(f); }, sheets: async (id, route = '', o) => { calls.push({ id, route, o }); if (!o) {
        if (route.startsWith('/values')) {
            const names = new URLSearchParams(route.split('?')[1]).getAll('ranges').map(s => s.split("'")[1]);
            return { valueRanges: names.map(n => ({ values: structuredClone(values[n] || []) })) };
        }
        return structuredClone(meta);
    } for (const r of o.body.requests) {
        if (r.addSheet) {
            meta.sheets.push({ properties: structuredClone(r.addSheet.properties) });
            values[r.addSheet.properties.title] = [];
        }
        if (r.updateSheetProperties) {
            const p = meta.sheets.find(s => s.properties.sheetId === r.updateSheetProperties.properties.sheetId).properties;
            Object.assign(p, r.updateSheetProperties.properties);
        }
        if (r.appendDimension)
            meta.sheets.find(s => s.properties.sheetId === r.appendDimension.sheetId).properties.gridProperties.rowCount += r.appendDimension.length;
        if (r.updateCells) {
            const u = r.updateCells;
            const p = meta.sheets.find(s => s.properties.sheetId === u.range.sheetId).properties;
            const rows = values[p.title];
            const i = u.range.startRowIndex;
            rows[i] ||= [];
            u.rows[0].values.forEach((v, j) => rows[i][(u.range.startColumnIndex || 0) + j] = v.userEnteredValue.stringValue);
        }
    } return {}; }, docs: async (id, route = '', o) => { if (!o)
        return structuredClone(docs.get(id)); const old = docs.get(id); if (o.body.writeControl.requiredRevisionId !== old.revisionId)
        throw Error('revision conflict'); const text = o.body.requests.find(r => r.insertText).insertText.text; docs.set(id, { revisionId: 'r' + next++, body: { content: [{ endIndex: text.length + 2, paragraph: { elements: [{ textRun: { content: text + '\n' } }] } }] } }); return {}; } }; }
async function service() { const api = fakeApi(), auth = { file: path.join(await temp(), 'unused.json'), status: async () => ({ connected: true, configured: true }), close() { } }; const sync = new GoogleSync({ dataDirectory: await temp() }, { api, auth }); services.push(sync); await sync.configure({ profile: 'diazverso' }); return { sync, api }; }
const project = { id: 'project_test', productionId: 'VD_0013', revision: 1, title: 'Teste', type: 'long', creative: { brief: { thesis: 'Tese' }, packaging: { titleA: 'A', titleB: 'B' }, script: { chapters: [{ title: 'Um', blocks: [{ type: 'narration', text: 'Fala 😀' }] }] } } };
test('prepare repetido reutiliza pastas e abas; sincronização é idempotente e protege edição manual', async () => { const { sync, api } = await service(); await sync.prepare(); const count = api.files.length; await sync.prepare(); expect(api.files.length).toBe(count); let cfg = await sync.config(); await sync.syncProject(cfg, project); await writePrivate(sync.file, cfg); expect(api.values['Produções'][1].slice(0, 7)).toEqual(['VD_0013', 'LONGO', 'Tese', 'PLANEJADO', undefined, 'A', 'B']); expect(api.values.Config.find(r => r[0] === 'LAST_ID_VD')[1]).toBe('13'); expect(await sync.syncProject(cfg, project)).toMatchObject({ unchanged: true }); api.values['Produções'][1][11] = 'data manual'; await sync.syncProject(cfg, { ...project, revision: 2 }); expect(api.values['Produções'][1][11]).toBe('data manual'); api.values['Produções'][1][5] = 'editado no Google'; await expect(sync.syncProject(cfg, { ...project, revision: 3 })).rejects.toThrow('célula editada'); });
test('Doc editado externamente bloqueia sobrescrita; UTF16 preserva emoji', async () => { const { sync, api } = await service(); await sync.prepare(); const cfg = await sync.config(); const r = await sync.syncProject(cfg, project); const doc = api.docStore.get(r.docId); expect(JSON.stringify(doc)).toContain('😀'); doc.revisionId = 'remote-change'; await expect(sync.syncProject(cfg, { ...project, revision: 2 })).rejects.toThrow('roteiro editado'); });
test('row preexistente sem vínculo é conflito e não vira segunda produção', async () => { const { sync, api } = await service(); await sync.prepare(); api.values['Produções'].push(['VD_0013', 'LONGO', 'Outra produção']); const cfg = await sync.config(); await expect(sync.syncProject(cfg, project)).rejects.toThrow('não foi sobrescrito'); expect(api.values['Produções']).toHaveLength(2); });
test('cabeçalhos incompatíveis não são reparados por sobrescrita', async () => { const { sync, api } = await service(); await sync.prepare(); api.values['Produções'][0][1] = 'DADO IMPORTANTE'; const before = JSON.stringify(api.values); await expect(sync.prepare()).rejects.toThrow('incompatíveis'); expect(JSON.stringify(api.values)).toBe(before); });
test('status acompanha etapas mas alteração manual de status é preservada', async () => { const { sync, api } = await service(); await sync.prepare(); const cfg = await sync.config(); await sync.syncProject(cfg, { ...project, stages: [{ id: 'script', state: 'active' }] }); expect(api.values['Produções'][1][3]).toBe('ROTEIRO'); await sync.syncProject(cfg, { ...project, revision: 2, stages: [{ id: 'edit', state: 'active' }] }); expect(api.values['Produções'][1][3]).toBe('EDIÇÃO'); api.values['Produções'][1][3] = 'PAUSADO'; await sync.syncProject(cfg, { ...project, revision: 3, stages: [{ id: 'review', state: 'active' }] }); expect(api.values['Produções'][1][3]).toBe('PAUSADO'); });
test('planilha alterada entre leitura e envio não recebe batch calculado sobre valores antigos', async () => { const { sync, api } = await service(); await sync.prepare(); const cfg = await sync.config(); const original = api.docs; api.docs = async (...args) => { const v = await original(...args); if (args[2])
    api.values['Produções'].push(['VD_0099', 'LONGO', 'Outro escritor']); return v; }; await expect(sync.syncProject(cfg, project)).rejects.toThrow('mudou durante'); expect(api.values['Produções'].some(r => r[0] === 'VD_0013')).toBe(false); });
test('resposta perdida da escrita Doc é reconciliada sem duplicar arquivo', async () => { const { sync, api } = await service(); await sync.prepare(); const cfg = await sync.config(); const original = api.docs; let once = true; api.docs = async (...args) => { const v = await original(...args); if (args[2] && once) {
    once = false;
    throw Error('timeout');
} return v; }; await expect(sync.syncProject(cfg, project)).rejects.toThrow('timeout'); const count = api.files.filter(f => f.mimeType === MIME.doc).length; await sync.syncProject(cfg, project); expect(api.files.filter(f => f.mimeType === MIME.doc)).toHaveLength(count); expect(api.values['Produções'].filter(r => r[0] === 'VD_0013')).toHaveLength(1); });
test('retomada após criar Doc não assume propriedade de uma linha criada por outro escritor',async()=>{const {sync,api}=await service();await sync.prepare();const cfg=await sync.config();const original=api.docs;let fail=true;api.docs=async(...args)=>{if(fail){fail=false;throw Error('offline');}return original(...args);};await expect(sync.syncProject(cfg,project)).rejects.toThrow('offline');api.values['Produções'].push(['VD_0013','LONGO','Projeto alheio']);await expect(sync.syncProject(cfg,project)).rejects.toThrow('não foi sobrescrito');expect(api.values['Produções'][1][2]).toBe('Projeto alheio');});
const connection={schema:'contentlab-google-connection-v1',channel:{name:'Diazverso'},installation:'install-test',rootId:'root-test',bridge:{url:'https://script.google.com/macros/s/deployment-test/exec',secret:'a'.repeat(64)}};
test('JSON pessoal valida assinatura da conexão e nunca expõe segredo no status',async()=>{const fetcher=vi.fn(async()=>({ok:true,status:200,json:async()=>({ok:true,value:{rootId:'root-test',installation:'install-test'}})}));const auth=new GoogleAuth(await temp(),{fetcher});services.push(auth);await auth.configure(connection);expect(await auth.status()).toMatchObject({connected:true,mode:'personal',channelName:'Diazverso'});expect(JSON.stringify(await auth.status())).not.toContain(connection.bridge.secret);const envelope=JSON.parse(fetcher.mock.calls[0][1].body);expect(envelope.payload).not.toContain(connection.bridge.secret);expect(envelope.signature).toHaveLength(43);});
test('JSON não pode apontar para servidor externo; redirecionamento inesperado é recusado',async()=>{const auth=new GoogleAuth(await temp(),{fetcher:vi.fn(async()=>({status:302,headers:new Map([['location','https://attacker.example/steal']])}))});services.push(auth);await expect(auth.configure({...connection,bridge:{...connection.bridge,url:'https://attacker.example/exec'}})).rejects.toThrow('inválida');await expect(auth.configure(connection)).rejects.toThrow('destino inesperado');expect((await auth.status()).connected).toBe(false);});
test('acervo inclui produções ausentes e calcula sequências separadas a partir de registros e ledger',async()=>{const {sync,api}=await service();sync.app.registry={list:async()=>[]};await sync.prepare();api.values['Produções'].push(['VD_0015','LONGO','Tema','PUBLICADO','','Título antigo','','','','https://docs.google.com/document/d/old/edit']);api.values['Produções'].push(['SH_0004','SHORT','Tema curto','PRONTO']);api.values.Config.push(['LAST_ID_SH','7','Histórico']);api.values.Config.push(['OP_OLD','VD_0019','ID de produção removida']);const result=await sync.archive({query:'antigo'});expect(result.records).toHaveLength(1);expect(result.records[0]).toMatchObject({id:'VD_0015',localPath:null,scriptUrl:'https://docs.google.com/document/d/old/edit'});expect(result.next).toBe(20);});
test('pastas obrigatórias são do canal informado, sem criar raiz Content Lab ou Diazverso fixa',async()=>{const {sync,api}=await service();const cfg=await sync.config();cfg.channelName='Canal Pixel';await writePrivate(sync.file,cfg);await sync.prepare();expect(api.files.some(f=>f.name==='Canal Pixel')).toBe(true);expect(api.files.some(f=>f.name==='Backgrounds')).toBe(true);expect(api.files.some(f=>f.name==='Diazverso')).toBe(false);expect(api.files.some(f=>f.name==='Canal do YT — V1.0 (Canal Pixel)')).toBe(true);});
test('produção existente com identidade compatível reutiliza Doc e preserva campos manuais',async()=>{const {sync,api}=await service();await sync.prepare();const cfg=await sync.config(),folder=cfg.folders.Roteiros;const old=await api.create('VD_0013 — Teste',MIME.doc,folder,'legacy');api.values['Produções'].push(['VD_0013','LONGO','Tese','PAUSADO','ALTA','A','B','','',`https://docs.google.com/document/d/${old.id}/edit`,'','2026-12-01','','','PENDENTE','Minha observação']);await sync.syncProject(cfg,project);expect(api.files.filter(f=>f.mimeType===MIME.doc)).toHaveLength(1);expect(api.values['Produções'][1][3]).toBe('PAUSADO');expect(api.values['Produções'][1][11]).toBe('2026-12-01');expect(api.values['Produções'][1][15]).toBe('Minha observação');});
test('acervo recupera hyperlinks de roteiro sem executar fórmulas ou aceitar javascript',async()=>{const {sync,api}=await service();sync.app.registry={list:async()=>[]};await sync.prepare();api.values['Produções'].push(['VD_0001','LONGO','Antigo','','','Vídeo','','','','=HYPERLINK("https://docs.google.com/document/d/real/edit";"Roteiro")']);const result=await sync.archive();expect(result.records[0].scriptUrl).toBe('https://docs.google.com/document/d/real/edit');api.values['Produções'][1][9]='=HYPERLINK("javascript:alert(1)";"Roteiro")';expect((await sync.archive()).records[0].scriptUrl).toBe('');});


test('estrutura plana: Roteiros e Thumbnails sem subpastas Longos/Shorts, e destino legado continua valendo', async () => {
  const { sync, api } = await service(); await sync.prepare(); const cfg = await sync.config();
  expect(cfg.folders.Thumbnails).toBeTruthy(); expect(cfg.folders.Roteiros).toBeTruthy();
  expect(cfg.folders['Thumbnails/Longos']).toBeUndefined();
  expect(JSON.stringify(api.files)).not.toContain('Longos');
  expect(sync.groupFolder(cfg, 'Thumbnails', 'short')).toBe(cfg.folders.Thumbnails);
  expect(sync.groupFolder({ folders: { Thumbnails: 'flat', 'Thumbnails/Shorts': 'legacy' } }, 'Thumbnails', 'short')).toBe('legacy');
});

test('reenvio de um longo sincroniza as duas variantes mesmo após uma sincronização antiga de uma só', async () => {
  const { sync, api } = await service();
  await sync.prepare();
  const cfg = await sync.config();
  const image = path.join(await temp(), 'thumbnail.png');
  await writeFile(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+A7ioAAAAASUVORK5CYII=', 'base64'));
  sync.app.resolveMediaPath = async () => image;
  api.uploadImage = vi.fn((name, file, mime, parent, key) => api.create(name, mime, parent, key));
  const media = ['a', 'b'].map(id => ({ id, kind: 'image', rights: 'owned' }));
  const withThumbnails = { ...project, media, creative: { ...project.creative, packaging: {
    ...project.creative.packaging, thumbnailA: 'a', thumbnailB: 'b', selectedThumbnail: 'A',
  } } };

  await sync.syncProject(cfg, { ...withThumbnails, creative: { ...project.creative,
    packaging: { ...withThumbnails.creative.packaging, thumbnailB: null },
  } });
  const checkpoint = Object.values(cfg.projects)[0];
  delete checkpoint.allThumbnailVariantsSynced;
  checkpoint.manualRevision = project.revision;
  await sync.syncProject(cfg, withThumbnails, { manual: true });

  const row = api.values['Produções'][1];
  expect(api.uploadImage.mock.calls.map(([name]) => name)).toEqual(['TH_0013_A', 'TH_0013_B']);
  expect(row.slice(7, 9)).toEqual(api.files.filter(f => f.mimeType === 'image/png')
    .map(f => `https://drive.google.com/file/d/${f.id}/view`));
  expect(await sync.syncProject(cfg, withThumbnails, { manual: true })).toMatchObject({ unchanged: true });

  await sync.syncProject(cfg, { ...withThumbnails, id: 'project_short', productionId: 'SH_0001', type: 'short', title: 'Short' });
  expect(api.uploadImage.mock.calls.map(([name]) => name)).toEqual(['TH_0013_A', 'TH_0013_B', 'TH_0001']);
  expect(api.values['Produções'][2][8]).toBe('');
});


// --- ID de produção do app como ID da planilha, do Doc e das thumbnails ---
const withIds = async () => { const ctx = await service(); const ids = new ProductionIds(await temp()); ctx.sync.app.registry = { productionIds: ids }; await ctx.sync.prepare(); return { ...ctx, ids }; };

test('o productionId do app vira o ID da linha, do Doc e das thumbnails; sem reservar outro e sem prefixo no título', async () => {
  const { sync, api, ids } = await withIds(); const cfg = await sync.config();
  const image = path.join(await temp(), 'thumbnail.png');
  await writeFile(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+A7ioAAAAASUVORK5CYII=', 'base64'));
  sync.app.resolveMediaPath = async () => image; api.uploadImage = vi.fn((name, file, mime, parent, key) => api.create(name, mime, parent, key)); api.reserveId = vi.fn();
  const media = ['a', 'b'].map(id => ({ id, kind: 'image', rights: 'owned' }));
  const longo = { ...project, productionId: 'VD_0007', media, creative: { ...project.creative, packaging: { ...project.creative.packaging, thumbnailA: 'a', thumbnailB: 'b' } } };
  const first = await sync.syncProject(cfg, longo);
  expect(api.values['Produções'][1][0]).toBe('VD_0007');
  expect(api.files.find(f => f.id === first.docId).name).toBe('VD_0007 — Teste');
  expect(api.uploadImage.mock.calls.map(([name]) => name)).toEqual(['TH_0007_A', 'TH_0007_B']);
  expect(api.values.Config.find(r => r[0] === 'LAST_ID_VD')[1]).toBe('7');
  const docs = api.files.length;
  expect(await sync.syncProject(cfg, longo)).toMatchObject({ unchanged: true });
  await sync.syncProject(cfg, { ...longo, revision: 2 }); // reenvio da mesma produção não duplica linha nem arquivo
  expect(api.values['Produções'].filter(r => r[0] === 'VD_0007')).toHaveLength(1); expect(api.files.length).toBe(docs);
  // Short compartilha a mesma sequência: SH_0008 depois de VD_0007
  await sync.syncProject(cfg, { id: 'short_1', productionId: 'SH_0008', revision: 1, title: 'Curto', type: 'short', creative: {} });
  expect(api.values['Produções'].map(r => r[0]).slice(1)).toEqual(['VD_0007', 'SH_0008']);
  expect(api.reserveId).not.toHaveBeenCalled();
  expect((await ids.read()).last).toBe(7); // o contador do app alcançou a planilha (VD_0007) lida antes de gravar o Short
});

test('conflito: o app diz VD_0007 mas a planilha já tem outra produção VD_0007 — erro claro, nada gravado', async () => {
  const { sync, api } = await withIds(); const cfg = await sync.config();
  api.values['Produções'].push(['VD_0007', 'LONGO', 'Outra produção', 'PUBLICADO', '', 'Título alheio']);
  const before = JSON.stringify(api.values), files = api.files.length;
  await expect(sync.syncProject(cfg, { ...project, productionId: 'VD_0007' })).rejects.toThrow('ID já usado na planilha');
  expect(JSON.stringify(api.values)).toBe(before); expect(api.files.length).toBe(files);
});

test('conflito entre prefixos: SH_0007 não entra se a planilha já tem VD_0007 (mesmo número)', async () => {
  const { sync, api } = await withIds(); const cfg = await sync.config();
  api.values['Produções'].push(['VD_0007', 'LONGO', 'Alheia']);
  const before = JSON.stringify(api.values);
  await expect(sync.syncProject(cfg, { id: 'short_1', productionId: 'SH_0007', revision: 1, title: 'Curto', type: 'short', creative: {} })).rejects.toThrow('ID já usado na planilha');
  expect(JSON.stringify(api.values)).toBe(before);
});

test('ID reservado antes para outro projeto (ledger ou operação) também conta como usado', async () => {
  const { sync, api } = await withIds(); const cfg = await sync.config();
  api.values.Config.push(['CONTENTLAB_PROJECT_outro', 'VD_0009', 'Content Lab'], ['OP_x', 'VD_0010', 'Reserva antiga']);
  await expect(sync.syncProject(cfg, { ...project, productionId: 'VD_0009' })).rejects.toThrow('ID já usado na planilha');
  await expect(sync.syncProject(cfg, { ...project, productionId: 'VD_0010' })).rejects.toThrow('ID já usado na planilha');
  expect(api.values['Produções']).toHaveLength(1);
});

test('planilha à frente do contador: o contador do app avança até o maior número, sem baixar nem reaproveitar', async () => {
  const { sync, api, ids } = await withIds(); const cfg = await sync.config();
  api.values['Produções'].push(['VD_0015', 'LONGO', 'Antiga'], ['SH_0004', 'SHORT', 'Curto antigo']);
  api.values.Config.push(['LAST_ID_VD', '20', 'Histórico']);
  await sync.syncProject(cfg, { ...project, productionId: 'VD_0003' }); // não colide: grava a linha VD_0003
  expect(api.values['Produções'].map(r => r[0]).slice(1)).toEqual(['VD_0015', 'SH_0004', 'VD_0003']);
  expect((await ids.read()).last).toBe(20);
  expect(api.values.Config.find(r => r[0] === 'LAST_ID_VD')[1]).toBe('20'); // a marca-d'água não diminui
  expect(await ids.assign({ projectId: 'proximo', type: 'short' })).toBe('SH_0021');
  expect(await ids.advanceTo(5)).toBe(21); // nunca volta
});

test('reconcileCounter alcança a planilha antes de um projeto novo, só com Drive automático', async () => {
  const { sync, api, ids } = await withIds();
  api.values['Produções'].push(['VD_0015', 'LONGO', 'Antiga']);
  expect(await sync.reconcileCounter()).toBeNull(); expect((await ids.read()).last).toBe(0); // modo manual: nada remoto
  const cfg = await sync.config(); cfg.automatic = true; await writePrivate(sync.file, cfg);
  expect(await sync.reconcileCounter()).toBe(15);
  expect(await ids.assign({ projectId: 'novo', type: 'long' })).toBe('VD_0016');
});

test('projeto já vinculado a outro ID na planilha não é remapeado; sem productionId não sincroniza', async () => {
  const { sync, api } = await withIds(); const cfg = await sync.config();
  await sync.syncProject(cfg, project);
  await expect(sync.syncProject(cfg, { ...project, productionId: 'VD_0002', revision: 2 })).rejects.toThrow('já está vinculado a VD_0013');
  expect(api.values['Produções'].map(r => r[0]).slice(1)).toEqual(['VD_0013']);
  const { productionId: _gone, ...semId } = project;
  await expect(sync.syncProject(cfg, { ...semId, id: 'outro', revision: 1 })).rejects.toThrow('sem ID de produção');
});
