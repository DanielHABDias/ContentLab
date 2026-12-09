import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { pngAlfa } from './motion-renderer.js';

const chunk = (tipo, dados = Buffer.alloc(0)) => { const b = Buffer.alloc(12 + dados.length); b.writeUInt32BE(dados.length, 0); b.write(tipo, 4, 'latin1'); dados.copy(b, 8); return b; };
const png = (colorType, extra = []) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = colorType; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', zlib.deflateSync(Buffer.alloc(8))), chunk('IEND')]); };

describe('pngAlfa', () => {
  it('detecta alfa real e trata PNG opaco como sem transparência', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'alfa-'));
    try {
      const w = async (nome, buf) => { const f = path.join(dir, nome); await writeFile(f, buf); return f; };
      expect(await pngAlfa(await w('rgba.png', png(6)))).toBe(true);
      expect(await pngAlfa(await w('ga.png', png(4)))).toBe(true);
      expect(await pngAlfa(await w('trns.png', png(2, [chunk('tRNS', Buffer.from([0, 0, 0, 0, 0, 0]))])))).toBe(true);
      expect(await pngAlfa(await w('rgb.png', png(2)))).toBe(false);
      expect(await pngAlfa(await w('x.jpg', Buffer.from('jpeg')))).toBeUndefined();
      expect(await pngAlfa(path.join(dir, 'nao-existe.png'))).toBeUndefined();
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
