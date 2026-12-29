import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { promisify } from 'node:util';

import { PROTECTED_PROCESSES } from '../system/apps.js';

const execFileAsync = promisify(execFile);
const GiB = 1024 ** 3;

async function tryRun(run, command, args) {
  try { const { stdout } = await run(command, args, { timeout: 8_000, maxBuffer: 2 * 1024 * 1024 }); return `${stdout}`; } catch { return null; }
}

const defaultRun = async (command, args, options) => { const { stdout } = await execFileAsync(command, args, options); return { stdout }; };

/** Lê o hardware relevante para modelos de IA locais. Nada é instalado ou alterado. */
export async function detectHardware({ run = defaultRun, read = file => readFile(file, 'utf8'), platform = process.platform, arch = process.arch } = {}) {
  const profile = {
    platform, arch,
    cpu: { model: os.cpus()[0]?.model?.trim() || 'desconhecido', threads: typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length, flags: [] },
    memory: { totalBytes: os.totalmem(), availableBytes: os.freemem(), swapBytes: null },
    gpus: [],
    memoryGuard: 'none',
  };
  if (platform === 'linux') {
    const meminfo = await read('/proc/meminfo').catch(() => '');
    const kb = key => { const match = meminfo.match(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm')); return match ? Number(match[1]) * 1024 : null; };
    profile.memory = { totalBytes: kb('MemTotal') ?? profile.memory.totalBytes, availableBytes: kb('MemAvailable') ?? profile.memory.availableBytes, swapBytes: kb('SwapTotal') };
    const cpuinfo = await read('/proc/cpuinfo').catch(() => '');
    const flags = cpuinfo.match(/^flags\s*:\s*(.*)$/m)?.[1].split(/\s+/) || [];
    profile.cpu.flags = ['avx2', 'avx512f', 'avx512_bf16', 'amx_bf16'].filter(flag => flags.includes(flag));
    if (await tryRun(run, 'systemd-run', ['--version'])) profile.memoryGuard = 'systemd';
  }
  if (platform === 'linux' || platform === 'darwin') profile.memory.topApps = topApps(await tryRun(run, 'ps', ['-eo', 'rss=,comm=']));
  const nvidia = await tryRun(run, 'nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits']);
  if (nvidia) {
    const header = await tryRun(run, 'nvidia-smi', []);
    const cuda = header?.match(/CUDA Version:\s*(\d+)\.(\d+)/);
    for (const line of nvidia.trim().split(/\r?\n/).filter(Boolean)) {
      const [name, memory, driver] = line.split(',').map(value => value.trim());
      profile.gpus.push({ vendor: 'nvidia', name, vramBytes: Number(memory) * 1024 * 1024, driver, cuda: cuda ? [Number(cuda[1]), Number(cuda[2])] : null });
    }
  }
  if (platform === 'linux') {
    const rocminfo = await tryRun(run, 'rocminfo', []);
    const architectures = [...new Set(rocminfo?.match(/gfx[0-9a-f]+/g) || [])];
    const lspci = await tryRun(run, 'lspci', []);
    for (const line of (lspci || '').split(/\r?\n/).filter(entry => /VGA|3D|Display/.test(entry) && /AMD|ATI/.test(entry))) {
      profile.gpus.push({ vendor: 'amd', name: [...line.matchAll(/\[([^\]]+)\]/g)].map(match => match[1]).filter(value => !/AMD\/ATI/.test(value)).at(-1) || line.split(': ').at(-1), rocm: architectures.length > 0, architectures });
    }
  }
  if (platform === 'darwin' && arch === 'arm64') profile.gpus.push({ vendor: 'apple', name: 'Apple Silicon (MPS)', unifiedMemory: true });
  return profile;
}

/**
 * Conservative local guard for OmniVoice BF16/F32. VoiceStudio itself chooses CPU/
 * Vulkan etc.; no hard process cap or PyTorch installation is assumed.
 */
export function planOmniVoiceRuntime(profile, {calibration=null,precision='BF16'}={}) {
  const requiredBytes=(precision==='F32'?8:6)*GiB;
  const {totalBytes,availableBytes}=profile.memory;
  const reserve=Math.max(1.5*GiB,totalBytes*0.1);
  const ceiling=Math.max(0,totalBytes-reserve);
  const status=ceiling<requiredBytes?'unsupported':availableBytes<requiredBytes?'needs-free-memory':'ready';
  const reasons=status==='ready'?[]:[`OmniVoice GGUF: reserve inicialmente ${gb(requiredBytes)} de RAM livre; há ${gb(availableBytes)} disponíveis, além do espaço necessário ao sistema.`];
  return {engine:'omnivoice-gguf',mode:'omnivoice',precision,device:'auto',status,requiredBytes,availableBytes,memoryLimitBytes:Math.round(ceiling),memoryGuard:'external',threads:Math.max(1,profile.cpu.threads-2),estimate:{realtimeFactor:calibration?.realtimeFactor??null,source:calibration?'medido':'desconhecido até a primeira geração'},reasons,warnings:['O runtime nativo controla CPU/Vulkan; não há teto rígido imposto pelo Content Lab.']};
}

/** Programas que mais ocupam RAM agora (somando processos de mesmo nome), a partir de `ps`. */
export function topApps(output, limit = 3) {
  if (!output) return [];
  const totals = new Map();
  for (const line of String(output.stdout ?? output).split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(.+)$/);
    if (!match) continue;
    const name = match[2].split('/').pop().trim();
    if (PROTECTED_PROCESSES.test(name)) continue;
    totals.set(name, (totals.get(name) || 0) + Number(match[1]) * 1024);
  }
  return [...totals].map(([name, bytes]) => ({ name, bytes })).filter(app => app.bytes >= 300 * 1024 ** 2).sort((a, b) => b.bytes - a.bytes).slice(0, limit);
}

export function gb(bytes) { return `${(bytes / GiB).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`; }
