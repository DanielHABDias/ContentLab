import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, copyFile, mkdir, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { downloadVerified } from '../setup/downloader.js';
export const RUNTIME_COMMIT='040c8b344d8c670ce1475194751d119b5ef82c78';
export const WEIGHT_COMMIT='361609388ae572a820d085185bbbe2a2aac4b30e';
export const WEIGHTS=Object.freeze([
 {name:'omnivoice-base-Q8_0.gguf',size:656395008,sha256:'2882d887921798aea13d45236556bdf8012842ab6f8cd2690943eead6289f298'},
 {name:'omnivoice-tokenizer-Q8_0.gguf',size:288889600,sha256:'75204fa566a8e30984e7a1066da6557184c9fd099c8f1bc0cb5b9415edfec255'},
]);
const exec=promisify(execFile);
const hashes=new Map();
async function verified(file,expected){
 const info=await stat(file).catch(()=>null);
 if(!info?.isFile()||info.size!==expected.size)return false;
 const key=JSON.stringify([file,info.size,info.mtimeMs,info.ctimeMs,info.ino]);
 if(!hashes.has(key)){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  hashes.set(key,hash.digest('hex'));
 }
 return hashes.get(key)===expected.sha256;
}
export class OmniVoiceRuntime {
 constructor({toolsDirectory,platform=process.platform,run=exec,download=downloadVerified}={}){
  this.root=path.join(path.resolve(toolsDirectory),'omnivoice');
  this.runtime=path.join(this.root,'runtime');
  this.binary=path.join(this.runtime,platform==='win32'?'omnivoice-tts.exe':'omnivoice-tts');
  this.models=WEIGHTS.map(item=>path.join(this.root,'models',item.name));
  this.platform=platform;this.run=run;this.download=download;
 }
 async inspect(){
  const issues=[];
  try{
   const result=await this.run(this.binary,['--help'],{timeout:10000,windowsHide:true});
   if(!/omnivoice\.cpp 040c8b3\b/.test(result.stdout+result.stderr))issues.push('Runtime OmniVoice não corresponde ao commit fixado.');
  }catch{issues.push('Runtime nativo OmniVoice ausente ou não executável. Instale pelas Dependências.');}
  for(let i=0;i<WEIGHTS.length;i++)if(!await verified(this.models[i],WEIGHTS[i]).catch(()=>false))issues.push('Modelo Q8 ausente ou checksum divergente: '+WEIGHTS[i].name);
  return {ready:!issues.length,version:'040c8b3',quant:'Q8_0',issues,compute:'auto'};
 }
 async install({signal,onProgress=()=>{},onPhase=()=>{}}={}){
  await mkdir(this.root,{recursive:true});
  const staging=await mkdtemp(path.join(this.root,'.build-'));
  try{
   let existing=false;
   try{const r=await this.run(this.binary,['--help'],{signal,timeout:10000});existing=/omnivoice\.cpp 040c8b3\b/.test(r.stdout+r.stderr);}catch{}
   if(!existing){
    const src=path.join(staging,'source'),build=path.join(src,'build');
    const doRun=(cmd,args)=>this.run(cmd,args,{signal,timeout:60*60_000,maxBuffer:16*1024*1024,windowsHide:true});
    onPhase('Baixando código MIT fixado');
    await doRun('git',['init',src]);
    await doRun('git',['-C',src,'fetch','--depth','1','https://github.com/ServeurpersoCom/omnivoice.cpp.git',RUNTIME_COMMIT]);
    await doRun('git',['-C',src,'checkout','--detach','FETCH_HEAD']);
    if((await doRun('git',['-C',src,'rev-parse','HEAD'])).stdout.trim()!==RUNTIME_COMMIT)throw Error('Commit do runtime não confere.');
    await doRun('git',['-C',src,'submodule','update','--init','--recursive']);
    if((await doRun('git',['-C',path.join(src,'ggml'),'rev-parse','HEAD'])).stdout.trim()!=='d5152bf4348453068aa8de0d479caef40a613b9d')throw Error('Commit GGML não confere.');
    onPhase('Compilando runtime nativo (Vulkan, ou CPU se SDK indisponível)');
    const common=['-S',src,'-B',build,'-DCMAKE_BUILD_TYPE=Release','-DBUILD_SHARED_LIBS=OFF','-DGGML_NATIVE=ON','-DGGML_BLAS=OFF'];
    try{await doRun('cmake',[...common,'-DGGML_VULKAN=ON']);await doRun('cmake',['--build',build,'--config','Release','--target','omnivoice-tts','-j','3']);}
    catch(error){if(signal?.aborted)throw error;await rm(build,{recursive:true,force:true});onPhase('Vulkan indisponível; compilando CPU');await doRun('cmake',[...common,'-DGGML_VULKAN=OFF']);await doRun('cmake',['--build',build,'--config','Release','--target','omnivoice-tts','-j','3']);}
    const builtDir=this.platform==='win32'?path.join(build,'Release'):build;
    await mkdir(this.runtime,{recursive:true});
    const exe=path.join(builtDir,path.basename(this.binary));
    const partial=this.binary+'.partial';
    await copyFile(exe,partial);if(this.platform!=='win32')await chmod(partial,0o755);
    for(const name of await readdir(builtDir))if(/^(ggml|libggml|vcruntime|msvcp).*\.(dll|so(?:\..*)?|dylib)$/i.test(name))await copyFile(path.join(builtDir,name),path.join(this.runtime,name));
    await rename(partial,this.binary);
    await copyFile(path.join(src,'LICENSE'),path.join(this.runtime,'LICENSE'));
   }
   let completed=0;const total=WEIGHTS.reduce((sum,item)=>sum+item.size,0);
   for(let i=0;i<WEIGHTS.length;i++){
    const item=WEIGHTS[i],destination=this.models[i];
    onPhase('Baixando/verificando '+item.name);
    if(!await verified(destination,item))await this.download({...item,url:'https://huggingface.co/Serveurperso/OmniVoice-GGUF/resolve/'+WEIGHT_COMMIT+'/'+item.name,destination,signal,onProgress:p=>onProgress({received:completed+p.received,total})});
    completed+=item.size;onProgress({received:completed,total});
   }
   const status=await this.inspect();
   if(!status.ready)throw Error(status.issues.join(' '));
   return {status:'installed',path:this.binary,commit:RUNTIME_COMMIT};
  }finally{await rm(staging,{recursive:true,force:true});}
 }
}
