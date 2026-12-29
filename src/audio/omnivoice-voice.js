import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { measureAudio } from './narration-service.js';
import { OmniVoiceRuntime } from './omnivoice-runtime.js';
import { OMNIVOICE_PRESET, OMNIVOICE_REFERENCE_MAX, voiceIdentity, OMNIVOICE_STEPS } from '../core/voice-modes.js';
const exec=promisify(execFile);
const fail=(message,code='OMNIVOICE_UNAVAILABLE',details)=>Object.assign(Error(message),{code,...(details?{details}:{})});
async function runCli(binary,args,{text,signal,device,threads}){
 return new Promise((resolve,reject)=>{
  // No user text in argv or logs, no shell/network service.
  const env={...process.env,OMP_NUM_THREADS:String(threads||2)};
  delete env.GGML_BACKEND;
  if(device==='cpu')env.GGML_BACKEND='CPU';
  const child=spawn(binary,args,{env,signal,windowsHide:true,stdio:['pipe','ignore','pipe'],cwd:path.dirname(binary),timeout:6*60*60_000});
  let errors='';
  child.stderr.on('data',chunk=>{errors=(errors+chunk.toString()).slice(-256000);});
  child.stdin.on('error',()=>{});
  child.on('error',reject);
  child.on('close',code=>{
   if(code!==0||/residual mask tokens|streaming synth failed|dropped chunk|refusing to decode/i.test(errors))reject(fail('Síntese nativa incompleta ou falhou.', 'OMNIVOICE_GENERATION_FAILED'));
   else resolve();
  });
  child.stdin.end(Buffer.from(text+'\n','utf8'));
 });
}
/** Independent upstream MIT native runtime. Parameters reproduce successful VoiceStudio
 * configuration; DSP is our own broadcast-like FFmpeg mastering, not copied app code. */
export class OmniVoiceVoice{
 constructor({settings,toolsDirectory,runtime=new OmniVoiceRuntime({toolsDirectory,precision:settings?.precision}),tools={ffmpeg:'ffmpeg',ffprobe:'ffprobe'},planner,onMeasured=async()=>{},run=runCli,convert=exec}={}){
  Object.assign(this,{settings,runtime,tools,planner,onMeasured,run,convert});this.model=voiceIdentity(settings);
 }
 diagnose(){return this.runtime.inspect();}
 async generate({text,profile,output,signal,voiceStyle}){
  if(this.settings?.privateTest!==true)throw fail('Confirme teste privado não comercial.','OMNIVOICE_TEST_ONLY');
  if(!String(text||'').trim())throw fail('Texto vazio');
  const design=profile?.id===OMNIVOICE_PRESET.id&&profile.kind==='design';
  if(!design&&(!profile?.consent?.granted||!profile.consent?.holder))throw fail('Consentimento explícito obrigatório.','CONSENT_REQUIRED');
  if(!design&&!String(profile.referenceText||'').trim())throw fail('Transcrição exata obrigatória.','REFERENCE_TEXT_REQUIRED');
  if(!design){
   const m=await measureAudio(this.tools,profile.samplePath);
   if(m.durationSeconds<3||m.durationSeconds>OMNIVOICE_REFERENCE_MAX+.01||m.integratedLufs===null||m.integratedLufs<-50)throw fail('Escolha referência audível de 3–20 s (ideal 3–10 s).','OMNIVOICE_REFERENCE_LENGTH');
  }
  const status=await this.diagnose();if(!status.ready)throw fail(status.issues.join(' '),'DEPENDENCY_MISSING',{missing:['omnivoice-gguf']});
  const plan=await this.planner();if(plan.status!=='ready')throw fail(plan.reasons.join(' '),plan.status==='unsupported'?'HARDWARE_UNSUPPORTED':'NEEDS_FREE_MEMORY',{plan});
  signal?.throwIfAborted();
  const target=path.resolve(output);await mkdir(path.dirname(target),{recursive:true});
  const dir=await mkdtemp(path.join(path.dirname(target),'.omnivoice-'));
  const raw=path.join(dir,'raw.wav'),final=path.join(dir,'final.wav');
  const args=['--model',this.runtime.models[0],'--codec',this.runtime.models[1],'-o',raw,'--lang',this.settings.language==='English'?'English':'Portuguese','--seed','42','--steps',String(OMNIVOICE_STEPS),'--format','wav16'];
  if(design)args.push('--instruct',OMNIVOICE_PRESET.instruct+(voiceStyle==='whisper'?', whisper':''));
  else{const transcript=path.join(dir,'reference.txt');await writeFile(transcript,profile.referenceText,{mode:0o600});args.push('--ref-wav',profile.samplePath,'--ref-text',transcript);if(voiceStyle==='whisper')args.push('--instruct','whisper');}
  let device=this.settings.compute==='cpu'?'cpu':'auto',fallback=false;const started=Date.now();
  try{
   try{await this.run(this.runtime.binary,args,{text,signal,device,threads:plan.threads});}
   catch(error){if(device==='cpu'||signal?.aborted)throw error;await rm(raw,{force:true});device='cpu';fallback=true;await this.run(this.runtime.binary,args,{text,signal,device,threads:plan.threads});}
   const m=await measureAudio(this.tools,raw);
   if(m.durationSeconds<=.05||m.sampleRate!==24000||m.channels!==1||!m.container?.includes('wav'))throw fail('WAV nativo inválido.','OMNIVOICE_GENERATION_FAILED');
   // Original processing: mild high-pass, dynamic loudness -18 LUFS and -2 dBTP,
   // 48 kHz mono float output. Do not claim identity to VoiceStudio broadcast DSP.
   await this.convert(this.tools.ffmpeg,['-nostdin','-v','error','-y','-i',raw,'-af','highpass=f=65,loudnorm=I=-18:TP=-2:LRA=7','-ar','48000','-ac','1','-c:a','pcm_f32le',final],{signal,timeout:6*60*60_000,windowsHide:true});
   signal?.throwIfAborted();await rename(final,target);
   const seconds=(Date.now()-started)/1000;await this.onMeasured({device,realtimeFactor:seconds/m.durationSeconds});
   return {path:target,model:this.model,device,fallback,seconds,audioSeconds:m.durationSeconds};
  }catch(error){if(signal?.aborted)throw fail('Geração cancelada','CANCELLED');throw error;}
  finally{await rm(dir,{recursive:true,force:true});}
 }
}
