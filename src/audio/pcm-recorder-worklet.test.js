import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import worklet from './pcm-recorder-worklet.js?raw';

function recorder() {
  let Processor;
  const events = [];
  const port = { postMessage: event => events.push(event) };
  runInNewContext(worklet, {
    sampleRate: 48000,
    registerProcessor: (_, constructor) => { Processor = constructor; },
    AudioWorkletProcessor: class { constructor() { this.port = port; } },
  });
  const processor = new Processor();
  const silence = new Float32Array(128);
  return {
    events,
    command: (type, id = 1) => port.onmessage({ data: { type, id } }),
    feed: (count, raw = silence) => {
      for (let i = 0; i < count; i++) processor.process([[silence], raw ? [raw] : []], [[silence]]);
    },
  };
}

test('waits for consecutive raw input before recording, without writing warm-up samples or changing the first audio', () => {
  const r = recorder();
  r.command('start');
  r.feed(50);
  r.feed(3, null);
  r.feed(74);
  expect(r.events).toEqual([]);
  r.feed(1);
  expect(r.events).toEqual([{ type: 'ack', id: 1 }]);
  r.feed(1, new Float32Array(128).fill(0.5));
  r.command('stop', 2);
  const pcm = r.events.find(event => event.type === 'pcm').samples;
  expect(pcm).toHaveLength(256);
  expect([...pcm.slice(0, 4)]).toEqual([0.5, 0, 0.5, 0]);
});

test('reports missing input once per interruption, not digital silence; canceled start does not record', () => {
  const r = recorder();
  r.command('start');
  r.command('cancel-start');
  r.feed(80);
  expect(r.events.some(event => event.type === 'ack')).toBe(false);
  r.command('start', 2);
  r.feed(150);
  r.feed(7, null);
  expect(r.events.filter(event => event.type === 'raw-input-gap')).toHaveLength(0);
  r.feed(30, null);
  r.feed(2);
  r.feed(8, null);
  expect(r.events.filter(event => event.type === 'raw-input-gap')).toHaveLength(2);
});
