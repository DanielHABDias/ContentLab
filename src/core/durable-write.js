import { open } from 'node:fs/promises';

/** Write a unique temporary file and fsync the same writable handle before
 * the caller publishes it via rename. Windows FlushFileBuffers requires a
 * writable handle; opening a read-only handle and syncing it yields EPERM.
 * Errors are deliberately propagated on every platform; never publish a
 * partially flushed file. */
export async function writeSyncedTemp(file, data, { openFile = open } = {}) {
  const handle = await openFile(file, 'wx', 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}
