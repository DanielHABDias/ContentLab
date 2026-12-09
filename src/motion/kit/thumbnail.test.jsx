// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
vi.mock('remotion', async original => ({ ...await original(), Img: props => <img {...props}/>, OffthreadVideo: ({ src, style }) => <video src={src} style={style}/>, delayRender: () => 1, continueRender: () => {}, useCurrentFrame: () => 0, useVideoConfig: () => ({ width: 1280, height: 720, fps: 30, durationInFrames: 1 }) }));
import { Thumbnail } from './Thumbnail';

Object.defineProperty(document, 'fonts', { value: new Set([{ family: 'Anton', status: 'loaded' }, { family: 'Teko', weight: '400 700', status: 'loaded' }]), configurable: true });
afterEach(cleanup);
const assets = { a: { src: 'a.jpg', kind: 'image', w: 1600, h: 900 } };
const base = { assets, midia: 'media:a', texto: 'ELE VOLTOU' };

test('luz do recorte usa o alpha do PNG, sem aplicar a luz ao fundo ou ao texto', () => {
  const { container } = render(<Thumbnail {...base} assets={{ a: { src: '/api/photo', kind: 'image', format: 'png' } }} layout="palavra" zoom={1} subjectLighting={{ exposure: 1.08, key: .7, fill: .35, rim: .55, softness: .3 }}/>);
  const light = container.querySelector('[data-testid="cutout-light"]');
  expect(light.style.maskImage).toContain('/api/photo');
  expect(light.style.maskSize).toBe('contain');
  expect(light.style.mixBlendMode).toBe('soft-light');
  expect(light.textContent).toBe('');
  expect(light.parentElement.querySelector('img').style.filter).toContain('brightness(1.08)');
});

test('sem grade o DOM não tem filtro nem vinheta, em todos os layouts', () => {
  for (const layout of ['lado', 'centro', 'palavra', 'hq']) {
    const { container, unmount } = render(<Thumbnail {...base} layout={layout} fundo={layout === 'lado' ? 'cena' : 'preto'} />);
    expect(container.innerHTML, layout).not.toContain('url(#');
    expect(container.querySelector('svg filter'), layout).toBeNull();
    unmount();
  }
});

test('grade neutra equivale a sem grade', () => {
  const { container } = render(<Thumbnail {...base} layout="palavra" grade={{ preset: 'nenhum' }} />);
  expect(container.innerHTML).not.toContain('url(#');
});

test('com grade há filtro SVG referenciado por id único e vinheta', () => {
  const { container } = render(<Thumbnail {...base} layout="palavra" grade={{ preset: 'cinema' }} />);
  const filtro = container.querySelector('filter');
  expect(filtro).toBeTruthy();
  expect(filtro.querySelector('feConvolveMatrix')).toBeTruthy();
  expect(filtro.querySelectorAll('feComponentTransfer > *').length).toBe(3);
  expect(container.querySelector('[data-testid="thumb-grade"]').getAttribute('style')).toMatch(new RegExp(`url\\("?#${filtro.id}"?\\)`));
  expect(container.querySelector('[data-testid="thumb-vinheta"]')).toBeTruthy();
  const outra = render(<Thumbnail {...base} layout="palavra" grade={{ preset: 'cinema' }} />).container.querySelector('filter');
  expect(outra.id).not.toBe(filtro.id);
});

test('layout hq mostra as duas caixas com o texto e a grade só na mídia', () => {
  const { container } = render(<Thumbnail {...base} texto="*ELE* VOLTOU" pergunta="E AGORA?" layout="hq" grade={{ preset: 'cinema' }} />);
  expect(container.querySelector('[data-testid="hq-afirmacao"]').textContent).toBe('ELE VOLTOU');
  expect(container.querySelector('[data-testid="hq-pergunta"]').textContent).toBe('E AGORA?');
  expect(container.querySelector('[data-testid="thumb-grade"] [data-testid="hq-afirmacao"]')).toBeNull();
});

