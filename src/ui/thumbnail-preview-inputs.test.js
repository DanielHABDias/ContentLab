import { expect, test } from 'vitest';
import { previewInputs } from './thumbnail-preview-inputs.js';

const project = {
  media: [
    { id: 'goblin', kind: 'image', metadata: { width: 800, height: 1200 }, obra: 'Spider-Man' },
    { id: 'clip', kind: 'video' },
    { id: 'fundo', kind: 'image' },
    { id: 'pose1', kind: 'image', metadata: { width: 620, height: 1000 } },
  ],
  character: { poses: { parado: { arquivos: ['parado-1.png', 'sumido.png'], tons: ['neutro'], especial: true } }, files: { 'parado-1.png': 'pose1', 'sumido.png': 'nao-existe' } },
};

test('recorte PNG preserva o enquadramento do render mesmo com URL da API sem extensão', () => {
  const { assets, inputProps } = previewInputs('/demo', { media: [{ id: 'png', kind: 'image', uri: '/objects/recorte.png' }] }, { layout: 'cenografico', mediaId: 'png', text: 'EGOÍSTA' });
  expect(assets.png.format).toBe('png');
  expect(inputProps.scenicFontUrl).toContain('teko');
});

test('mapeia mídias citadas para URLs da API local e ignora as ausentes', () => {
  const { inputProps, assets } = previewInputs('/demo', project, { label: 'A', text: 'oi', mediaId: 'goblin', mediaIdB: 'clip', backgroundMediaId: 'fundo', foregroundImage: { mediaId: 'inexistente', x: 0, y: 0, width: 10, height: 10 } });
  expect(inputProps.midia).toBe('media:goblin');
  expect(assets.goblin).toEqual({ src: '/api/v1/media/file?path=%2Fdemo&media=goblin', kind: 'image', w: 800, h: 1200, obra: 'Spider-Man' });
  expect(assets.clip).toEqual({ src: '/api/v1/media/file?path=%2Fdemo&media=clip', kind: 'video' });
  expect(assets.fundo.kind).toBe('image');
  expect(assets.inexistente).toBeUndefined();
  expect(inputProps.assets).toBe(assets);
  expect([inputProps.width, inputProps.height]).toEqual([1280, 720]);
});

test('personagem: poses por arquivo com URL, tons e especiais; sem personagem fica vazio', () => {
  const { personagem } = previewInputs('/demo', project, { label: 'A' });
  expect(personagem).toEqual({ poses: { 'parado-1': { src: '/api/v1/media/file?path=%2Fdemo&media=pose1', w: 620, h: 1000, pose: 'parado' } }, tons: { parado: ['neutro'] }, especiais: ['parado'] });
  expect(previewInputs('/demo', { media: [] }, {}).personagem).toEqual({ poses: {}, tons: {} });
});
