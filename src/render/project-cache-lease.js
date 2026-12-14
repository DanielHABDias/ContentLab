import { constants } from 'node:fs';
import { mkdir, open, realpath, rmdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const directoryFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
const fdPath = handle => `/proc/${process.pid}/fd/${handle.fd}`;

function assertPrivate(info) {
  if (info.uid !== process.getuid() || (info.mode & 0o077)) {
    throw new Error('Diretório de cache precisa ser privado');
  }
}

function busy(error) {
  if (error.code !== 'EEXIST') throw error;
  throw Object.assign(new Error('Cache do projeto em uso'), { code: 'PROJECT_BUSY' });
}

export const segmentCacheRoot = dataDirectory => path.resolve(dataDirectory, 'project-segments-v1');

export async function withProjectCacheLease(root, directory, projectId, task, { create = true } = {}) {
  if (process.platform !== 'linux') throw new Error('Reserva confinada de cache indisponível');
  const project = await realpath(directory);
  const key = createHash('sha256').update(JSON.stringify([project, projectId])).digest('hex');
  if (create) await mkdir(root, { mode: 0o700 }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  const parent = await open(root, directoryFlags);
  try {
    assertPrivate(await parent.stat());
    const rootFd = fdPath(parent);
    if (await realpath(rootFd) !== path.resolve(root)) throw new Error('Raiz de cache não canônica');
    const lease = path.join(rootFd, key + '.lease');
    await mkdir(lease, { mode: 0o700 }).catch(busy);
    try {
      const cachePath = path.join(rootFd, key);
      if (create) await mkdir(cachePath, { mode: 0o700 }).catch(error => {
        if (error.code !== 'EEXIST') throw error;
      });
      const cache = await open(cachePath, directoryFlags);
      try {
        assertPrivate(await cache.stat());
        const pinned = fdPath(cache);
        const assertBound = async () => {
          if (await realpath(pinned) !== path.join(path.resolve(root), key)) throw new Error('A pasta de cache mudou');
        };
        await assertBound();
        return await task(pinned, assertBound);
      } finally {
        await cache.close();
      }
    } finally {
      await rmdir(lease);
    }
  } finally {
    await parent.close();
  }
}
