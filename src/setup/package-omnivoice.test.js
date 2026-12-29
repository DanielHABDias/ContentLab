// @vitest-environment node
import { test, expect } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile, readFile, chmod } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { packageOmniVoice } from '../../scripts/package-omnivoice.mjs';
import { packageOmniVoiceModels } from '../../scripts/package-omnivoice-models.mjs';
import { OmniVoiceRuntime, downloadPublicRuntimeArchive } from '../audio/omnivoice-runtime.js';
test.skipIf(process.platform!=='linux')('package includes verified executable/licences; rejects unexpected files and wrong digest',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'omni-package-test-'));
 try{
  const runtime=path.join(root,'runtime');await mkdir(runtime);
  const exe=path.join(runtime,'omnivoice-tts');await writeFile(exe,'#!/bin/sh\necho "omnivoice.cpp 040c8b3" >&2\n');await chmod(exe,0o755);
  for(const file of ['LICENSE','LICENSE-GGML'])await writeFile(path.join(runtime,file),'test license');
  const archive=path.join(root,'runtime.tar.gz');
  const pack=async()=>{execFileSync('tar',['-C',runtime,'-czf',archive,'.']);return createHash('sha256').update(await readFile(archive)).digest('hex');};
  const sha256=await pack(),dest=path.join(root,'app','tools','omnivoice','runtime');
  await expect(packageOmniVoice({archive,destination:dest,sha256:'0'.repeat(64)})).rejects.toThrow(/SHA256/);
  expect((await packageOmniVoice({archive,destination:dest,sha256})).binary).toBe(path.join(dest,'omnivoice-tts'));
  expect(new OmniVoiceRuntime({toolsDirectory:path.join(root,'data'),bundledDirectory:dest}).binary).toBe(path.join(dest,'omnivoice-tts'));
  await writeFile(path.join(runtime,'unexpected'),'bad');
  await expect(packageOmniVoice({archive,destination:dest,sha256:await pack()})).rejects.toThrow(/inesperado/);
  await expect(packageOmniVoiceModels({destination:path.join(root,'models'),sourceDirectory:runtime})).rejects.toThrow(/não confere/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('public runtime fallback trusts only canonical asset and SHA256',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'omni-public-runtime-'));
 try{
  const destination=path.join(root,'asset.tar.gz'),bytes=Buffer.from('fake-verified-runtime');
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const expected='https://github.com/DanielHABDias/ContentLab/releases/download/omnivoice-runtime-only-040c8b3/omnivoice-040c8b3-linux-x64.tar.gz';
  const item={name:'omnivoice-040c8b3-linux-x64.tar.gz',browser_download_url:expected,digest:'sha256:'+sha256,size:bytes.length};
  const fetchImpl=async()=>({ok:true,json:async()=>({assets:[item]})});
  const download=async opts=>{expect(opts.url).toBe(expected);expect(opts.sha256).toBe(sha256);await writeFile(opts.destination,bytes);};
  expect(await downloadPublicRuntimeArchive({platform:'linux',arch:'x64',destination,fetchImpl,download})).toMatchObject({sha256});
  item.browser_download_url='https://invalid.example/archive';
  await expect(downloadPublicRuntimeArchive({platform:'linux',arch:'x64',destination,fetchImpl,download})).rejects.toThrow(/Manifesto/);
 }finally{await rm(root,{recursive:true,force:true});}
});
