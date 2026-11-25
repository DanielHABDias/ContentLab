// @vitest-environment node
import { expect, test } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const execute = promisify(execFile);

test('launcher fixture disables telemetry and downloads, preserves checks and falls back to CPU', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'face-python-fixture-'));
  try {
    await mkdir(path.join(root, 'facefusion')); const workspace = path.join(root, 'work'); await mkdir(workspace);
    await writeFile(path.join(root, 'onnxruntime.py'), `
import os
def disable_telemetry_events():
    open(os.path.join(os.path.dirname(__file__), 'telemetry-disabled'), 'w').close()
def get_available_providers():
    return ['CUDAExecutionProvider', 'CPUExecutionProvider']
`);
    await writeFile(path.join(root, 'facefusion/__init__.py'), '');
    await writeFile(path.join(root, 'facefusion/metadata.py'), `def get(key):\n    return '3.9.2'\n`);
    await writeFile(path.join(root, 'facefusion/download.py'), `def conditional_download(*args):\n    raise AssertionError('original must never be called')\ndef open_curl(*args):\n    raise AssertionError('original must never be called')\n`);
    await writeFile(path.join(root, 'facefusion/core.py'), `
import json, os, sys, socket
from facefusion import download
def cli():
    for fn in [download.conditional_download, download.open_curl, lambda: socket.create_connection(('127.0.0.1', 1))]:
        try:
            fn()
            raise AssertionError('network was not blocked')
        except RuntimeError:
            pass
    assert os.path.isfile(os.path.join(os.path.dirname(__file__), '../telemetry-disabled'))
    assert sys.argv[1] == 'headless-run'
    assert '--face-swapper-model' in sys.argv
    config = sys.argv[sys.argv.index('--config-path') + 1]
    assert open(config).read() == ''
    provider = sys.argv[-1]
    with open(os.path.join(os.path.dirname(__file__), '../attempts'), 'a') as handle:
        handle.write(provider + '\\n')
    if provider == 'cuda':
        raise RuntimeError('simulated GPU unavailable')
    output = sys.argv[sys.argv.index('--output-path') + 1]
    with open(output, 'w') as handle:
        handle.write('CPU fixture result')
    sys.exit(0)
`);
    const output = path.join(root, 'result.mp4');
    const result = await execute('python3', [path.resolve('src/face-swap/runner.py'), root, 'synthetic.png', 'synthetic.mp4', output, workspace]);
    expect(result.stdout).toContain('tentando CPU');
    expect(await readFile(path.join(root, 'attempts'), 'utf8')).toBe('cuda\ncpu\n');
    expect(await readFile(output, 'utf8')).toBe('CPU fixture result');
  } finally { await rm(root, { recursive: true, force: true }); }
});
