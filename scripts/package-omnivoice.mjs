import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {downloadPublicRuntimeArchive} from '../src/audio/omnivoice-runtime.js';
const release='omnivoice-runtime-040c8b3',repo='DanielHABDias/ContentLab';
async function digest(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex');}
/** Build host only: never ask the installed application to download/compile its bundled executable. */
export async function packageOmniVoice({destination,archive,sha256,arch=process.arch,run=execFileSync}){
 const temporary=await mkdtemp(path.join(os.tmpdir(),'contentlab-voice-package-'));
 const filename='omnivoice-040c8b3-linux-'+arch+'.tar.gz';
 const invoke=(cmd,args)=>String(run(cmd,args,{encoding:'utf8',maxBuffer:4*1024*1024,timeout:10*60_000}));
 try{
  if(!archive){
   archive=path.join(temporary,filename);
   try{
    const info=JSON.parse(invoke('gh',['api','repos/'+repo+'/releases/tags/'+release]));
    const asset=info.assets.find(a=>a.name===filename);
    if(!/^sha256:[a-f0-9]{64}$/.test(asset?.digest||''))throw Error('Release privada sem digest válido.');
    sha256=asset.digest.slice(7);
    invoke('gh',['release','download',release,'--repo',repo,'--pattern',filename,'--dir',temporary]);
    if((await stat(archive)).size!==asset.size)throw Error('Tamanho do runtime incorreto.');
   }catch{
    await rm(archive,{force:true});
    sha256=(await downloadPublicRuntimeArchive({platform:'linux',arch,destination:archive})).sha256;
   }
  }
  if(!/^[a-f0-9]{64}$/.test(sha256||'')||await digest(archive)!==sha256)throw Error('SHA256 do runtime OmniVoice não confere; pacote não será criado.');
  const allowed=new Set(['.','./','./LICENSE','./LICENSE-GGML','./omnivoice-tts']);
  const entries=invoke('tar',['-tzf',archive]).trim().split(/\r?\n/);
  if(entries.some(entry=>!allowed.has(entry))||!entries.includes('./omnivoice-tts'))throw Error('Conteúdo inesperado no arquivo de runtime.');
  if(invoke('tar',['-tvzf',archive]).trim().split(/\r?\n/).some(line=>!/^[-d]/.test(line)))throw Error('Runtime contém link ou entrada não regular.');
  await mkdir(destination,{recursive:true});
  invoke('tar',['-xzf',archive,'-C',destination]);
  const binary=path.join(destination,'omnivoice-tts');await chmod(binary,0o755);
  const help=spawnSync(binary,['--help'],{encoding:'utf8',timeout:10000});
  if(help.status!==0||!/omnivoice\.cpp 040c8b3\b/.test(help.stdout+help.stderr))throw Error('Binário do pacote não corresponde ao runtime fixado.');
  for(const license of ['LICENSE','LICENSE-GGML'])if(!(await stat(path.join(destination,license))).isFile())throw Error('Licença MIT ausente.');
  return {sha256,binary};
 }finally{await rm(temporary,{recursive:true,force:true});}
}
