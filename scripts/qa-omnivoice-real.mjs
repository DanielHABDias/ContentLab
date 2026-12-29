#!/usr/bin/env node
// Opt-in isolated real smoke; no private sample unless the owner explicitly supplies one.
// Runtime OmniVoice nativo 040c8b3 e os pesos BF16/F32 fixados devem estar
// embutidos no pacote ou na raiz de ferramentas. Sem VoiceStudio. QA usa pasta temporária.
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { LocalApplicationService } from '../src/server/local-application-service.js';
import { createContentLabServer } from '../src/server/http-server.js';
import { SetupService } from '../src/setup/setup-service.js';
import { defaultCatalog } from '../src/setup/dependency-catalog.js';
import { measureAudio } from '../src/audio/narration-service.js';
import { randomUUID } from 'node:crypto';
import { OMNIVOICE_PRESET } from '../src/core/voice-modes.js';

if (process.env.CONTENTLAB_OMNIVOICE_PRIVATE_TEST !== '1') throw new Error('Apenas teste privado não comercial: defina CONTENTLAB_OMNIVOICE_PRIVATE_TEST=1.');
const reference=process.env.CONTENTLAB_OMNIVOICE_REFERENCE;
const transcript=process.env.CONTENTLAB_OMNIVOICE_TRANSCRIPT_FILE;
if(Boolean(reference)!==Boolean(transcript))throw new Error('Informe referência autorizada e arquivo de transcrição correspondente, ou nenhum dos dois.');
for(const name of ['ffmpeg','ffprobe'])execFileSync(name,['-version'],{stdio:'ignore'});
const root=await mkdtemp(path.join(os.tmpdir(),'contentlab-omnivoice-real-'));
const toolsDirectory=process.env.CONTENTLAB_OMNIVOICE_TOOLS || path.join(root,'tools');
const setup=new SetupService({toolsDirectory,catalog:defaultCatalog().filter(item=>['ffmpeg','ffprobe'].includes(item.id))});
const app=new LocalApplicationService({dataDirectory:root,toolsDirectory,setup});
const server=createContentLabServer({application:app});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=`http://127.0.0.1:${server.address().port}/api/v1`;
async function api(route,input) {
  const r=await fetch(base+route,{method:input===undefined?'GET':'POST',headers:{'x-contentlab-client':'1','content-type':'application/json'},body:input===undefined?undefined:JSON.stringify(input)});
  const value=await r.json();
  if(!r.ok)throw new Error(`${route}: ${value.code??''} ${value.error}`);
  return value;
}
try{
  const settings=await api('/settings');
  await api('/settings/update',{baseRevision:settings.revision,voice:{mode:'omnivoice',privateTest:true,language:process.env.CONTENTLAB_OMNIVOICE_LANGUAGE==='English'?'English':'Portuguese',compute:process.env.CONTENTLAB_OMNIVOICE_COMPUTE==='cpu'?'cpu':'auto',precision:process.env.CONTENTLAB_OMNIVOICE_PRECISION==='F32'?'F32':'BF16'}});
  const connection=await api('/voice/connect',{});
  if(!connection.ready)throw new Error(connection.issues.join('; '));
  console.log('Connection:',JSON.stringify(connection));
  let profileId=OMNIVOICE_PRESET.id;
  if(reference){
    const sampleId=randomUUID(),bytes=await readFile(reference);
    const response=await fetch(base+`/voice/sample?sampleId=${sampleId}&name=${encodeURIComponent(path.basename(reference))}`,{method:'POST',headers:{'x-contentlab-client':'1','content-type':'application/octet-stream'},body:bytes});
    if(!response.ok)throw new Error('Upload: '+await response.text());
    const upload=await response.json();
    const duration=upload.measures.durationSeconds;
    const start=Number(process.env.CONTENTLAB_OMNIVOICE_START||0),end=Number(process.env.CONTENTLAB_OMNIVOICE_END||duration);
    const {profile}=await api('/narration/profile-create',{sampleId,name:'QA clone privado',holder:'Titular autorizado neste teste',consent:true,referenceText:(await readFile(transcript,'utf8')).trim(),referenceSelection:{start,end}});
    profileId=profile.id;
  }
  const created=await api('/projects/create',{title:'QA OmniVoice privado',type:'long',aspectRatio:'16:9'});
  const {project}=await api('/projects/open',{path:created.path});
  const sentence=process.env.CONTENTLAB_OMNIVOICE_TEXT || (process.env.CONTENTLAB_OMNIVOICE_LANGUAGE==='English'?'Now, giving back what you took is one thing. Living in the past is another story.':'Agora, devolver o que você pegou é uma coisa. Ficar morando no passado já é outra história.');
  await api('/projects/action',{path:created.path,baseRevision:project.revision,action:{type:'creative.update',creative:{...project.creative,script:{...project.creative.script,hook:sentence}}}});
  const job=await api('/narration/generate',{path:created.path,profileId,privateTest:true});
  console.log('Queued:',job.id);
  const done=await app.mediaOps.jobs.waitFor(job.id);
  if(done.state!=='completed')throw new Error(JSON.stringify(done));
  const state=await api('/narration/state',{path:created.path});
  const take=state.narration.takes.find(take=>take.profileId===profileId);
  if(!take || take.usage!=='private-noncommercial-test')throw new Error('Take não marcado como experimental.');
  const response=await fetch(base+`/narration/file?path=${encodeURIComponent(created.path)}&take=${encodeURIComponent(take.id)}`);
  if(!response.ok)throw new Error('WAV indisponível.');
  const output=path.join(root,'sample.wav');
  await writeFile(output,Buffer.from(await response.arrayBuffer()));
  const info=await measureAudio({},output);
  if(!info.wav48kMono || info.durationSeconds<=0.05)throw new Error('WAV inválido.');
  console.log(JSON.stringify({status:'ok',root,output,profileId,jobId:job.id,model:take.model,usage:take.usage,measures:info},null,2));
}finally{
  await app.prepareShutdown();
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
}
