import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, stat, copyFile, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WEIGHTS, WEIGHT_COMMIT } from '../src/audio/omnivoice-runtime.js';
import { downloadVerified } from '../src/setup/downloader.js';
const exec=promisify(execFile);
const notices=fileURLToPath(new URL('../licenses/omnivoice/',import.meta.url));
async function valid(file,item){try{if((await stat(file)).size!==item.size)return false;const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex')===item.sha256;}catch{return false;}}
export async function packageOmniVoiceModels({destination,sourceDirectory}){
 await mkdir(destination,{recursive:true});
 for(const item of WEIGHTS){
  const target=path.join(destination,item.name);
  if(await valid(target,item))continue;
  if(sourceDirectory){
   const source=path.join(sourceDirectory,item.name);
   if(!await valid(source,item))throw Error('Peso local não confere: '+item.name);
   await copyFile(source,target);
  }else{
   // Prefer the authenticated private preservation release, then the original pinned revision.
   try{
    await exec('gh',['release','download','omnivoice-runtime-040c8b3','--repo','DanielHABDias/ContentLab','--pattern',item.name,'--dir',destination],{timeout:30*60_000});
    if(!await valid(target,item))throw Error('Checksum do peso não confere.');
   }catch{
    await rm(target,{force:true});
    await downloadVerified({...item,destination:target,url:'https://huggingface.co/Serveurperso/OmniVoice-GGUF/resolve/'+WEIGHT_COMMIT+'/'+item.name});
   }
  }
  if(!await valid(target,item))throw Error('Peso inválido: '+item.name);
 }
 await cp(notices,path.join(destination,'licenses'),{recursive:true});
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2])throw Error('Informe diretório de destino dos pesos privados.');
 await packageOmniVoiceModels({destination:path.resolve(process.argv[2]),sourceDirectory:process.argv[3]});
}