test('hq sem texto e sem pergunta é só a imagem: nenhuma caixa', () => {
  const { container } = render(<Thumbnail {...base} texto="" layout="hq" grade={{ preset: 'cinema' }} />);
  expect(container.querySelector('[data-testid="hq-afirmacao"]')).toBeNull();
  expect(container.querySelector('[data-testid="hq-pergunta"]')).toBeNull();
  expect(container.querySelector('[data-testid="thumb-grade"]')).toBeTruthy();
});

test('hq sem pergunta mostra só a caixa amarela, e hqBoxes move a caixa', () => {
  const { container } = render(<Thumbnail {...base} layout="hq" hqBoxes={{ statement: { x: 100 } }} />);
  const amarela = container.querySelector('[data-testid="hq-afirmacao"]');
  expect(amarela).toBeTruthy();
  expect(container.querySelector('[data-testid="hq-pergunta"]')).toBeNull();
  expect(amarela.style.left).toBe('100px');
  expect(amarela.style.width).toBe('560px');
});

test('textoX desloca a palavra no layout palavra', () => {
  const { container } = render(<Thumbnail {...base} layout="palavra" textoX={.7} />);
  expect(container.innerHTML).toContain('translateX(256px)');
});

test('imagem pronta sem texto é renderizada sem o filtro automático do assunto', () => {
  const { container } = render(<Thumbnail {...base} texto="" layout="hq"/>);
  expect(container.querySelector('img').style.filter).toBe('none');
});

test('HQ posiciona apoio translúcido à esquerda e principal inteira à direita sem duplicar a cena', () => {
  const { container } = render(<Thumbnail {...base} layout="hq" midiaB="media:b" assets={{ ...assets, b: { src: 'b.jpg', kind: 'image' } }}/>);
  const support = container.querySelector('[data-testid="hq-support-scene"]');
  const main = container.querySelector('[data-testid="hq-main-scene"]');
  expect(support.querySelector('img').src).toContain('b.jpg');
  expect(support.style.opacity).toBe('0.55');
  expect(support.style.maskImage).toContain('linear-gradient');
  expect(main.style.left).toBe('42%');
  expect(main.querySelector('img').style.objectFit).toBe('contain');
  expect(container.querySelectorAll('img')).toHaveLength(2);
});

test.each(['palavra', 'cenografico', 'hq'])('reação em %s mostra retrato recortado e espelha para dentro', layout => {
  const personagem = { poses: { assustado: { src: 'nox.png', w: 1024, h: 1536 } } };
  for (const corner of ['esquerda', 'direita']) {
    const { container, unmount } = render(<Thumbnail {...base} layout={layout} personagem={personagem} humor="surpreso" pose="assustado" characterCorner={corner}/>);
    const portrait = container.querySelector('[data-testid="thumbnail-corner-character"]');
    expect(portrait.dataset.corner).toBe(corner);
    expect(portrait.style.overflow).toBe('hidden');
    expect(portrait.style.height).toBe('244.8px');
    expect(portrait.querySelector('img').style.transform).toContain(`scaleX(${corner === 'direita' ? -1 : 1})`);
    unmount();
  }
});

test('mídia ausente não é substituída por ilustração aleatória', () => {
  const { container } = render(<Thumbnail {...base} midia="media:missing" layout="hq"/>);
  expect(container.querySelector('[data-testid="thumbnail-missing-media"]').textContent).toBe('Imagem indisponível');
  expect(container.querySelector('img')).toBeNull();
});

test('HQ reserva espaço para o retrato esquerdo e preserva caixas posicionadas manualmente', () => {
  const personagem = { poses: { assustado: 'nox.png' } };
  const { container, unmount } = render(<Thumbnail {...base} layout="hq" personagem={personagem} humor="surpreso" characterCorner="esquerda"/>);
  expect(container.querySelector('[data-testid="hq-afirmacao"]').style.left).toBe('380px');
  unmount();
  const custom = render(<Thumbnail {...base} layout="hq" personagem={personagem} humor="surpreso" characterCorner="esquerda" hqBoxes={{ statement: { x: 420 } }}/>);
  expect(custom.container.querySelector('[data-testid="hq-afirmacao"]').style.left).toBe('420px');
});
