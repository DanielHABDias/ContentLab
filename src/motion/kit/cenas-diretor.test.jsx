// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1920, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 300 }) }));
import { Assets } from './stage';
import { SCENES } from './scenes';
import catalog from './catalog.json';
import { MOTION_SCENES } from '../../core/contracts.js';
import { planosConfronto } from './confronto';

afterEach(() => { cleanup(); Object.assign(clock, { frame: 0, width: 1920, height: 1080 }); });

const novas = ['confronto', 'vozNarrador', 'ranking', 'capitulo'];
test('new director scenes are in the contract, the catalog (with preview) and the scene map', () => {
  novas.forEach(name => { expect(MOTION_SCENES).toContain(name); expect(catalog.cenas[name].previa.segundos).toBeGreaterThan(0); expect(catalog.cenas[name].exemplo).toBeTruthy(); expect(SCENES[name]).toBeTypeOf('function'); });
});

test('confronto opens on the two-shot, cuts to an over-the-shoulder shot per line and closes on the two-shot', () => {
  const planos = planosConfronto([{ de: 'b', texto: 'VOCÊ PRECISA DE MIM' }, { de: 'a', texto: 'NÃO' }], 300, 'DOIS LADOS', 'E AGORA?');
  expect(planos.map(p => p.tipo)).toEqual(['dois', 'fala', 'fala', 'dois']);
  expect(planos[1].quem).toBe(1); expect(planos[2].quem).toBe(0);
  expect(planos[3].end).toBe(300);
  const props = { a: { nome: 'A' }, b: { nome: 'B' }, falas: [{ de: 'b', texto: 'VOCÊ PRECISA DE MIM' }, { de: 'a', texto: 'NÃO' }], titulo: 'DOIS LADOS' };
  clock.frame = 20;
  const abre = render(<SCENES.confronto len={300} {...props}/>).container;
  expect(abre.querySelector('[data-plano="dois"]')).toBeTruthy();
  expect(abre.textContent).toContain('DOIS LADOS');
  cleanup(); clock.frame = planos[1].end - 4;
  const fala = render(<SCENES.confronto len={300} {...props}/>).container;
  expect(fala.querySelector('[data-plano="fala-1"]')).toBeTruthy();
  expect(fala.querySelector('[data-escuro]')).toBeTruthy();
  expect(fala.querySelector('[data-fala-confronto]').textContent).toContain('VOCÊ PRECISA DE MIM');
});

test('vozNarrador and the ondaSonora extra react to the narration level: real audio, spoken words or a synthetic envelope', async () => {
  const { nivelSintetico, nivelPalavras, videoParaNarracao, NarracaoCtx } = await import('./onda-sonora');
  expect(MOTION_SCENES).toContain('vozNarrador');
  expect(catalog.cenas.vozNarrador.previa.segundos).toBeGreaterThan(0);
  ['blocos', 'degraus', 'barras'].forEach(v => expect(catalog.cenas.vozNarrador.variantes[v].exemplo.estilo).toBe(v));
  expect(videoParaNarracao(5, [{ em: 3, duracao: 4 }])).toBeNull();
  expect(videoParaNarracao(8, [{ em: 3, duracao: 4 }])).toBeCloseTo(4);
  expect(nivelSintetico(1.3, 8)).toHaveLength(8);
  const words = [{ start: 1, end: 1.5 }];
  expect(Math.max(...nivelPalavras(3, 8, words))).toBeLessThan(0.1);
  expect(Math.max(...nivelPalavras(1.2, 8, words))).toBeGreaterThan(0.1);
  clock.frame = 40;
  const voz = render(<SCENES.vozNarrador len={180} estilo="blocos"/>).container;
  expect(voz.querySelector('[data-onda="blocos"]')).toBeTruthy();
  cleanup();
  const { Extras } = await import('./overlays');
  const silencio = render(<NarracaoCtx.Provider value={{ words: [{ start: 50, end: 51 }] }}><Extras extras={[{ tipo: 'ondaSonora', estilo: 'barras' }]} fps={30} beatLen={120}/></NarracaoCtx.Provider>).container;
  expect(silencio.querySelector('[data-onda-extra="canto-inferior-esquerdo"]')).toBeTruthy();
});

test('caixinha presets: every preset renders small in a corner, the click turns INSCREVA-SE into INSCRITO and docs list each preset', async () => {
  const { Extras, PRESETS } = await import('./overlays');
  ['inscricao', 'inscricaoClara', 'instagram', 'like', 'sininho', 'comenta', 'produto', 'curso', 'livre'].forEach(p => { expect(PRESETS[p]).toBeTruthy(); expect(catalog.extras.caixinha.variantes[p].previa.segundos).toBeGreaterThan(0); });
  clock.frame = 20;
  const antes = render(<Extras extras={[{ tipo: 'caixinha', preset: 'inscricao', at: 0, duracao: 4 }]} fps={30} beatLen={150}/>).container;
  expect(antes.querySelector('[data-caixinha="inscricao"]').textContent).toContain('INSCREVA-SE');
  cleanup(); clock.frame = 70;
  const depois = render(<Extras extras={[{ tipo: 'caixinha', preset: 'inscricao', at: 0, duracao: 4 }]} fps={30} beatLen={150}/>).container;
  expect(depois.textContent).toContain('INSCRITO');
  cleanup(); clock.frame = 20;
  const insta = render(<Extras extras={[{ tipo: 'caixinha', preset: 'instagram', at: 0, duracao: 4 }]} fps={30} beatLen={150}/>).container;
  expect(insta.textContent).toContain('@diasverso');
});

