import { afterEach, expect, test, vi } from 'vitest';
import { QueueShutdown, QUEUE_SHUTDOWN_DELAY_MS, systemPowerOff } from './queue-shutdown.js';
import { WorkScheduler } from './work-scheduler.js';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const controllers = [];
afterEach(() => { for (const item of controllers.splice(0)) item.dispose(); vi.useRealTimers(); });
function fixture(options = {}) {
  vi.useFakeTimers();
  const scheduler = new WorkScheduler();
  const powerOff = vi.fn(async () => {});
  const flush = vi.fn(async () => {});
  const feature = new QueueShutdown({ scheduler, now: Date.now, powerOff, flush, platform: 'linux', ...options });
  controllers.push(feature); return { scheduler, feature, powerOff, flush };
}
async function work(scheduler) { await scheduler.run({ id: 'work', run: async () => ({ status: 'completed' }) }); await vi.advanceTimersByTimeAsync(1000); }

test('starts off, requires actual work, waits five minutes, disarms before requesting once', async () => {
  const { scheduler, feature, powerOff, flush } = fixture();
  await work(scheduler); await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS * 2);
  expect(feature.status().enabled).toBe(false); expect(powerOff).not.toHaveBeenCalled();
  feature.setEnabled(true); await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS * 2);
  expect(feature.status().phase).toBe('waiting'); expect(powerOff).not.toHaveBeenCalled();
  await work(scheduler);
  expect(feature.status().phase).toBe('countdown');
  expect(feature.status().remainingSeconds).toBeGreaterThanOrEqual(299);
  await vi.advanceTimersByTimeAsync((feature.status().remainingSeconds - 1) * 1000);
  expect(powerOff).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(flush).toHaveBeenCalledTimes(1); expect(powerOff).toHaveBeenCalledTimes(1);
  expect(feature.status()).toMatchObject({ enabled: false, phase: 'off', reason: 'Desligamento solicitado ao sistema.' });
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS * 2);
  expect(powerOff).toHaveBeenCalledTimes(1);
});

test('new work resets the entire countdown; secondary work and a paused scheduler also block', async () => {
  let auxiliary = false;
  const { scheduler, feature, powerOff } = fixture({ isBusy: () => auxiliary });
  feature.setEnabled(true); await work(scheduler);
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS - 5000);
  const hold = deferred();
  const next = scheduler.run({ id: 'new', run: () => hold.promise });
  expect(feature.status().phase).toBe('working');
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS); expect(powerOff).not.toHaveBeenCalled();
  auxiliary = true; hold.resolve(); await next; await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS);
  expect(powerOff).not.toHaveBeenCalled(); expect(feature.status().phase).toBe('working');
  auxiliary = false; scheduler.pause(); await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS);
  expect(powerOff).not.toHaveBeenCalled();
  scheduler.resume(); await vi.advanceTimersByTimeAsync(1000);
  expect(feature.status()).toMatchObject({ phase: 'countdown', remainingSeconds: expect.any(Number) });
  expect(feature.status().remainingSeconds).toBeGreaterThanOrEqual(299);
  feature.setEnabled(false); await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS * 2);
  expect(powerOff).not.toHaveBeenCalled();
});

test('a failed or cancelled job disarms, including cancelling before it starts', async () => {
  const { scheduler, feature, powerOff } = fixture();
  feature.setEnabled(true);
  await expect(scheduler.run({ id: 'fail', run: async () => { throw Error('failure'); } })).rejects.toThrow('failure');
  expect(feature.status()).toMatchObject({ enabled: false, reason: expect.stringContaining('falhou') });
  feature.setEnabled(true);
  scheduler.pause(); const controller = new AbortController();
  const pending = scheduler.run({ id: 'cancel', signal: controller.signal, run: vi.fn() }); controller.abort();
  await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
  scheduler.resume(); expect(feature.status().enabled).toBe(false);
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS * 2); expect(powerOff).not.toHaveBeenCalled();
});

