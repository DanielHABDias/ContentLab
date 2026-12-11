import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pcmInfo } from '../src/audio/denoise.js';
import { NoiseProfileStore } from '../src/audio/noise-profile-store.js';

const [source, dataRoot, id] = process.argv.slice(2);
if (!source || !dataRoot || !/^noise_[a-f0-9]{32}$/.test(id || '')) {
  throw new Error('Uso: node scripts/import-audio-lab-noise.mjs <pasta .noise-profiles do lab> <raiz de dados do app> <id do perfil>');
}
const profiles = JSON.parse(await readFile(path.resolve(source, 'index.json'), 'utf8'));
const profile = profiles.find(item => item.id === id);
if (!profile?.device || !profile.settings?.deviceId || profile.speechCheck?.detectedSegments !== 0) {
  throw new Error('Use um perfil de ambiente já validado no laboratório.');
}
const input = path.resolve(source, id + '.wav');
const bytes = await readFile(input);
const hash = createHash('sha256').update(bytes).digest('hex');
if (profile.sha256 !== hash || (await pcmInfo(input)).frames !== 480000) {
  throw new Error('A amostra não corresponde ao perfil validado.');
}
const store = new NoiseProfileStore({ root: path.resolve(dataRoot, 'audio') });
const current = await store.list();
if (current.some(item => item.id === id)) {
  const {file} = await store.file(id);
  if (createHash('sha256').update(await readFile(file)).digest('hex') !== hash) throw new Error('O destino já contém um arquivo diferente; nada sobrescrito.');
  console.log('Perfil já presente e verificado.');
} else {
  await mkdir(store.root, { recursive: true, mode: 0o700 });
  const target = path.join(store.root, id + '.wav');
  await writeFile(target, bytes, { mode: 0o600, flag: 'wx' });
  try { await store.saveIndex([...current, {...profile, migratedFromAudioLab:true}]); }
  catch (error) { await rm(target, {force:true}); throw error; }
  console.log('Perfil importado; o original e as referências de voz foram preservados.');
}
