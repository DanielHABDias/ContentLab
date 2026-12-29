import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { chmod, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadVerified } from '../setup/downloader.js';
export const RUNTIME_COMMIT='040c8b344d8c670ce1475194751d119b5ef82c78';
export const WEIGHT_COMMIT='361609388ae572a820d085185bbbe2a2aac4b30e';
import { voicePrecision } from '../core/voice-modes.js';
export const WEIGHTS=Object.freeze([
 {name:'omnivoice-base-BF16.gguf',size:1230624768,sha256:'c4d2e4e6506a88f9c9900621606470bca6a523c72819bf4a5e5dac80961075bf'},
 {name:'omnivoice-tokenizer-BF16.gguf',size:373308160,sha256:'c2179e4cf528b19fea22a5be94c34c083877bb5fc28ac0245d2b4299a262dcec'},
 {name:'omnivoice-base-F32.gguf',size:2455648160,sha256:'29d95c52692e701218b823ed63519f7d3bbf8e613bca399b7412e918784155c5'},
 {name:'omnivoice-tokenizer-F32.gguf',size:734300704,sha256:'83820c6316da023076af7c1d06de5e38dcd09ae9f42203675bf8b3bd9a58e330'},
]);
export const weightsForPrecision=precision=>WEIGHTS.filter(item=>item.name.endsWith('-'+voicePrecision(precision)+'.gguf'));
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
/** Dedicated MIT-only public release; download only the expected filename and
 * GitHub's recorded digest. No user credentials, source text or model audio. */