test('a render reporting failed/cancelled without throwing disarms', async () => {
  const { scheduler, feature, powerOff } = fixture();
  for (const status of ['failed', 'cancelled']) {
    feature.setEnabled(true);
    await scheduler.run({ id: 'render', run: async () => ({ status }) });
    expect(feature.status().enabled).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
  }
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS); expect(powerOff).not.toHaveBeenCalled();
});

test('new job during final persistence invalidates request, and open local request delays it', async () => {
  const hold = deferred(); let requestBusy = true;
  const flush = vi.fn().mockImplementationOnce(() => hold.promise).mockResolvedValue(undefined);
  const { scheduler, feature, powerOff } = fixture({ flush, requestBusy: () => requestBusy });
  feature.setEnabled(true); await work(scheduler);
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS); expect(flush).not.toHaveBeenCalled();
  requestBusy = false; await vi.advanceTimersByTimeAsync(1000); expect(flush).toHaveBeenCalledTimes(1);
  await scheduler.run({ id: 'new', run: async () => {} }); hold.resolve(); await vi.advanceTimersByTimeAsync(1000);
  expect(powerOff).not.toHaveBeenCalled(); expect(feature.status().remainingSeconds).toBeGreaterThanOrEqual(299);
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS); expect(powerOff).toHaveBeenCalledTimes(1);
});

test('closing/restarting cancels; flush or permission failure leaves the PC on', async () => {
  const failingFlush = vi.fn(async () => { throw Error('saving failed'); });
  const saved = fixture({ flush: failingFlush }); saved.feature.setEnabled(true); await work(saved.scheduler);
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS);
  expect(saved.powerOff).not.toHaveBeenCalled(); expect(saved.feature.status()).toMatchObject({ enabled: false, reason: expect.stringContaining('saving failed') });
  const denied = vi.fn(async () => { throw Error('access denied'); });
  const other = fixture({ powerOff: denied }); other.feature.setEnabled(true); await work(other.scheduler);
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS);
  expect(denied).toHaveBeenCalledTimes(1); expect(other.feature.status()).toMatchObject({ enabled: false, reason: expect.stringContaining('access denied') });
  other.feature.setEnabled(true); await work(other.scheduler); other.feature.dispose();
  await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS); expect(denied).toHaveBeenCalledTimes(1);
  expect(fixture().feature.status().enabled).toBe(false);
});

test('normal shutdown commands contain no forced shutdown, shell or elevation; unsupported platforms throw', async () => {
  const run = vi.fn(async () => {});
  await systemPowerOff({ platform: 'win32', run });
  expect(run.mock.calls[0].slice(0, 2)).toEqual(['C:\\Windows\\System32\\shutdown.exe', ['/s', '/t', '0']]);
  await systemPowerOff({ platform: 'linux', run });
  expect(run.mock.calls[1].slice(0, 2)).toEqual(['/usr/bin/systemctl', ['--no-ask-password', '--check-inhibitors=yes', 'poweroff']]);
  expect(() => systemPowerOff({ platform: 'darwin', run })).toThrow(/indisponível/);
  expect(run).toHaveBeenCalledTimes(2);
});


test('arm during an existing running job, then cancel the active work before it settles', async () => {
  const { scheduler, feature, powerOff } = fixture();
  const hold = deferred(); const controller = new AbortController();
  const existing = scheduler.run({ id: 'existing', signal: controller.signal, run: () => hold.promise });
  await vi.advanceTimersByTimeAsync(1000); feature.setEnabled(true);
  expect(feature.status().phase).toBe('working');
  controller.abort(); hold.resolve(); await existing; await vi.advanceTimersByTimeAsync(QUEUE_SHUTDOWN_DELAY_MS);
  expect(feature.status().enabled).toBe(false); expect(powerOff).not.toHaveBeenCalled();
});
