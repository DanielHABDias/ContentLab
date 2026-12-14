import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withProjectCacheLease } from './project-cache-lease.js';

test('reserva exclusiva por projeto, liberada mesmo após falha', { skip: process.platform !== 'linux' }, async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'cache-lease-'));
  try {
    const root = path.join(base, 'cache');
    await assert.rejects(withProjectCacheLease(root, base, 'p', async dir => {
      await writeFile(path.join(dir, 'segment'), 'synthetic');
      await assert.rejects(withProjectCacheLease(root, base, 'p', () => assert.fail()), { code: 'PROJECT_BUSY' });
      await withProjectCacheLease(root, base, 'q', () => {});
      throw new Error('synthetic failure');
    }), /synthetic failure/);
    await withProjectCacheLease(root, base, 'p', () => {});
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('recusa links na raiz e no diretório do projeto', { skip: process.platform !== 'linux' }, async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'cache-lease-'));
  try {
    const root = path.join(base, 'cache');
    const outside = path.join(base, 'outside');
    await mkdir(outside);
    await symlink(outside, root);
    await assert.rejects(withProjectCacheLease(root, base, 'p', () => assert.fail()));
    await rm(root);
    await withProjectCacheLease(root, base, 'p', () => {});
    const [key] = await readdir(root);
    await rm(path.join(root, key), { recursive: true });
    await symlink(outside, path.join(root, key));
    await assert.rejects(withProjectCacheLease(root, base, 'p', () => assert.fail()));
    assert.deepEqual(await readdir(outside), []);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
