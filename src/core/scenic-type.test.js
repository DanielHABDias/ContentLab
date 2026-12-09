import { expect, test } from 'vitest';
import { scenicTypeLayout } from './scenic-type.js';
import { thumbnailProps, thumbnailVariantSchema } from './thumbnail.js';
import { checkThumbText } from '../server/production-operations.js';

test('preferência sem acentos conserva a palavra e omite apenas as marcas', () => {
  const options = { font: 'saira', omitAccents: true, height: .72, bottom: .8 };
  expect(scenicTypeLayout('CULPADO', options).error).toBeNull();
  const fit = scenicTypeLayout('EGOÍSTA', options);
  expect(fit.text).toBe('EGOISTA'); expect(fit.error).toBeNull();
  expect(scenicTypeLayout('EGOI\u0301STA', options).text).toBe('EGOISTA');
  expect(() => checkThumbText({ layout: 'cenografico', text: 'EGOÍSTA', scenicType: options })).not.toThrow();
});

test('outra família de fonte e acento compacto aumentam as letras sem cortar o Í', () => {
  const options = { font: 'saira', height: .72, bottom: .8, compactAccents: true, splitAt: 3, gap: .24, colorUntil: .63, glow: .28, shadow: true };
  const old = scenicTypeLayout('EGOÍSTA', { splitAt: 3, gap: .24 });
  const next = scenicTypeLayout('EGOÍSTA', options);
  expect(next.error).toBeNull(); expect(next.font).toBe('saira');
  expect(next.glyphs[3]).toMatchObject({ char: 'Í', body: 'I', mark: { scale: .4 } });
  expect(next.top).toBeGreaterThanOrEqual(720 * .019);
  expect(next.bottom).toBeLessThanOrEqual(720 * .801);
  expect(next.bottom - next.top).toBeGreaterThan(old.bottom - old.top);
  const recipe = thumbnailVariantSchema.parse({ label: 'B', layout: 'cenografico', text: 'EGOÍSTA', scenicType: options });
  expect(thumbnailProps(recipe).scenicType).toEqual(options);
  expect(scenicTypeLayout('PARALELEPÍPEDO', { ...options, splitAt: 0 }).error).toMatch(/longa demais/);
  expect(scenicTypeLayout('ENLOUQUECEU', { ...options, splitAt: 0 }).error).toBeNull();
});

test.each(['BIZARRO', 'COVARDIA', 'ENLOUQUECEU', 'ACABOU', 'ESTRANHO', 'GUERRA', 'EGOÍSTA'])('%s cabe sem cortar tinta ou acentos em qualquer resolução', text => {
  for (const [w, h] of [[1280, 720], [1920, 1080], [320, 180], [160, 90]]) {
    const fit = scenicTypeLayout(text, {}, w, h);
    expect(fit.error).toBeNull(); expect(fit.compression).toBeGreaterThanOrEqual(.32);
    expect(fit.top).toBeGreaterThanOrEqual(h * .019); expect(fit.bottom).toBeLessThanOrEqual(h * .781);
    expect(fit.glyphs.map(g => g.char).join('')).toBe(text);
  }
});

test('geometria usa largura dos glifos, normaliza acento e rejeita excesso sem truncar', () => {
  expect(scenicTypeLayout('III').compression).toBeGreaterThan(scenicTypeLayout('WWW').compression);
  expect(scenicTypeLayout('egoi\u0301sta').text).toBe('EGOÍSTA');
  for (const text of ['PARALELEPÍPEDO', 'DUAS PALAVRAS', 'FOI/ELE', 'BIZARRO!']) {
    expect(scenicTypeLayout(text).error).toBeTruthy();
    expect(() => checkThumbText({ layout: 'cenografico', text })).toThrow();
  }
});

test('separação 2+2 mantém todas as letras; receita sobrevive à validação e ao mapeamento', () => {
  const recipe = thumbnailVariantSchema.parse({ label: 'B', layout: 'cenografico', text: 'EGOÍSTA', scenicType: { splitAt: 3, gap: .18 } });
  expect(thumbnailProps(recipe)).toMatchObject({ layout: 'cenografico', texto: 'EGOÍSTA', scenicType: recipe.scenicType });
  const fit = scenicTypeLayout('NOJO');
  expect(fit.glyphs[2].x - fit.glyphs[1].x).toBeGreaterThan(1280 * .18);
  expect(() => checkThumbText(recipe)).not.toThrow();
  expect(() => checkThumbText({ ...recipe, foregroundText: { text: 'OUTRA' } })).toThrow();
});