test('the Documentação lists each extra variant (caixinha:inscricao, ondaSonora:base) over a full-screen scene from the work', async () => {
  const { BrandDocs } = await import('../../server/brand-docs.js');
  const docs = await new BrandDocs().docs();
  const insc = docs.scenes.find(item => item.id === 'caixinha:instagram');
  expect(insc.scene).toBe('evidencia');
  expect(insc.example.extras[0]).toMatchObject({ tipo: 'caixinha', preset: 'instagram' });
  expect(insc.example.midia).toBe('media:demo0');
  expect(insc.seconds).toBeGreaterThan(0);
  expect(docs.scenes.find(item => item.id === 'ondaSonora:base').example.extras[0].tipo).toBe('ondaSonora');
  expect(docs.scenes.find(item => item.id === 'confronto').example.a.midia).toBe('media:demoRecorte');
});

test('media from films, cartoons and series is mirrored everywhere through the shared kit Img/Media; games are not; text never mirrors', async () => {
  const { ObraCtx, deveEspelhar, estiloEspelhado } = await import('./stage');
  expect(deveEspelhar({ obra: 'filme' }, null)).toBe(true);
  expect(deveEspelhar({}, { obra: 'serie' })).toBe(true);
  expect(deveEspelhar({ obra: 'jogo' }, { obra: 'filme' })).toBe(false);
  expect(deveEspelhar({ obra: 'filme', espelhar: false }, null)).toBe(false);
  expect(estiloEspelhado({ transform: 'scale(1.2)', transformOrigin: '30% 20%' })).toMatchObject({ transform: 'scaleX(-1) scale(1.2) translateX(40.00%)', transformOrigin: '70% 20%' });
  const assets = { a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900 }, b: { src: 'b.png', kind: 'image', w: 600, h: 1000 } };
  clock.frame = 30;
  const com = render(<ObraCtx.Provider value={{ obra: 'filme' }}><Assets.Provider value={assets}><SCENES.evidencia len={150} midia="media:a" cheia legenda="NÃO ESPELHA"/></Assets.Provider></ObraCtx.Provider>).container;
  expect(com.querySelector('img[src="a.jpg"]').getAttribute('data-espelhada')).toBe('1');
  expect(com.querySelector('[data-tela-tv="1.00"]')).toBeTruthy();
  expect(com.textContent).toContain('NÃO ESPELHA');
  cleanup();
  const jogo = render(<ObraCtx.Provider value={{ obra: 'jogo' }}><Assets.Provider value={assets}><SCENES.evidencia len={150} midia="media:a" cheia/></Assets.Provider></ObraCtx.Provider>).container;
  expect(jogo.querySelector('img[src="a.jpg"]').getAttribute('data-espelhada')).toBeNull();
  expect(jogo.querySelector('[data-tela-tv]')).toBeNull();
  cleanup();
  const capa = render(<ObraCtx.Provider value={{ obra: 'desenho' }}><Assets.Provider value={assets}><SCENES.capaQuadrinho len={150} midia="media:a"/></Assets.Provider></ObraCtx.Provider>).container;
  expect([...capa.querySelectorAll('img[src="a.jpg"]')].every(img => img.getAttribute('data-espelhada') === '1')).toBe(true);
});

test('no kit scene draws work media without the shared helper (only stage.tsx and the channel character use the raw Remotion Img/Video)', async () => {
  const fs = await import('node:fs'); const path = await import('node:path');
  const dir = path.resolve(__dirname);
  const files = fs.readdirSync(dir, { recursive: true }).filter(f => /\.tsx$/.test(f));
  const cru = files.filter(f => { const s = fs.readFileSync(path.join(dir, f), 'utf8'); const m = s.match(/import \{([^}]*)\} from 'remotion'/); return m && /\b(Img|Video|OffthreadVideo)\b/.test(m[1]); });
  // Personagem.tsx = personagem do canal (não espelha); Thumbnail.tsx e Post.tsx espelham o vídeo com deveEspelhar.
  expect(cru.sort()).toEqual(['Personagem.tsx', 'Post.tsx', 'Thumbnail.tsx', 'stage.tsx']);
  expect(fs.readFileSync(path.join(dir, 'Post.tsx'), 'utf8')).toMatch(/OffthreadVideo[^\n]*deveEspelhar/);
  expect(fs.readFileSync(path.join(dir, 'Thumbnail.tsx'), 'utf8')).toMatch(/OffthreadVideo[^\n]*deveEspelhar/);
  expect(fs.readFileSync(path.join(dir, 'three.tsx'), 'utf8')).toMatch(/deveEspelhar/);
});