export async function downloadPublicRuntimeArchive({platform=process.platform,arch=process.arch,destination,signal,download=downloadVerified,fetchImpl=fetch}){
 const repo='DanielHABDias/ContentLab',tag='omnivoice-runtime-only-040c8b3';
 const filename='omnivoice-040c8b3-'+platform+'-'+arch+'.tar.gz';
 const response=await fetchImpl('https://api.github.com/repos/'+repo+'/releases/tags/'+tag,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000),headers:{Accept:'application/vnd.github+json'}});
 if(!response.ok)throw Error('Release pública MIT indisponível.');
 const info=await response.json();
 const asset=info.assets?.find(a=>a.name===filename);
 const url='https://github.com/'+repo+'/releases/download/'+tag+'/'+filename;
 if(asset?.browser_download_url!==url||!/^sha256:[a-f0-9]{64}$/.test(asset.digest||'')||!Number.isInteger(asset.size)||asset.size<=0||asset.size>128*1024*1024)throw Error('Manifesto do runtime público inválido.');
 const sha256=asset.digest.slice(7);
 await download({url,destination,size:asset.size,sha256,signal});
 if(!await verified(destination,{size:asset.size,sha256}))throw Error('Runtime público não confere.');
 return {sha256,destination};
}
export class OmniVoiceRuntime {
 constructor({toolsDirectory,platform=process.platform,precision='BF16',run=exec,download=downloadVerified,bundledDirectory=fileURLToPath(new URL('../../tools/omnivoice/runtime/',import.meta.url))}={}){
  this.root=path.join(path.resolve(toolsDirectory),'omnivoice');
  this.runtime=path.join(this.root,'runtime');
  const name=platform==='win32'?'omnivoice-tts.exe':'omnivoice-tts';
  this.bundledBinary=path.join(bundledDirectory,name);
  this.binary=existsSync(this.bundledBinary)?this.bundledBinary:path.join(this.runtime,name);
  this.precision=voicePrecision(precision);this.weights=weightsForPrecision(this.precision);
  const bundledModels=this.weights.map(item=>path.join(bundledDirectory,'..','models',item.name));
  this.models=bundledModels.every(file=>existsSync(file))?bundledModels:this.weights.map(item=>path.join(this.root,'models',item.name));
  this.platform=platform;this.run=run;this.download=download;
 }
 async inspect(){
  const issues=[];
  try{
   const result=await this.run(this.binary,['--help'],{timeout:10000,windowsHide:true});
   if(!/omnivoice\.cpp 040c8b3\b/.test(result.stdout+result.stderr))issues.push('Runtime OmniVoice não corresponde ao commit fixado.');
  }catch{issues.push('Runtime nativo OmniVoice ausente ou não executável. Instale pelas Dependências.');}
  for(let i=0;i<this.weights.length;i++)if(!await verified(this.models[i],this.weights[i]).catch(()=>false))issues.push('Modelo ausente ou checksum divergente: '+this.weights[i].name);
  return {ready:!issues.length,version:'040c8b3',quant:this.precision,issues,compute:'auto'};
 }
 async install({signal,onProgress=()=>{},onPhase=()=>{}}={}){
  await mkdir(this.root,{recursive:true});
  const staging=await mkdtemp(path.join(this.root,'.build-'));
  try{
   let existing=false;
   try{const r=await this.run(this.binary,['--help'],{signal,timeout:10000});existing=/omnivoice\.cpp 040c8b3\b/.test(r.stdout+r.stderr);}catch{}
   // Optional authenticated release in the user's private Content Lab repository.
   // GitHub CLI credentials remain in gh; never embed a token or expose it to synthesis.
   if(!existing && this.binary===this.bundledBinary)throw Error('Runtime embutido não executável ou corrompido. Reinstale o pacote Content Lab verificado.');
   if(!existing && process.arch==='x64' && ['linux','win32'].includes(this.platform)){
    const filename='omnivoice-040c8b3-'+this.platform+'-x64.tar.gz';
    const release='omnivoice-runtime-040c8b3';
    const repo='DanielHABDias/ContentLab';
    try{
     onPhase('Procurando runtime pré-compilado verificado do Content Lab');
     const opts={signal,timeout:10*60_000,maxBuffer:1024*1024,windowsHide:true};
     const archive=path.join(staging,filename);
     try{
      const info=JSON.parse((await this.run('gh',['api','repos/'+repo+'/releases/tags/'+release],opts)).stdout);
      const asset=info.assets.find(a=>a.name===filename);
      if(!/^sha256:[a-f0-9]{64}$/.test(asset?.digest||''))throw Error('Release sem digest oficial.');
      await this.run('gh',['release','download',release,'--repo',repo,'--pattern',filename,'--dir',staging],opts);
      if(!await verified(archive,{size:asset.size,sha256:asset.digest.slice(7)}))throw Error('Checksum do runtime pré-compilado não confere.');
     }catch(error){
      if(signal?.aborted)throw error;
      await rm(archive,{force:true});
      await downloadPublicRuntimeArchive({platform:this.platform,destination:archive,signal,download:this.download});
     }
     const list=(await this.run('tar',['-tzf',archive],opts)).stdout.split(/\r?\n/).filter(Boolean);
     const allowed=new Set(['.','./','./LICENSE','./LICENSE-GGML','./omnivoice-tts','./omnivoice-tts.exe']);
     if(list.some(entry=>!allowed.has(entry)))throw Error('Arquivo inesperado no runtime.');
     const verbose=(await this.run('tar',['-tvzf',archive],opts)).stdout.split(/\r?\n/).filter(Boolean);
     if(verbose.some(entry=>!/^[-d]/.test(entry)))throw Error('Runtime contém links ou entradas não regulares.');
     const unpack=path.join(staging,'release');await mkdir(unpack);
     await this.run('tar',['-xzf',archive,'-C',unpack],opts);
     const candidate=path.join(unpack,path.basename(this.binary));
     const version=await this.run(candidate,['--help'],opts);
     if(!/omnivoice\.cpp 040c8b3\b/.test(version.stdout+version.stderr))throw Error('Versão do runtime não confere.');
     await mkdir(this.runtime,{recursive:true});await copyFile(candidate,this.binary);
     if(this.platform!=='win32')await chmod(this.binary,0o755);
     for(const license of ['LICENSE','LICENSE-GGML'])await copyFile(path.join(unpack,license),path.join(this.runtime,license));
     existing=true;
    }catch(error){if(signal?.aborted)throw error;onPhase('Runtime distribuído indisponível; compilação local');}
   }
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
   let completed=0;const total=this.weights.reduce((sum,item)=>sum+item.size,0);
   for(let i=0;i<this.weights.length;i++){
    const item=this.weights[i],destination=this.models[i];
    onPhase('Baixando/verificando '+item.name);
    if(!await verified(destination,item)){
     if(this.binary===this.bundledBinary && destination.includes(path.join('tools','omnivoice','models')) && !destination.startsWith(this.root+path.sep))throw Error('Peso embutido corrompido; reinstale o pacote verificado.');
     const publicUrl='https://github.com/DanielHABDias/ContentLab/releases/download/omnivoice-runtime-040c8b3/'+item.name;
     const progress=p=>onProgress({received:completed+p.received,total});
     try{
      await this.download({...item,url:publicUrl,destination,signal,onProgress:progress});
     }catch(error){
      if(signal?.aborted)throw error;
      // The identical immutable SHA-256 is required for both sources.
      await this.download({...item,url:'https://github.com/DanielHABDias/ContentLab/releases/download/omnivoice-runtime-040c8b3/'+item.name,destination,signal,onProgress:progress});
     }

    }
    completed+=item.size;onProgress({received:completed,total});
   }
   const status=await this.inspect();
   if(!status.ready)throw Error(status.issues.join(' '));
   return {status:'installed',path:this.binary,commit:RUNTIME_COMMIT};
  }finally{await rm(staging,{recursive:true,force:true});}
 }
}
