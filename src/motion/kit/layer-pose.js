/** Coordenadas relativas ao quadro e movimento relativo à duração de uma camada. */
export function layerPose(item, frame, len, fps) {
  const end = item.destino ?? item;
  const t = Math.max(0, Math.min(1, frame / Math.max(1, len - 1)));
  const k = item.destino?.curva === 'linear' ? t : t * t * (3 - 2 * t);
  const mix = (a, b) => a + (b - a) * k;
  const exitFrames = Math.max(1, Math.min(len / 2, fps * 0.3));
  const visibility = item.saida ? Math.min(1, Math.max(0, (len - 1 - frame) / exitFrames)) : 1;
  return {
    x: mix(item.x, end.x), y: mix(item.y, end.y),
    giro: mix(item.giro ?? 0, end.giro ?? item.giro ?? 0),
    escala: mix(1, end.escala ?? 1) * (item.saida === 'encolher' ? visibility : 1),
    visibility,
  };
}