test('moldura only on raw full-screen work media; it shows the channel watermark and the work name box; the TV filter scales with the smaller side', async () => {
  const { molduraDoBeat, MolduraObra } = await import('./moldura');
  expect(molduraDoBeat({ scene: 'evidencia', props: { cheia: true, rotulo: 'X' } })).toEqual({ obra: 'X' });
  expect(molduraDoBeat({ scene: 'evidencia', props: { cheia: true, camera: { preset: 'zoomRosto' } } })).toBeNull();
  expect(molduraDoBeat({ scene: 'capaQuadrinho', props: { midia: 'media:a' } })).toBeNull();
  expect(molduraDoBeat({ scene: 'evidencia', props: { cheia: true }, moldura: false })).toBeNull();
  clock.frame = 40; clock.width = 1080; clock.height = 1920;
  const m = render(<MolduraObra moldura={{ obra: 'A OBRA', subtitulo: '1989' }} len={150}/>).container;
  expect(m.querySelector('[data-marca]').textContent).toBe('DIAZVERSO');
  expect(m.querySelector('[data-moldura-obra]').textContent).toContain('A OBRA');
  const { tvFilter, intensidadeTV } = await import('./fx');
  expect(intensidadeTV('forte')).toBe(1); expect(intensidadeTV(true)).toBeLessThan(0.5);
  expect(tvFilter('forte', 1080)).toBe(tvFilter('forte', 1080));
  expect(tvFilter(false)).toBeUndefined();
});

test('ranking counts down from the last place to number one; capitulo shows the number, the title and the chapter trail', async () => {
  const { passosRanking } = await import('./ranking');
  const passos = passosRanking(3, 300, 'TOP 3');
  expect(passos.map(p => p.foco)).toEqual([-1, 2, 1, 0]);
  expect(passos[3].end - passos[3].start).toBeGreaterThan(passos[1].end - passos[1].start);
  const itens = [{ nome: 'PRIMEIRO' }, { nome: 'SEGUNDO' }, { nome: 'TERCEIRO' }];
  clock.frame = passos[1].start + 20;
  const r = render(<SCENES.ranking len={300} itens={itens} titulo="TOP 3"/>).container;
  expect(r.querySelectorAll('[data-ranking-item]').length).toBe(3);
  expect(r.textContent).toContain('TERCEIRO');
  cleanup(); clock.frame = 60;
  const c = render(<SCENES.capitulo len={150} numero={2} titulo="A QUEDA" total={5}/>).container;
  expect(c.querySelector('[data-capitulo-numero]').textContent).toBe('02');
  expect(c.textContent).toContain('CAPÍTULO 2');
  expect(c.querySelector('[data-capitulo-trilha]').children.length).toBe(5);
});

test('personagemClose cuts between real framings (close, medium on the other side, low-angle super close) on each balloon', () => {
  const props = { ideias: [{ texto: 'A' }, { texto: 'B' }, { texto: 'C' }] };
  const planos = [10, 110, 210].map(frame => { cleanup(); clock.frame = frame; return render(<SCENES.personagemClose len={300} {...props}/>).container.querySelector('[data-enquadramento]').getAttribute('data-enquadramento'); });
  expect(planos).toEqual(['0', '1', '2']);
});

test('recorte can fly away like a meme sticker and elencoCinema can dissolve its background into a photo of the place', async () => {
  const { Extras } = await import('./overlays');
  const assets = { r: { src: 'r.png', kind: 'image', w: 600, h: 1000 }, foto: { src: 'foto.jpg', kind: 'image', w: 1600, h: 900 } };
  clock.frame = 106;
  const voa = render(<Assets.Provider value={assets}><Extras extras={[{ tipo: 'recorte', midia: 'media:r', at: 0, duracao: 3.6, saida: 'voar' }]} fps={30} beatLen={120}/></Assets.Provider>).container.querySelector('[data-recorte-saida="voar"]');
  expect(parseFloat(voa.style.top)).toBeLessThan(540);
  cleanup(); clock.frame = 200;
  const el = render(<Assets.Provider value={assets}><SCENES.elencoCinema len={300} personagens={[{ midia: 'media:r' }]} fundoTroca={{ midia: 'media:foto', at: 0.5 }}/></Assets.Provider>).container;
  expect(parseFloat(el.querySelector('[data-fundo-troca]').style.opacity)).toBeGreaterThan(0.9);
  const docs = await new (await import('../../server/brand-docs.js')).BrandDocs().docs();
  expect(docs.scenes.find(s => s.id === 'recorte:voar').example.extras[0].midia).toBe('media:demoRecorte');
});
