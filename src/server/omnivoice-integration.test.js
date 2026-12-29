// @vitest-environment node
import { test, expect } from 'vitest';
import { mkdtemp, readFile, rm, copyFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { LocalApplicationService } from './local-application-service.js';
import { createContentLabServer } from './http-server.js';
import { OmniVoiceVoice } from '../audio/omnivoice-voice.js';
import { OMNIVOICE_PRESET } from '../core/voice-modes.js';
import { measureAudio } from '../audio/narration-service.js';

const listen = server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const close = server=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
const wav=(file,seconds,sampleRate=24000)=>execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',`sine=frequency=390:duration=${seconds}`,'-ar',String(sampleRate),'-ac','1','-y',file]);
const quant = 'omnivoice-base-Q8_0.gguf';

test('OmniVoice native subprocess: fila, perfil padrão, referência curta selecionada, cache por idioma, direitos pendentes e recusa de quant incorreto', async () => {
  const root=await mkdtemp(path.join(os.tmpdir(),'contentlab-omni-test-'));
  const responseWav=path.join(root,'synthetic.wav');wav(responseWav,1.2);
  const source=path.join(root,'long.wav');wav(source,35,48000);
  const calls=[]; let quantReady=true, dropped=false;
  const runtime={binary:'native-runtime-stub',models:['base','codec'],inspect:async()=>({ready:quantReady,issues:quantReady?[]:['Checksum inválido']})};
  const run=async(binary,args,{text,device})=>{
    const value=flag=>args[args.indexOf(flag)+1];
    const item={text,device,language:value('--lang'),seed:value('--seed'),num_step:value('--steps')};
    if(args.includes('--instruct'))item.instruct=value('--instruct');
    if(args.includes('--ref-wav')){item.ref_text=await readFile(value('--ref-text'),'utf8');item.referenceSeconds=(await measureAudio({},value('--ref-wav'))).durationSeconds;}
    calls.push(item);
    if(dropped)throw Error('partial');
    await copyFile(responseWav,value('-o'));
  };
  const setup = {
    toolsDirectory:root, jobs:()=>[],
    toolPath:async name=>name,
    async status() { const items=['ffmpeg','ffprobe'].map(id=>({id,label:id,ready:true})); if(this.voiceMode==='omnivoice'){const check=await runtime.inspect();items.push({id:'omnivoice-gguf',label:'OmniVoice',ready:check.ready,selected:true});}return {items}; },
    voicePlan:async()=>({status:'ready',device:'cpu',reasons:[],estimate:{}}),
    recordCalibration:async()=>{},
  };
  const app=new LocalApplicationService({ dataDirectory:path.join(root,'data'),setup,voice:async()=>new OmniVoiceVoice({settings:app.settings.voice,runtime,run,planner:setup.voicePlan}) });
  const server=createContentLabServer({application:app});
  const port=await listen(server), base=`http://127.0.0.1:${port}/api/v1`;
  async function post(route,body,status=200){const res=await fetch(base+route,{method:'POST',headers:{'x-contentlab-client':'1','content-type':'application/json'},body:JSON.stringify(body)});expect(res.status).toBe(status);return res.json();}
  try {
    const settings=await app.getSettings();
    await expect(app.updateSettings({baseRevision:settings.revision,voice:{mode:'omnivoice'}})).rejects.toMatchObject({code:'OMNIVOICE_TEST_ONLY'});
    await app.updateSettings({baseRevision:settings.revision,voice:{mode:'omnivoice',privateTest:true,language:'Portuguese',compute:'cpu'}});
    const options=await post('/narration/profiles-list',{});
    expect(options.profiles).toContainEqual(expect.objectContaining({id:OMNIVOICE_PRESET.id,kind:'design',available:true}));
    // Use actual profile upload HTTP entrypoint (no private voice or real weights in CI).
    const sampleId='125f71a0-04ab-4625-b74b-9313edb93022';
    const upload=await fetch(base+`/voice/sample?name=long.wav&sampleId=${sampleId}`,{method:'POST',headers:{'x-contentlab-client':'1','content-type':'application/octet-stream'},body:await readFile(source)});
    expect(upload.status).toBe(201);
    const uploaded=await upload.json();
    const profileFields={sampleId:uploaded.sampleId,name:'Ref test',holder:'Synthetic',consent:true,referenceText:'Texto correspondente ao intervalo de teste.'};
    expect(await post('/narration/profile-create',profileFields,400)).toMatchObject({code:'OMNIVOICE_REFERENCE_LENGTH'});
    const created=await post('/narration/profile-create',{...profileFields,referenceSelection:{start:12,end:19}});
    expect(created.profile).toMatchObject({durationSeconds:expect.closeTo(7,1),hasOriginal:true,referenceSelection:{start:12,end:19,durationSeconds:expect.closeTo(35,1)}});
    const project=await app.createProject({title:'Teste privado',type:'long',aspectRatio:'16:9'});
    const state=await app.inspectProject(project.path);
    await app.runProjectAction({path:project.path,baseRevision:state.project.revision,action:{type:'creative.update',creative:{...state.project.creative,script:{...state.project.creative.script,hook:'Uma frase de teste.'}}}});
    // Must opt into experimental purpose for every project generation.
    expect(await post('/narration/generate',{path:project.path,profileId:OMNIVOICE_PRESET.id},400)).toMatchObject({code:'OMNIVOICE_TEST_ONLY'});
    const generate=async profileId=>{const job=await post('/narration/generate',{path:project.path,profileId,privateTest:true});return app.mediaOps.jobs.waitFor(job.id);};
    const first=await generate(OMNIVOICE_PRESET.id);
    expect(first.state).toBe('completed');
    expect(calls[0]).toMatchObject({text:'Uma frase de teste.',language:'Portuguese',seed:'42',num_step:'48',instruct:'male, young adult, moderate pitch'});
    expect(calls[0]).not.toHaveProperty('ref_audio');
    const cached=await generate(OMNIVOICE_PRESET.id);expect(cached.result.cached).toBe(1);expect(calls.length).toBe(1);
    const clone=await generate(created.profile.id);expect(clone.state).toBe('completed');
    expect(calls[1]).toMatchObject({ref_text:profileFields.referenceText,referenceSeconds:expect.closeTo(7,1)});
    expect(calls[1]).not.toHaveProperty('instruct');
    const narration=(await post('/narration/state',{path:project.path})).narration;
    const take=narration.takes.find(take=>take.profileId===created.profile.id);
    expect(take).toMatchObject({usage:'private-noncommercial-test'});
    const assembly=await post('/narration/assemble',{path:project.path,takeIds:[take.id],treatment:{pauseStyle:'original',volumePercent:100}});
    const assembled=await app.mediaOps.jobs.waitFor(assembly.id);
    expect(assembled.state).toBe('completed');
    expect((await app.inspectProject(project.path)).project.media.find(item=>item.id===assembled.result.mediaId)).toMatchObject({rights:'pending'});
    const current=await app.getSettings();
    await app.updateSettings({baseRevision:current.revision,voice:{...current.voice,language:'English'}});
    expect((await generate(OMNIVOICE_PRESET.id)).state).toBe('completed');
    expect(calls[2]).toMatchObject({language:'English'});
    const p=await app.getSettings();await app.updateSettings({baseRevision:p.revision,voice:{...p.voice,precision:'F32'}});
    const f32=await generate(OMNIVOICE_PRESET.id);expect(f32.state).toBe('completed');expect(f32.result.generated).toBe(1);
    const f32Cached=await generate(OMNIVOICE_PRESET.id);expect(f32Cached.result.cached).toBe(1);
    const p2=await app.getSettings();await app.updateSettings({baseRevision:p2.revision,voice:{...p2.voice,precision:'BF16'}});
    expect((await generate(OMNIVOICE_PRESET.id)).result.cached).toBe(1);
    quantReady=false;
    expect(await post('/narration/generate',{path:project.path,profileId:OMNIVOICE_PRESET.id,privateTest:true},400)).toMatchObject({code:'DEPENDENCY_MISSING'});
    expect(calls.length).toBe(4);quantReady=true;
    dropped=true;
    const rejected=await generate(created.profile.id);expect(rejected.state).toBe('failed');expect(calls.length).toBe(5);
    const end=(await post('/narration/state',{path:project.path})).narration;
    expect(end.takes).toHaveLength(4);
  } finally {await close(server);await app.prepareShutdown();await rm(root,{recursive:true,force:true});}
}, 60000);
