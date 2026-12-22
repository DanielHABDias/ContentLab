import { expect, test } from 'vitest';
import { MOTION_KIT } from './kit-catalog.js';
import { FUNDOS_USO, GRUPOS_CENAS, PARTES, queryKit } from './kit-query.js';
import { SFX_USE } from '../server/brand-docs.js';

const tamanho = valor => JSON.stringify(valor).length;

test('toda cena, fundo e som do catálogo aparece na consulta', () => {
  const agrupadas = Object.values(GRUPOS_CENAS).flat();
  expect([...agrupadas].sort()).toEqual(Object.keys(MOTION_KIT.cenas).sort());
  expect(Object.keys(FUNDOS_USO).sort()).toEqual([...MOTION_KIT.fundos].sort());
  expect(MOTION_KIT.sfx.filter(nome => !SFX_USE[nome])).toEqual([]);
});

test('sem filtro devolve um índice curto com todas as cenas', () => {
  const indice = queryKit(MOTION_KIT);
  expect(Object.values(indice.grupos).flatMap(grupo => Object.keys(grupo))).toHaveLength(Object.keys(MOTION_KIT.cenas).length);
  expect(tamanho(indice)).toBeLessThan(12000);
  expect(tamanho(indice)).toBeLessThan(tamanho(MOTION_KIT) / 8);
});

test('filtra por cena, grupo e parte sem trazer o resto', () => {
  const cena = queryKit(MOTION_KIT, { cenas: ['evidencia'] });
  expect(cena.cenas).toEqual({ evidencia: MOTION_KIT.cenas.evidencia });
  expect(cena.regras).toBeUndefined();
  const grupo = queryKit(MOTION_KIT, { grupo: 'luz' });
  expect(Object.keys(grupo.grupo)).toEqual(GRUPOS_CENAS.luz);
  const partes = queryKit(MOTION_KIT, { partes: PARTES }, SFX_USE);
  expect(partes.regras).toEqual(MOTION_KIT.regras);
  expect(partes.sons.whoosh).toBe(SFX_USE.whoosh);
  expect(partes.humores).toEqual(MOTION_KIT.humores);
  expect(partes.cenas).toBeUndefined();
});

test('completo preserva o catálogo e nome errado explica o que fazer', () => {
  expect(queryKit(MOTION_KIT, { completo: true })).toBe(MOTION_KIT);
  expect(() => queryKit(MOTION_KIT, { cenas: ['naoExiste'] })).toThrow(/naoExiste.*sem filtro/);
});
