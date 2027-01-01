// O TikTok não libera a API para uso pessoal: o envio é pela tela do TikTok Studio, num perfil próprio do navegador.
// Abordagem e seletores inspirados em dreammis/social-auto-upload (MIT). Aqui o botão Publicar é clicado no máximo uma vez.
import { mkdir } from 'node:fs/promises';
import { publishError, uncertain } from './errors.js';

const UPLOAD = 'https://www.tiktok.com/tiktokstudio/upload?lang=en';
const DONE = /tiktokstudio\/content/;

export async function openProfile(profile) {
  const { chromium } = await import('playwright-core');
  await mkdir(profile, { recursive: true });
  let last;
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launchPersistentContext(profile, { channel, headless: false, viewport: null }); }
    catch (error) { last = error; }
  }
  throw publishError('BROWSER_MISSING', `Não abri o navegador para o TikTok (instale o Google Chrome): ${String(last.message).split('\n')[0]}`);
}

/** Abre a tela de login e espera a pessoa entrar. */
export async function loginTikTok(profile, { open = openProfile, timeout = 10 * 60000 } = {}) {
  const context = await open(profile);
  try {
    const page = context.pages()[0] ?? await context.newPage();
    await page.goto('https://www.tiktok.com/login?lang=en');
    await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout });
    await page.waitForTimeout(3000);
    return { loggedIn: true };
  } finally { await context.close(); }
}

export async function publishTikTok({ video, text, profile, autoPost, signal, progress = () => {}, open = openProfile, waitClickMs = 30 * 60000 }) {
  const context = await open(profile);
  const abort = () => { void context.close().catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  let clicked = false;
  try {
    const page = context.pages()[0] ?? await context.newPage();
    await page.goto(UPLOAD);
    await page.waitForTimeout(3000);
    if (page.url().includes('/login')) throw publishError('TIKTOK_LOGIN', 'A sessão do TikTok expirou: rode node scripts/publish-setup.mjs tiktok.');
    const root = await page.locator('iframe[data-tt="Upload_index_iframe"]').count() ? page.frameLocator('iframe[data-tt="Upload_index_iframe"]') : page.locator('body');
    await root.locator('input[type="file"]').first().setInputFiles(video, { timeout: 60000 });
    const editor = root.locator('div.public-DraftEditor-content, [contenteditable="true"]').first();
    await editor.click({ timeout: 5 * 60000 });
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Delete');
    await page.keyboard.insertText(text);
    await page.keyboard.press('Escape');
    const button = root.getByRole('button', { name: /^post$/i }).first();
    await button.waitFor({ timeout: 60000 });
    if (!autoPost) {
      progress({ phase: 'Confira a janela do TikTok e clique em Publicar (Post)' });
      await page.waitForURL(DONE, { timeout: waitClickMs }).catch(() => {
        throw uncertain(publishError('TIKTOK_UNCONFIRMED', 'Não vi a publicação ser concluída. Confira o TikTok Studio antes de tentar de novo.'));
      });
      return { state: 'sent', id: null, url: null };
    }
    for (let attempt = 0; !(await button.isEnabled()); attempt++) {
      if (attempt > 300) throw publishError('TIKTOK_TIMEOUT', 'O TikTok não terminou de receber o vídeo; nada foi publicado.');
      await page.waitForTimeout(2000);
    }
    clicked = true;
    await button.click();
    await page.waitForURL(DONE, { timeout: 60000 });
    return { state: 'sent', id: null, url: null };
  } catch (error) {
    throw clicked ? uncertain(error) : error;
  } finally {
    signal?.removeEventListener('abort', abort);
    await context.close().catch(() => {});
  }
}
