import metrics from './scenic-type-metrics.json' with { type: 'json' };

export const SCENIC_FONT = 'Teko';
export const SCENIC_FONTS = { teko: { family: 'Teko', file: 'Teko.ttf', api: 'teko', weight: '400 700' }, 'bebas-neue': { family: 'Bebas Neue', file: 'BebasNeue-Regular.ttf', api: 'bebas-neue', weight: '400' }, saira: { family: 'Saira Extra Condensed', file: 'SairaExtraCondensed-Black.ttf', api: 'saira', weight: '900' } };
export const SCENIC_COLORS = { azul: '#2387EF', vermelho: '#F21B05', amarelo: '#FFAD00', verde: '#65ED00', branco: '#FFFFFF' };

/** Ink bounds at 1000 px, Teko 700 (unmodified OFL font). Glyphs have optical gaps,
 * not advance-width guesses; the same geometry validates the API and draws both previews and PNGs. */
export function scenicTypeLayout(value, options = {}, width = 1280, height = 720) {
  const original = String(value || '').trim().toUpperCase().normalize('NFC');
  const text = options.omitAccents ? original.normalize('NFD').replace(/\p{M}/gu, '') : original;
  const fail = error => ({ text, error, glyphs: [] });
  if (!text || !/^\p{L}[\p{L}\p{M}]*$/u.test(text)) return fail('Use uma única palavra, sem espaços, barras ou pontuação.');
  const letters = [...text];
  const font = options.font ?? 'teko';
  const weight = font === 'teko' ? options.weight ?? 700 : font === 'saira' ? 900 : 400;
  const table = font === 'teko' ? metrics.weights[weight] : metrics.fonts[font];
  if (!table) return fail('Escolha um peso disponível para a fonte.');
  if (letters.some(c => !table.glyphs[c])) return fail('Esta palavra contém uma letra indisponível na fonte. Use outra palavra.');
  const split = options.splitAt ?? (letters.length === 4 ? 2 : 0);
  if (split >= letters.length) return fail('A separação precisa ficar entre duas letras.');
  const gap = split ? (options.gap ?? .18) * width : 0;
  let cursor = 0;
  const glyphs = letters.map((char, index) => {
    const accent = options.compactAccents && table.accents[char];
    const body = accent ? accent.base : char;
    let [left, top, right, bottom] = table.glyphs[body];
    let mark;
    if (accent) {
      const [al, at, ar, ab] = accent.bounds;
      const scale = .4;
      const dx = (left + right) / 2 - (al + ar) * scale / 2;
      const dy = top - 12 - ab * scale;
      left = Math.min(left, al * scale + dx); right = Math.max(right, ar * scale + dx);
      top = Math.min(top, at * scale + dy);
      mark = { bounds: accent.bounds, scale, dx, dy };
    }
    const glyph = { char, body, mark, index, x: cursor - left, top, bottom };
    cursor += right - left + (index < letters.length - 1 ? 16 : 0);
    return glyph;
  });
  const top = Math.min(...glyphs.map(g => g.top));
  const bottom = Math.max(...glyphs.map(g => g.bottom));
  const cap = -table.glyphs.E[1];
  // Keep accents and the Q tail inside the canvas; never strip or crop them.
  const bottomEdge = options.bottom ?? .78;
  const scaleY = Math.min(height * (options.height ?? .67) / cap, height * (bottomEdge - .02) / (bottom - top));
  const scaleX = (width * .97 - gap) / cursor;
  const compression = scaleX / scaleY;
  // Wider native glyph designs need a higher floor to preserve their counters.
  const minCompression = font === 'teko' ? .32 : .4;
  if (compression < minCompression) return { ...fail('A palavra ficou longa demais. Encurte para manter as letras legíveis.'), compression };
  const baseline = height * bottomEdge - bottom * scaleY;
  const left = width * .015;
  return { text, glyphs: glyphs.map(g => ({ ...g, x: left + g.x * scaleX + (split && g.index >= split ? gap : 0) })),
    font, weight, scaleX, scaleY, compression, baseline, top: baseline + top * scaleY, bottom: baseline + bottom * scaleY,
    width: width * .97, left, error: null };
}
