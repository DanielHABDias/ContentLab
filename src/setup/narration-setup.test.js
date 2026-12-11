import { test, expect, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path';
import { SetupService } from './setup-service.js';
const item = (id, extra = {}) => ({ id, label: id, kind: 'download', group: 'ai', required: false, consent: true, destination: id, artifacts: { any: { url: 'https://example.invalid/' + id, size: 1, sha256: 'a'.repeat(64) } }, ...extra });
test('normal narration startup includes engines, transcription/VAD and selected voice, without face models', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(),'contentlab-narration-setup-'));
  try {
    const setup = new SetupService({ toolsDirectory: root, catalog: [item('deepfilternet'), item('whisper-cli',{ bundle: ['whisper-large-v3','silero-vad'] }), item('whisper-large-v3'), item('silero-vad'), item('voxcpm2'), item('hyperswap',{ runtime:'face-model' })] });
    setup.install = vi.fn(async input => input);
    expect(await setup.prepareNarration()).toEqual({ ids:['deepfilternet','whisper-cli','voxcpm2'], consent:['deepfilternet','whisper-cli','voxcpm2'] });
    expect(setup.install).toHaveBeenCalledTimes(1);
  } finally { await rm(root,{ recursive:true, force:true }); }
});

test('second startup uses existing files without downloading or installing again', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(),'contentlab-narration-repeat-'));
  try {
    const { writeFile } = await import('node:fs/promises');
    const setup = new SetupService({ toolsDirectory: root, catalog: [item('deepfilternet'),item('whisper-cli'),item('voxcpm2')], download: async ({ destination }) => { await writeFile(destination,'a'); return { status:'installed', path:destination }; } });
    const jobs = await setup.prepareNarration(); await Promise.all(jobs.map(j=>setup.waitFor(j.id)));
    const install = vi.spyOn(setup,'install'); expect(await setup.prepareNarration()).toEqual([]); expect(install).not.toHaveBeenCalled();
  } finally { await rm(root,{recursive:true,force:true}); }
});
