// @vitest-environment node
import { test, expect, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PublishService } from './service.js';
import { publishYouTube } from './youtube.js';
import { publishFacebook, publishInstagram } from './meta.js';
import { publishTikTok } from './tiktok.js';
import { uncertain } from './errors.js';

const ready = { youtube: { ready: true }, instagram: { ready: true }, facebook: { ready: true }, tiktok: { ready: true, autoPost: false } };
const project = { title: 'P', creative: { packaging: { titleA: 'Título', description: 'Texto YT', tags: 'a, b', meta: { description: 'Meta', tags: '#x' }, tiktok: { description: 'Tok', tags: '' } } } };

async function sandbox(send, extra = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-pub-'));
  const video = path.join(root, 'video.mp4');
  await writeFile(video, 'video');
  let clock = Date.parse('2027-01-10T12:00:00Z');
  const service = new PublishService({ dataDirectory: root, load: async () => ({ project, video, thumbnail: null }), send, status: async () => ready, now: () => clock, ...extra });
  return { root, video, service, advance: ms => { clock += ms; }, done: async () => { await Promise.all([...service.running.values()].map(item => item.done)); }, clean: () => rm(root, { recursive: true, force: true }) };
}

test('só envia o plano aprovado, uma vez, e agenda local no Instagram', async () => {
  const send = { youtube: vi.fn(async () => ({ state: 'scheduled_remote', id: '1', url: 'u' })), instagram: vi.fn(async () => ({ state: 'sent', id: '2' })) };
  const box = await sandbox(send);
  try {
    const request = { path: box.root, platforms: ['youtube', 'instagram'], at: '2027-01-10T15:00:00Z' };
    const plan = await box.service.plan(request);
    expect(plan.problems).toEqual([]);
    expect(plan.items[1]).toMatchObject({ platform: 'instagram', text: 'Meta\n\n#x' });
    await expect(box.service.start({ ...request, planId: plan.planId })).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    await expect(box.service.start({ ...request, at: '2027-01-10T16:00:00Z', planId: plan.planId, userApproved: true })).rejects.toMatchObject({ code: 'PLAN_CHANGED' });
    const both = await Promise.allSettled([1, 2].map(() => box.service.start({ ...request, planId: plan.planId, userApproved: true })));
    expect(both.map(item => item.status)).toEqual(['fulfilled', 'rejected']);
    await box.done();
    expect(send.youtube).toHaveBeenCalledTimes(1);
    expect(send.instagram).not.toHaveBeenCalled();
    box.advance(3 * 3600000 + 1000);
    await box.service.tick(); await box.done(); await box.service.tick(); await box.done();
    expect(send.instagram).toHaveBeenCalledTimes(1);
    expect((await box.service.status()).jobs.map(job => job.state).sort()).toEqual(['scheduled_remote', 'sent']);
  } finally { await box.clean(); }
});

test('agendamento perdido não sai fora de hora; resultado incerto não se repete', async () => {
  const send = { instagram: vi.fn(), facebook: vi.fn(async () => { throw uncertain(new Error('queda')); }) };
  const box = await sandbox(send);
  try {
    for (const request of [{ path: box.root, platforms: ['instagram'], at: '2027-01-10T13:00:00Z' }, { path: box.root, platforms: ['facebook'] }]) {
      const plan = await box.service.plan(request);
      await box.service.start({ ...request, planId: plan.planId, userApproved: true });
    }
    await box.done();
    box.advance(5 * 3600000);
    await box.service.tick();
    expect(send.instagram).not.toHaveBeenCalled();
    expect((await box.service.status()).jobs.map(job => job.state).sort()).toEqual(['missed', 'uncertain']);
    const again = await box.service.plan({ path: box.root, platforms: ['facebook'] });
    expect(again.problems.join()).toMatch(/resultado incerto/);
  } finally { await box.clean(); }
});

const reply = (body, headers = {}, status = 200) => new Response(JSON.stringify(body), { status, headers });
const drain = async options => { if (options?.body?.on) for await (const _ of options.body) { /* consome o arquivo */ } };

test('YouTube agenda como privado com publishAt; Facebook e Instagram enviam o arquivo', async () => {
  const box = await sandbox({});
  try {
    const calls = [];
    const fetcher = vi.fn(async (url, options) => {
      calls.push([String(url), options]);
      await drain(options);
      if (String(url).includes('uploadType=resumable')) return reply({}, { location: 'https://www.googleapis.com/upload/session' });
      if (String(url).endsWith('/session')) return reply({ id: 'abc' });
      if (String(url).includes('fields=status_code')) return reply({ status_code: 'FINISHED' });
      return reply({ video_id: '123', id: '456', success: true });
    });
    const youtube = await publishYouTube({ video: box.video, title: 't', description: 'd', tags: 'a, b', at: '2027-01-11T10:00:00-03:00', privacy: 'public', madeForKids: false, syntheticMedia: true, token: async () => 'tk', fetcher });
    expect(youtube).toMatchObject({ state: 'scheduled_remote', url: 'https://youtu.be/abc' });
    expect(JSON.parse(calls[0][1].body).status).toMatchObject({ privacyStatus: 'private', publishAt: '2027-01-11T13:00:00.000Z', containsSyntheticMedia: true });
    const account = { pageId: '1', pageToken: 'p', igUserId: '2' };
    expect(await publishFacebook({ video: box.video, text: 'x', title: 't', account, fetcher })).toMatchObject({ state: 'sent', id: '123' });
    expect(await publishInstagram({ video: box.video, text: 'x', account, fetcher })).toMatchObject({ state: 'sent' });
    expect(calls.map(([url]) => url)).toEqual(expect.arrayContaining([expect.stringContaining('rupload.facebook.com/video-upload/'), expect.stringContaining('rupload.facebook.com/ig-api-upload/'), expect.stringContaining('/media_publish')]));
    expect(calls.some(([url]) => url.includes('access_token'))).toBe(false);
  } finally { await box.clean(); }
});

test('TikTok automático clica em Publicar uma única vez e marca como incerto sem confirmação', async () => {
  const click = vi.fn();
  const element = { first: () => element, setInputFiles: async () => {}, click, waitFor: async () => {}, isEnabled: async () => true };
  const editor = { first: () => ({ click: async () => {} }) };
  const page = {
    goto: async () => {}, waitForTimeout: async () => {}, url: () => 'https://www.tiktok.com/tiktokstudio/upload',
    keyboard: { press: async () => {}, insertText: async () => {} },
    locator: selector => selector === 'body' ? { locator: inner => inner.includes('file') ? element : editor, getByRole: () => element } : { count: async () => 0 },
    waitForURL: async () => { throw new Error('tempo esgotado'); },
  };
  const open = async () => ({ pages: () => [page], close: async () => {} });
  await expect(publishTikTok({ video: 'v.mp4', text: 't', profile: 'p', autoPost: true, open })).rejects.toMatchObject({ uncertain: true });
  expect(click).toHaveBeenCalledTimes(1);
});
