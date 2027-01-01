import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, stat, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { WEIGHTS, weightUrl } from '../src/audio/omnivoice-runtime.js';
import { downloadVerified } from '../src/setup/downloader.js';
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
   await downloadVerified({...item,destination:target,url:weightUrl(item)});
  }
  if(!await valid(target,item))throw Error('Peso inválido: '+item.name);
 }
 await cp(notices,path.join(destination,'licenses'),{recursive:true});
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.argv[2])throw Error('Informe diretório de destino dos pesos BF16 e FP32.');
 await packageOmniVoiceModels({destination:path.resolve(process.argv[2]),sourceDirectory:process.argv[3]});
}
