import { describe, expect, it } from 'vitest';
import { agruparFontesContinuas, extrasSemFontes } from './fontes-continuas';

const fonte = (texto = 'ULTIMATO · 2019', canto = 'superior-direito', extra = {}) => ({
  tipo: 'caixinha', preset: 'fonte', texto, canto, at: 0, duracao: 2, ...extra,
});
const beat = (id, at, duration, extras, transicao = 'corte') => ({
  id, scene: 'evidencia', at, duration, transicao, extras,
});

describe('fontes contínuas', () => {
  it('agrupa fonte idêntica ao longo de vários cortes secos contíguos', () => {
    const runs = agruparFontesContinuas([
      beat('a', 0, 2, [fonte()]), beat('b', 2, 2, [fonte()]),
      beat('c', 4, 2, [fonte()]), beat('d', 6, 2, [fonte()]),
    ], 30);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ id: 'a', from: 0, len: 240, extra: { texto: 'ULTIMATO · 2019' } });
  });

  it('separa por texto, canto, lacuna ou transição que não é corte', () => {
    const runs = agruparFontesContinuas([
      beat('a', 0, 2, [fonte()]),
      beat('b', 2, 2, [fonte('OS VINGADORES · 2012')]),
      beat('c', 4, 2, [fonte('OS VINGADORES · 2012', 'inferior-direito')]),
      beat('d', 7, 2, [fonte('OS VINGADORES · 2012', 'inferior-direito')]),
      beat('e', 9, 2, [fonte('OS VINGADORES · 2012', 'inferior-direito')], 'fluida'),
    ], 30);
    expect(runs).toHaveLength(5);
  });

  it('limita at/duração ao beat e não extrai nem remove outros extras', () => {
    const like = { tipo: 'caixinha', preset: 'like', at: 0, duracao: 1 };
    const mixed = beat('a', 0, 2, [like, fonte('DUPLA', 'superior-direito', { at: 1.5, duracao: 3 })]);
    const runs = agruparFontesContinuas([mixed], 30);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ from: 45, len: 15 });
    expect(extrasSemFontes(mixed.extras)).toEqual([like]);
    expect(extrasSemFontes([fonte()])).toBeUndefined();
    expect(mixed.extras).toHaveLength(2);
  });

  it('não junta fontes com geometria de borda diferente', () => {
    const runs = agruparFontesContinuas([
      beat('a', 0, 2, [fonte('ULTIMATO · 2019', 'inferior-direito')]),
      beat('b', 2, 2, [fonte('ULTIMATO · 2019', 'inferior-direito', { cobrirBorda: true })]),
    ], 30);
    expect(runs).toHaveLength(2);
  });
});
