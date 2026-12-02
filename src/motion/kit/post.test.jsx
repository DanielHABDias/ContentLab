// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
const clock = vi.hoisted(() => ({ frame: 0, width: 1080, height: 1080 }));
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => clock.frame, useVideoConfig: () => ({ width: clock.width, height: clock.height, fps: 30, durationInFrames: 1 }) }));
import { Post, POST_CARDS, fitBox } from './Post';
import catalog from './catalog.json';
import { BrandDocs } from '../../server/brand-docs.js';
import { POST_CARDS as CONTRACT_CARDS } from '../../core/post.js';

Object.defineProperty(document, 'fonts', { value: new Set([{ family: 'Anton', status: 'loaded' }]), configurable: true });
afterEach(cleanup);
const assets = { a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900, obra: 'filme' }, b: { src: 'b.jpg', kind: 'image', w: 1000, h: 1000 } };
const personagem = { poses: { parado: { src: 'p.png', w: 460, h: 640, pose: 'parado' } } };

test('todos os cards do kit renderizam o texto e a imagem; o título não leva caixa e o neon é de uma cor', () => {
  expect([...POST_CARDS].sort()).toEqual([...CONTRACT_CARDS].sort());
  for (const card of POST_CARDS) {
    const { container, unmount } = render(<Post card={card} assets={assets} personagem={personagem} titulo="O *GANCHO* FORTE" texto="Frase *de* apoio" itens={['Um', 'Dois']} midia="media:a" numero={2} total={4} letra="B" tom="vermelho" fundo="solido" chamada="COMENTA" />);
    expect(container.textContent, card).toMatch(/GANCHO|Frase|apoio|Um/);
    if (!['lista', 'citacao'].includes(card)) expect(container.querySelector('img'), card).toBeTruthy();
    const neon = [...container.querySelectorAll('span')].filter(node => /text-shadow/.test(node.getAttribute('style') || '') && /255, ?59, ?78|#FF3B4E/i.test(node.getAttribute('style') || ''));
    if (!['quiz-opcao', 'enquete-opcao', 'quiz-gabarito'].includes(card)) expect(neon.length, card).toBeGreaterThan(0);
    unmount();
  }
});

test('mídia de obra de filme sai espelhada e a opção limpa do YouTube mostra só imagem e letra', () => {
  const { container } = render(<Post card="quiz-opcao" assets={assets} midia="media:a" letra="C" limpo texto="NÃO APARECE" />);
  expect(container.textContent).toContain('C'); expect(container.textContent).not.toContain('NÃO APARECE');
  expect(container.querySelector('img').getAttribute('data-espelhada')).toBe('1');
});

test('seta ARRASTA e N/total só quando há próximo card; sem personagem não há figura', () => {
  const first = render(<Post card="conteudo" assets={assets} titulo="A" texto="B" numero={1} total={3} />).container;
  expect(first.textContent).toContain('ARRASTA'); expect(first.textContent).toContain('1/3'); expect(first.querySelector('img')).toBeNull();
  cleanup();
  expect(render(<Post card="conteudo" assets={assets} titulo="A" texto="B" numero={3} total={3} />).container.textContent).not.toContain('ARRASTA');
});

test('fitBox reduz a fonte até o texto caber na caixa', () => {
  expect(fitBox('CURTO', 900, 300, 200)).toBe(200);
  expect(fitBox('UM TEXTO BEM MAIS LONGO QUE PRECISA CABER EM POUCAS LINHAS', 900, 200, 200)).toBeLessThan(120);
});

test('catálogo e Documentação listam cada card de post com exemplo e prévia', async () => {
  expect(Object.keys(catalog.posts.cards).sort()).toEqual([...POST_CARDS].sort());
  for (const [name, card] of Object.entries(catalog.posts.cards)) { expect(card.exemplo.card, name).toBe(name); expect(card.previa, name).toBeTruthy(); }
  expect(catalog.posts.composicao).toBe('KitPost');
  const docs = await new BrandDocs().docs();
  expect(docs.posts.map(item => item.id).sort()).toEqual([...POST_CARDS].sort());
  expect(docs.posts.find(item => item.id === 'capa').example.midia).toMatch(/^media:demo/);
  expect(docs.postRules.length).toBeGreaterThan(3);
  expect(Object.keys(catalog.cenas)).not.toContain('capa');
});
