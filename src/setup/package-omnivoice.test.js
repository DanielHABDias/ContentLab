// @vitest-environment node
import { test, expect } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile, readFile, chmod } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { packageOmniVoice } from '../../scripts/package-omnivoice.mjs';
import { packageOmniVoiceModels } from '../../scripts/package-omnivoice-models.mjs';
import { OmniVoiceRuntime } from '../audio/omnivoice-runtime.js';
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
