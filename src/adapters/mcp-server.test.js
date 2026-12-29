import { afterEach, expect, test, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from './mcp-server.js';

afterEach(() => vi.restoreAllMocks());

test('MCP expõe o fluxo completo e explica quando o app está fechado', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('App desligado'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(); await server.connect(serverSide);
  const client = new Client({ name: 't', version: '1' }); await client.connect(clientSide);
  const names = (await client.listTools()).tools.map(tool => tool.name);
  for (const name of ['contentlab_start', 'contentlab_open', 'contentlab_stop', 'project_create', 'project_flow_set', 'creative_write', 'script_get', 'script_edit', 'stage_wait_decision', 'stage_approve', 'media_generate_slides', 'narration_generate', 'narration_assemble', 'narration_transcript', 'timeline_auto_assemble', 'thumbnails_generate', 'render_start', 'job_status', 'job_wait', 'deliverable_build', 'project_export']) expect(names).toContain(name);
  expect(client.getInstructions()).toMatch(/stage_wait_decision/);
  expect(client.getInstructions()).toMatch(/narrationBy começa null/);
  const status = await client.callTool({ name: 'contentlab_status', arguments: {} });
  expect(JSON.parse(status.content[0].text)).toMatchObject({ running: false });
  const offline = await client.callTool({ name: 'project_get', arguments: { path: '/x' } });
  expect(offline.isError).toBe(true); expect(JSON.parse(offline.content[0].text).code).toBe('APP_OFFLINE');
  const cloned = await client.callTool({ name: 'narration_generate', arguments: { path: '/x' } });
  expect(cloned.isError).toBe(true); expect(JSON.parse(cloned.content[0].text).code).toBe('APP_OFFLINE');
  const options = (await client.listTools()).tools.find(item => item.name === 'narration_generate');
  expect(Object.keys(options.inputSchema.properties)).toEqual(['path', 'profileId', 'privateTest']);
  await client.close();
});


test('MCP edita só um bloco com revisão otimista e dry-run sem perder fontes ou capítulos', async () => {
  let project = { revision: 7, creative: { brief: {}, packaging: {}, script: { sources: 'Fonte preservada', chapters: [{ id: 'origin', title: 'Origem', blocks: [{ id: 'speech', type: 'narration', title: '', text: 'Antes.' }, { id: 'clip', type: 'scene', title: '', text: 'Som original.' }] }] } } };
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    const input = JSON.parse(options.body);
    if (url.endsWith('/projects/action')) { expect(input.baseRevision).toBe(project.revision); project = { ...project, revision: project.revision + 1, creative: input.action.creative }; }
    return { ok: true, json: async () => ({ project }) };
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(); await server.connect(serverSide);
  const client = new Client({ name: 'edit', version: '1' }); await client.connect(clientSide);
  const call = async (name, args) => { const result = await client.callTool({ name, arguments: args }); return JSON.parse(result.content[0].text); };
  try {
    expect(await call('script_get', { path: '/x' })).toMatchObject({ revision: 7, sources: 'Fonte preservada' });
    const args = { path: '/x', baseRevision: 7, operations: [{ op: 'block.update', blockId: 'speech', changes: { text: 'Depois.' } }] };
    expect(await call('script_edit', { ...args, dryRun: true })).toMatchObject({ revision: 7, dryRun: true });
    expect(project.creative.script.chapters[0].blocks[0].text).toBe('Antes.');
    expect(await call('script_edit', args)).toMatchObject({ revision: 8 });
    expect(project.creative.script.chapters[0].blocks.map(block => block.text)).toEqual(['Depois.', 'Som original.']);
    expect(project.creative.script.sources).toBe('Fonte preservada');
    expect(await call('script_edit', args)).toMatchObject({ code: 'REVISION_CONFLICT' });
  } finally { await client.close(); fetcher.mockRestore(); }
});

test('render confirma a fila sem consultar progresso e permite uma consulta na retomada', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    if (url.endsWith('/render/start')) {
      expect(JSON.parse(options.body)).toEqual({ path: '/x', presetId: 'full-hd' });
      return { ok: true, json: async () => ({ id: 'render_test', state: 'running' }) };
    }
    if (url.endsWith('/render/jobs')) return { ok: true, json: async () => ({ jobs: [{ id: 'render_test', state: 'running', progress: 0.25 }] }) };
    throw new Error(`Consulta inesperada: ${url}`);
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(); await server.connect(serverSide);
  const client = new Client({ name: 'render', version: '1' }); await client.connect(clientSide);
  try {
    const started = await client.callTool({ name: 'render_start', arguments: { path: '/x' } });
    expect(started.isError).not.toBe(true);
    expect(JSON.parse(started.content[0].text)).toMatchObject({ jobId: 'render_test', state: 'running', queued: true, nextAction: 'end_turn' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(client.getInstructions()).toContain('espere a pessoa voltar ao chat');
    const status = await client.callTool({ name: 'job_status', arguments: { path: '/x', jobId: 'render_test' } });
    expect(JSON.parse(status.content[0].text)).toMatchObject({ id: 'render_test', state: 'running', progress: 0.25 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally { await client.close(); fetcher.mockRestore(); }
});

test('render recusado não é anunciado como enviado à fila', async () => {
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false, json: async () => ({ error: 'Projeto incompleto', code: 'RENDER_NOT_READY' }) });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(); await server.connect(serverSide);
  const client = new Client({ name: 'render-error', version: '1' }); await client.connect(clientSide);
  try {
    const result = await client.callTool({ name: 'render_start', arguments: { path: '/x' } });
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toMatchObject({ code: 'RENDER_NOT_READY' });
    expect(JSON.parse(result.content[0].text).queued).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally { await client.close(); fetcher.mockRestore(); }
});

test('motion_kit devolve o índice por padrão e só a cena pedida', async () => {
  const { MOTION_KIT } = await import('../motion/kit-catalog.js');
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => MOTION_KIT });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(); await server.connect(serverSide);
  const client = new Client({ name: 'kit', version: '1' }); await client.connect(clientSide);
  const call = async args => JSON.parse((await client.callTool({ name: 'motion_kit', arguments: args })).content[0].text);
  try {
    const response = await client.callTool({ name: 'motion_components', arguments: { busca: 'card', detalhes: true } });
    const page = JSON.parse(response.content[0].text);
    expect(page.items.map(item => item.tipo)).toEqual(['forma']);
    expect(page.items[0].schema.additionalProperties).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    const indice = await call({});
    expect(indice.grupos.evidencia.evidencia).toMatch(/Cena da obra/);
    expect(indice.cenas).toBeUndefined();
    expect(Object.keys((await call({ cenas: ['titulo'] })).cenas)).toEqual(['titulo']);
    expect(await call({ cenas: ['naoExiste'] })).toMatchObject({ code: 'UNKNOWN_SCENE' });
    expect(client.getInstructions().length).toBeLessThan(2800);
  } finally { await client.close(); fetcher.mockRestore(); }
});

test('MCP compacto oferece autoria, render e resultado de mídia', async () => {
  const calls = [];
  const fetcher = vi.spyOn(globalThis,'fetch').mockImplementation(async (url,options) => {
    const body = JSON.parse(options.body);
    calls.push({url,body});
    if (url.endsWith('/edit/register-scene')) return {ok:true,json:async()=>({id:'custom_'+'a'.repeat(48)})};
    if (url.endsWith('/edit/render-scene')) return {ok:true,json:async()=>({id:'job_scene'})};
    throw new Error('Rota inesperada');
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer({compact:true}); await server.connect(serverSide);
  const client = new Client({name:'authored',version:'1'}); await client.connect(clientSide);
  try {
    expect((await client.listTools()).tools.map(item=>item.name)).toEqual(expect.arrayContaining(['scene_register','scene_render']));
    const register = await client.callTool({name:'scene_register',arguments:{label:'Original',source:'export default function Scene(){return <svg/>}'}});
    expect(register.isError).not.toBe(true);
    const {id} = JSON.parse(register.content[0].text);
    const result = await client.callTool({name:'scene_render',arguments:{path:'/project',componentId:id,durationSeconds:1.5}});
    expect(result.isError).not.toBe(true);
    expect(JSON.parse(result.content[0].text)).toMatchObject({jobId:'job_scene'});
    expect(calls[1].body).toMatchObject({path:'/project',componentId:id,durationSeconds:1.5,scale:1});
  } finally { await client.close(); fetcher.mockRestore(); }
});

test('voice_options apresenta preset e modo privado; MCP não inicia síntese experimental sem finalidade explícita', async () => {
  const profiles=[{id:'voice_omnivoicepreset',name:'Portuguese Explainer',kind:'design',available:true},{id:'voice_badlong',name:'Referência longa',available:false}];
  let generated=0,precision='BF16';
  vi.spyOn(globalThis,'fetch').mockImplementation(async (url,options)=>{
    let data;
    if(url.endsWith('/setup/status'))data={items:[{id:'voxcpm2',ready:true},{id:'omnivoice-gguf',selected:true,ready:true}]};
    else if(url.endsWith('/narration/profiles-list'))data={profiles,voice:{mode:'omnivoice',language:'Portuguese',privateTest:true,precision}};
      else if(url.endsWith('/settings'))data={revision:1,voice:{mode:'omnivoice',language:'Portuguese',privateTest:true,precision}};
      else if(url.endsWith('/settings/update')){precision=JSON.parse(options.body).voice.precision;data={voice:{mode:'omnivoice',privateTest:true,precision}};}
    else if(url.endsWith('/projects/open'))data={project:{narrationBy:'ai'}};
    else if(url.endsWith('/narration/generate')){expect(JSON.parse(options.body)).toMatchObject({profileId:profiles[0].id,privateTest:true});generated++;data={id:'voice_job',label:'teste'};}
    else throw new Error('Rota não prevista: '+url);
    return {ok:true,json:async()=>data};
  });
  const [clientTransport,serverTransport]=InMemoryTransport.createLinkedPair();
  const server=createMcpServer();await server.connect(serverTransport);
  const client=new Client({name:'voice-test',version:'1'});await client.connect(clientTransport);
  try{
    const result=await client.callTool({name:'voice_options',arguments:{}});
    expect(JSON.parse(result.content[0].text)).toMatchObject({ready:true,noncommercialTestOnly:true,profiles:[profiles[0]],language:'Portuguese',quant:'BF16',steps:48,precisionOptions:['BF16','F32']});
      const chosen=await client.callTool({name:'voice_precision_set',arguments:{precision:'F32',userApproved:true}});
      expect(JSON.parse(chosen.content[0].text)).toMatchObject({precision:'F32',steps:48});
    const rejected=await client.callTool({name:'narration_generate',arguments:{path:'/test'}});
    expect(rejected.isError).toBe(true);expect(JSON.parse(rejected.content[0].text).code).toBe('OMNIVOICE_TEST_ONLY');expect(generated).toBe(0);
    const accepted=await client.callTool({name:'narration_generate',arguments:{path:'/test',privateTest:true}});
    expect(JSON.parse(accepted.content[0].text)).toMatchObject({jobId:'voice_job',profileId:profiles[0].id});expect(generated).toBe(1);
  }finally{await client.close();}
});
