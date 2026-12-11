#!/usr/bin/env node
// Real UI + packaged AudioWorklet QA. Never accesses the user's physical microphone.
// npm run qa:narration -- --browser /usr/bin/brave-browser
import { chromium } from 'playwright';
import { mkdtemp, readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path'; import os from 'node:os'; import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const option = name => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const packageRoot = option('--package');
const executablePath = option('--browser') || process.env.CONTENTLAB_TEST_BROWSER;
if (!executablePath) throw new Error('Informe --browser /caminho/do/chromium (ou CONTENTLAB_TEST_BROWSER). O teste usa um navegador isolado, sem microfone real.');
const work = await mkdtemp(path.join(os.tmpdir(), 'contentlab-narration-browser-'));
const port = 4900 + Math.floor(Math.random() * 200); const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, CONTENTLAB_SKIP_NARRATION_SETUP: '1', CONTENTLAB_PORT: String(port), CONTENTLAB_DATA_DIR: path.join(work,'data'), CONTENTLAB_PROJECTS_DIR:path.join(work,'projects'), CONTENTLAB_TOOLS_DIR:path.join(work,'tools'), XDG_STATE_HOME:path.join(work,'state'), XDG_DATA_HOME:path.join(work,'xdg') };
const delay = ms => new Promise(r => setTimeout(r,ms)); const results=[];
let browser; let server; let project;
const report = (name, detail) => { results.push({name,detail}); console.log(`✓ ${name}${detail ? ': '+detail : ''}`); };
async function api(route, body) {
  const response = await fetch(base+'/api/v1'+route,{method:'POST',headers:{'content-type':'application/json','x-contentlab-client':'1'},body:JSON.stringify(body)});
  const value=await response.json(); if(!response.ok)throw Error(route+': '+JSON.stringify(value));return value;
}
async function prepare() {
  const created=await api('/projects/create',{title:'QA gravação local',type:'long',aspectRatio:'16:9'});project=created;
  const act=async action=>{project=await api('/projects/action',{path:project.path,baseRevision:project.project.revision,action});};
  await act({type:'project.update',narrationBy:'creator'});
  const creative=structuredClone(project.project.creative);creative.brief={thesis:'QA',audience:'QA',promise:'Conferir áudio',notes:''};creative.packaging.titleA='QA';creative.script.hook='Teste de gravação.';creative.script.development='Pausar, retomar e salvar.';creative.script.payoff='Fim.';
  await act({type:'creative.update',creative});
  for(const stageId of ['brief','packaging','script'])await act({type:'stage.approve',stageId,expectedRevision:project.project.stages.find(x=>x.id===stageId).revision});
  const source=path.join(work,'tone.wav');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=330:duration=1',source]);
  const job=await api('/media/import-files',{path:project.path,sources:[source],rights:'owned'});
  for(let i=0;i<100;i++){const {jobs}=await(await fetch(base+'/api/v1/jobs?path='+encodeURIComponent(project.path))).json();const item=jobs.find(x=>x.id===job.id);if(item?.state==='completed')break;if(item?.state==='failed')throw Error(item.error);await delay(100);}
  project=await api('/projects/open',{path:project.path});await act({type:'stage.approve',stageId:'media',expectedRevision:project.project.stages.find(x=>x.id==='media').revision});
}
async function open(mode='normal') {
  const context=await browser.newContext();const page=await context.newPage(); const errors=[]; const external=[];
  page.on('pageerror',e=>errors.push(e.message)); page.on('request',r=>{if(!r.url().startsWith(base)&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))external.push(r.url());});
  // Closed proxy blocks Internet for this fresh browser context; loopback stays reachable.
  await context.addInitScript(({mode})=>{
    window.__qa={requests:0,tracks:[],mode};
    navigator.mediaDevices.getUserMedia=async constraints=>{
      window.__qa.requests++;window.__qa.constraints=constraints;
      if(mode==='denied')throw new DOMException('QA denied','NotAllowedError');
      const context=new AudioContext({sampleRate:48000});await context.resume();const oscillator=context.createOscillator();const gain=context.createGain();gain.gain.value=.15;oscillator.frequency.value=220;const destination=context.createMediaStreamDestination();oscillator.connect(gain).connect(destination);oscillator.start();
      window.__qa.context=context;window.__qa.oscillator=oscillator;window.__qa.gain=gain;window.__qa.tracks=destination.stream.getTracks();return destination.stream;
    };
    if(mode==='engine-failure')AudioWorklet.prototype.addModule=async()=>{throw Error('QA worklet unavailable');};
  },{mode});
  await page.goto(base+'/?project='+encodeURIComponent(project.path));await page.getByRole('button',{name:'Abrir etapa',exact:true}).click();await page.getByRole('button',{name:'Permitir microfone'}).waitFor();
  return {context,page,errors,external};
}
try {
  if (!packageRoot) execFileSync('npm',['run','build'],{cwd:root,stdio:'ignore'});
  server=spawn(packageRoot ? path.join(path.resolve(packageRoot),'bin','contentlab') : process.execPath,packageRoot ? ['--no-browser'] : ['scripts/start.mjs','--no-browser'],{cwd:root,env,stdio:['ignore','pipe','pipe']});let startOutput='';server.stdout.on('data',x=>startOutput+=x);server.stderr.on('data',x=>startOutput+=x);
  for(let i=0;i<100;i++){try{if((await fetch(base+'/api/v1/health')).ok)break;}catch{}await delay(150);}
  assert.equal((await fetch(base+'/api/v1/health')).ok,true,startOutput);report(packageRoot ? 'Launcher do pacote Linux com Node embutido' : 'Entrada normal scripts/start.mjs');await prepare();
  browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=127.0.0.1;localhost']});
  const normal=await open();const{page}=normal;assert.equal(await page.evaluate(()=>window.__qa.requests),0);report('Nenhum acesso ao microfone antes do clique');
  await page.getByRole('button',{name:'Permitir microfone'}).click();await page.getByRole('button',{name:'Gravar',exact:true}).waitFor({timeout:35000});assert.deepEqual(await page.evaluate(()=>window.__qa.constraints.audio),{channelCount:1,sampleRate:48000,echoCancellation:false,noiseSuppression:false,autoGainControl:false});report('Motor local carregado com Internet bloqueada e cache vazio');
  await page.getByRole('button',{name:'Gravar',exact:true}).click();await delay(800);await page.getByRole('button',{name:'Pausar gravação'}).click();await page.getByText('Gravação pausada',{exact:true}).waitFor();const paused=await page.getByLabel('Tempo gravado').innerText();await delay(700);assert.equal(await page.getByLabel('Tempo gravado').innerText(),paused);await page.getByRole('button',{name:'Retomar gravação'}).click();await delay(800);
  // Failed upload must keep the exact Blob available for retry.
  let first;let retry;await page.route('**/api/v1/narration/upload?*',async route=>{const body=route.request().postDataBuffer();if(!first){first=body;await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'QA upload failure'})});}else{retry=body;await route.continue();}});
  await page.getByRole('button',{name:'Parar e salvar'}).click();await page.getByRole('button',{name:'Tentar salvar gravação'}).waitFor();await page.getByRole('button',{name:'Tentar salvar gravação'}).click();await page.getByRole('dialog',{name:'Editar take'}).waitFor();assert.deepEqual(first,retry);await page.getByRole('dialog',{name:'Editar take'}).getByRole('button',{name:'Salvar',exact:true}).click();report('Gravar, pausar, retomar, parar e reenviar o mesmo áudio');
  const state=await api('/narration/state',{path:project.path});assert.equal(state.narration.takes.length,1);const take=state.narration.takes[0];assert.equal(take.capture,'deepfilternet3-pcm-v1');assert.ok(take.durationSeconds>1.5&&take.durationSeconds<3.5);const probe=file=>JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,sample_rate,channels','-of','json',file],{encoding:'utf8'})).streams[0];
  assert.deepEqual(probe(path.join(project.path,'narration',take.original)),{codec_name:'pcm_f32le',sample_rate:'48000',channels:1});assert.deepEqual(probe(path.join(project.path,'narration',take.file)),{codec_name:'pcm_f32le',sample_rate:'48000',channels:1});report('Bruto e limpo separados, WAV float 48 kHz mono');
  const floats = file => { const b=execFileSync('ffmpeg',['-v','error','-i',file,'-f','f32le','-']);return new Float32Array(b.buffer,b.byteOffset,b.length/4); };
  const rawSamples=floats(path.join(project.path,'narration',take.original));const cleanSamples=floats(path.join(project.path,'narration',take.file));
  const lastSignal = (samples, threshold) => { for(let i=samples.length-1;i>=0;i--)if(Math.abs(samples[i])>threshold)return i;return -1; };
  const rawLast=lastSignal(rawSamples,.001);const cleanLast=lastSignal(cleanSamples,.0002);
  assert.ok(cleanLast>rawLast+500,'O final atrasado pelo filtro deve chegar depois de silenciar a entrada');assert.ok(cleanLast<cleanSamples.length-100,'O filtro deve drenar antes de encerrar a captura');
  report('Fim da fala drenado antes de parar',((cleanLast-rawLast)/48).toFixed(1)+' ms de cauda preservada');
  await page.getByRole('button',{name:'Gravar',exact:true}).click();await delay(400);await page.getByRole('button',{name:'Parar e salvar'}).click();await page.getByRole('dialog',{name:'Editar take'}).waitFor();await page.getByRole('dialog',{name:'Editar take'}).getByRole('button',{name:'Salvar',exact:true}).click();assert.equal((await api('/narration/state',{path:project.path})).narration.takes.length,2);report('Repetir gravação sem pedir outra permissão');
  const job=await api('/narration/assemble',{path:project.path,takeIds:[take.id],treatment:{aiDenoise:true,removeBreaths:false,trimPauses:false,compress:true,normalize:true,targetLufs:-16}});
  for(let i=0;i<100;i++){const {jobs}=await(await fetch(base+'/api/v1/jobs?path='+encodeURIComponent(project.path))).json();const result=jobs.find(x=>x.id===job.id);if(result?.state==='completed')break;if(result?.state==='failed')throw Error(result.error);await delay(150);}
  const assembled=(await api('/narration/state',{path:project.path})).narration.assembled;assert.equal(assembled.treatment.aiDenoise,false);assert.equal(assembled.measures.codec,'pcm_s24le');assert.ok(assembled.measures.truePeakDb<=-1);report('Montagem PCM24 medida, sem segunda supressão',`${assembled.measures.integratedLufs} LUFS / ${assembled.measures.truePeakDb} dBTP`);
  await page.getByRole('button',{name:'Gravar',exact:true}).click();await delay(500);
  await page.evaluate(()=>{const t=window.__qa.tracks[0];t.stop();t.dispatchEvent(new Event('ended'));});
  await page.getByRole('alert').filter({hasText:'O microfone foi desconectado'}).waitFor();await page.getByRole('button',{name:'Parar e salvar'}).click();await page.getByRole('dialog',{name:'Editar take'}).waitFor();await page.getByRole('dialog',{name:'Editar take'}).getByRole('button',{name:'Salvar',exact:true}).click();await page.getByRole('button',{name:'Permitir microfone'}).waitFor();report('Desconexão sinalizada preserva take e exige reconexão');
  assert.equal(await page.evaluate(()=>window.__qa.tracks.every(t=>t.readyState==='ended')),true);report('Microfone liberado ao desligar');assert.deepEqual(normal.errors,[]);assert.deepEqual(normal.external,[]);await page.screenshot({path:path.join(work,'recorder.png'),fullPage:true});await normal.context.close();
  for(const mode of ['denied','engine-failure']){const f=await open(mode);await f.page.getByRole('button',{name:'Permitir microfone'}).click();await f.page.getByRole('alert').filter({hasText:/Microfone ou limpeza indisponível/}).waitFor();assert.equal(await f.page.getByRole('button',{name:'Gravar',exact:true}).count(),0);assert.equal(await f.page.evaluate(()=>window.__qa.tracks.every(t=>t.readyState==='ended')),true);assert.deepEqual(f.external,[]);await f.context.close();report(mode==='denied'?'Permissão negada não inicia captura':'Falha do motor bloqueia captura e libera entrada');}
  await mkdir(path.join(root,'.contentlab','qa'),{recursive:true});await writeFile(path.join(root,'.contentlab','qa','narration-browser.json'),JSON.stringify({date:new Date().toISOString(),browser:await browser.version(),results,work},null,2));console.log(`Artefatos: ${work}`);
} finally {
  await browser?.close();try{await fetch(base+'/api/v1/server/shutdown',{method:'POST',headers:{'content-type':'application/json','x-contentlab-client':'1'},body:'{}'});}catch{}
  if(!process.argv.includes('--keep')&&results.length>=11)await rm(work,{recursive:true,force:true});
}
