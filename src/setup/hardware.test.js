import { expect, test } from 'vitest';
import { detectHardware, planOmniVoiceRuntime, topApps } from './hardware.js';

const GiB = 1024 ** 3;
const meminfo = (total, available) => `MemTotal: ${total * 1024 * 1024} kB\nMemFree: 1 kB\nMemAvailable: ${available * 1024 * 1024} kB\nSwapTotal: 2097148 kB\n`;
function fakeRun(outputs) {
  return async (command, args) => {
    const key = [command, ...args].join(' ');
    const match = Object.keys(outputs).find(prefix => key.startsWith(prefix));
    if (!match) throw Object.assign(new Error('não encontrado'), { code: 'ENOENT' });
    return { stdout: outputs[match] };
  };
}
const profile = (overrides = {}) => ({ platform: 'linux', arch: 'x64', cpu: { model: 'CPU', threads: 12, flags: ['avx2'] }, memory: { totalBytes: 15.5 * GiB, availableBytes: 13 * GiB, swapBytes: 2 * GiB }, gpus: [], memoryGuard: 'systemd', ...overrides });

test('detecta esta máquina: Ryzen AVX2, RX 580 sem ROCm e limite via systemd', async () => {
  const files = { '/proc/meminfo': meminfo(15.5, 13), '/proc/cpuinfo': 'model name\t: AMD Ryzen 5 5500\nflags\t\t: fpu sse avx avx2 fma\n' };
  const run = fakeRun({ 'systemd-run --version': 'systemd 255', lspci: '01:00.0 VGA compatible controller: Advanced Micro Devices, Inc. [AMD/ATI] Polaris 20 XL [Radeon RX 580 2048SP] (rev ef)\n' });
  const hardware = await detectHardware({ run, read: async file => files[file], platform: 'linux', arch: 'x64' });
  expect(hardware).toMatchObject({ memory: { totalBytes: 15.5 * GiB, availableBytes: 13 * GiB, swapBytes: 2147479552 }, cpu: { flags: ['avx2'] }, memoryGuard: 'systemd', gpus: [{ vendor: 'amd', name: 'Radeon RX 580 2048SP', rocm: false }] });
  expect(planOmniVoiceRuntime(hardware)).toMatchObject({status:'ready',engine:'omnivoice-gguf'});
});
test('protege RAM e usa calibração',()=>{
 expect(planOmniVoiceRuntime(profile({memory:{totalBytes:3*GiB,availableBytes:2*GiB}})).status).toBe('unsupported');
 expect(planOmniVoiceRuntime(profile({memory:{totalBytes:16*GiB,availableBytes:2*GiB}})).status).toBe('needs-free-memory');
 expect(planOmniVoiceRuntime(profile(),{calibration:{realtimeFactor:2}}).estimate.realtimeFactor).toBe(2);
 expect(planOmniVoiceRuntime(profile(),{precision:'BF16'}).requiredBytes).toBe(6*GiB);
 expect(planOmniVoiceRuntime(profile(),{precision:'F32'}).requiredBytes).toBe(8*GiB);
});

test('sugere fechar os programas que mais usam RAM, sem contar o sistema nem o Content Lab', () => {
  const ps = ['2000000 ChatGPT', '1500000 ChatGPT', '2900000 brave', '900000 node', '300000 gnome-shell', '100000 gedit'].join('\n');
  expect(topApps(ps).map(app => app.name)).toEqual(['ChatGPT', 'brave']);
  expect(topApps(ps)[0].bytes).toBe(3500000 * 1024);
  expect(topApps(null)).toEqual([]);
});
