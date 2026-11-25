// @vitest-environment node
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { expect, test } from 'vitest';
const python = process.env.CONTENTLAB_FACE_TEST_PYTHON || path.resolve('.tools/venvs/face-swap/bin/python');
test.skipIf(!existsSync(python))('real offline compositing and FFmpeg pipeline with synthetic media and fixture landmarks (not neural inference)', async () => {
  const result = await promisify(execFile)(python, ['-B', '-I', path.resolve('src/face-swap/test/engine_fixture.py')], { timeout: 60000, maxBuffer: 1024 * 1024 });
  expect(result.stdout).toContain('ENGINE_FIXTURE_OK');
}, 65000);

test.skipIf(!existsSync(python))('neural model contracts, CPU fallback and content guard use a simulated runtime', async () => {
  const result = await promisify(execFile)(python, ['-B', '-I', path.resolve('src/face-swap/test/neural_contract_fixture.py')], { timeout: 30000 });
  expect(result.stdout).toContain('NEURAL_CONTRACT_OK');
}, 35000);


test.skipIf(!existsSync(python))('content analysis evaluates all video samples before deciding and before synthesis', async () => {
  const result = await promisify(execFile)(python, ['-B', '-I', path.resolve('src/face-swap/test/content_rate_fixture.py')], { timeout: 30000, maxBuffer: 1024 * 1024 });
  expect(result.stdout).toContain('CONTENT_RATE_REGRESSION_OK');
}, 35000);
