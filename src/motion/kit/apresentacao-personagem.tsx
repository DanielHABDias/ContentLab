import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, random, useCurrentFrame } from 'remotion';
import { C, Flash, TextoBrilho, VinhetaCinema, anticipate, ease, pop, shake } from './fx';
import { Background, BackgroundLayer, Base, Bg, color, fit, useAsset, useStage } from './stage';

type Lado = 'esquerda' | 'direita' | 'centro';
export type AtoPersonagem = { personagem: string; titulo: string; descricao?: string; subtitulo?: string; tom?: string; luz?: string; lado?: Lado };
type AtoPronto = AtoPersonagem & { tom: string; luz: string; lado: Lado };
type Props = Base & {
  atos?: AtoPersonagem[];
  /** Compatibilidade: um ato só declarado no topo. */
  personagem?: string; titulo?: string; descricao?: string; subtitulo?: string; tom?: string; luz?: string; lado?: Lado;
  fundo?: Bg; vinheta?: number; sombraBaixo?: number; troca?: 'cortina' | 'fade'; flash?: boolean;
};

const TONS = ['azul', 'vermelho', 'roxo'];
const LUZES = ['amarelo', '#3FE0FF', 'verde'];
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clip = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Ida com assentamento: passa ~4% do destino e volta (inércia). */
const settle = (t: number, at: number, len: number) => interpolate(t - at, [0, len * 0.62, len * 0.84, len], [0, 1.04, 0.99, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });

/** Normaliza `atos` (1–3) ou o ato único das props antigas; tom, luz e lado alternam quando omitidos. */
export const prepararAtos = (p: Props): AtoPronto[] => {
  const lista: AtoPersonagem[] = Array.isArray(p.atos) && p.atos.length ? p.atos : p.personagem || p.titulo ? [{ personagem: p.personagem || '', titulo: p.titulo || '', descricao: p.descricao, subtitulo: p.subtitulo, tom: p.tom, luz: p.luz, lado: p.lado }] : [];
  return lista.slice(0, 3).map((a, i) => ({ ...a, titulo: a.titulo || '', personagem: a.personagem || '', tom: a.tom || TONS[i % 3], luz: a.luz || LUZES[i % 3], lado: a.lado || (i % 2 ? 'direita' : 'esquerda') }));
};

/**
 * Apresentação de personagens em atos (1–3), no mesmo plano, em 2.5D com parallax (fundo lento, título, herói, faíscas rápidas na frente).
 * Cada ato: o herói salta com antecipação e assenta com peso (sombra no chão reage), o título neon gigante acende ATRÁS dele; o herói desliza
 * para o lado com overshoot e o título/subtítulo acompanham; acende ao lado da cabeça a `descricao` em neon; a câmera vai até ela com inércia
 * (inclina na direção da viagem, desfoca e escurece o herói) e volta ao herói. Na troca, tudo gira 180° em Y com uma luz varrendo,
 * o fundo muda de cor numa cortina circular (ou fade) e o próximo ato revela o outro personagem.
 */
export const ApresentacaoPersonagem: React.FC<Props> = p => {
  const { len, fundo = 'solido', vinheta = 0.88, sombraBaixo = 0.85, troca = 'cortina', flash = false } = p;
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const atos = prepararAtos(p);
  const n = Math.max(1, atos.length);
  const L = Math.max(1, len) / n;
  const i = clip(Math.floor(f / L), 0, n - 1);
  const ato: AtoPronto = atos[i] || { personagem: '', titulo: '', tom: TONS[0], luz: LUZES[0], lado: 'esquerda' };
  const start = i * L; const t = f - start;
  const F = Math.min(26, Math.max(10, L * 0.15));
  const last = i === n - 1;
  const cut = useAsset(ato.personagem);
  const glow = color(ato.luz, C.yellow);

  // Geometria do ato (margens seguras: 16:9 e 9:16).
  const ratio = cut?.w && cut?.h ? cut.w / cut.h : 0.62;
  const ph = H * (V ? 0.6 : 0.86); const pw = ph * ratio;
  const floor = H * (V ? 0.86 : 1.01);
  const dirSide = ato.lado === 'direita' ? 1 : ato.lado === 'esquerda' ? -1 : 0;
  const sideX = W / 2 + dirSide * W * (V ? 0.15 : 0.2);
  const descSide = dirSide || 1;
  // 16:9: descrição na metade livre, na altura da cabeça. 9:16: acima da cabeça, deslocada para o lado livre (não cobre o título).
  const descW = W * (V ? 0.78 : 0.36);
  const descCX = W / 2 - descSide * W * (V ? 0.06 : 0.22);
  const descCY = V ? H * 0.15 : floor - ph * 0.86;

  // Herói: salto com antecipação, squash & stretch, deslize lateral com overshoot e inclinação na direção do movimento.
  const riseAt = i ? F * 0.3 : 4; const riseLen = 18;
  const rise = anticipate(t, riseAt, riseLen);
  const riseV = rise - anticipate(t - 1, riseAt, riseLen);
  const land = riseAt + riseLen * 0.62;
  const impact = t >= land ? Math.exp(-(t - land) / 3.5) : 0;
  const slideAt = L * 0.24; const slideLen = Math.max(8, L * 0.14);
  const sk = dirSide ? anticipate(t, slideAt, slideLen) : 0;
  const skV = dirSide ? sk - anticipate(t - 1, slideAt, slideLen) : 0;
  const heroCX = lerp(W / 2, sideX, sk);
  const lift = Math.max(0, 1 - rise);
  const heroY = lift * ph * 0.6;
  const breathe = Math.sin(f / 22) * H * 0.003;
  const squashY = 1 + clip(riseV * 2.2, -0.08, 0.1) - 0.07 * impact;
  const squashX = 1 - clip(riseV * 1.2, -0.05, 0.05) + 0.05 * impact;
  const leanZ = clip(skV * 26, -7, 7);

  // Título neon gigante atrás: acende, se aproxima devagar e acompanha o herói com atraso (parallax).
  const titleIn = pop(t, i ? F * 0.2 : 0, 14);
  const follow = dirSide ? anticipate(t, slideAt + 3, slideLen + 4) : 0;
  const size = fit(ato.titulo, W - (V ? 100 : 180), V ? 300 : 400, 2);
  // 16:9: o título vai para trás do herói e encolhe para caber na metade dele, liberando a outra metade para a descrição.
  const titleW = Math.max(1, ...ato.titulo.split('\n').map(l => l.length)) * size * 0.5;
  const halfFit = dirSide < 0 ? Math.min(sideX - W * 0.05, W * 0.52 - sideX) : Math.min(W * 0.95 - sideX, sideX - W * 0.48);
  const titleFit = V || !dirSide ? 0.86 : clip((2 * halfFit) / titleW, 0.4, 1);
  const titleX = W / 2 + (heroCX - W / 2) * (V ? 0.35 : 1) * Math.min(1, follow);
  const titleY = V ? H * 0.4 : H * 0.42;
  const titleScale = titleIn * lerp(1, titleFit, clip(follow, 0, 1)) * (1 + t * 0.0004);

  // Descrição neon ao lado da cabeça: acende com falhas de neon.
  const d0 = L * 0.36; const on = t - d0;
  const descVis = !ato.descricao || on < 0 ? 0 : on < 2 ? 1 : on < 4 ? 0.15 : on < 5 ? 1 : on < 7 ? 0.4 : 1;
  const descSize = ato.descricao ? fit(ato.descricao, descW, V ? 96 : 100, V ? 3 : 4) : 0;

  // Câmera virtual com inércia: vai ao texto, volta ao herói; inclina na direção da viagem e recua na velocidade.
  const camAt = (tt: number) => {
    const go = ato.descricao ? settle(tt, L * 0.42, L * 0.14) : 0;
    const back = ato.descricao ? settle(tt, L * 0.66, L * 0.14) : settle(tt, L * 0.4, L * 0.2);
    const rest = { x: W / 2, y: H / 2, s: 1 + 0.035 * clip(tt / L, 0, 1) };
    const toDesc = { x: descCX, y: V ? H * 0.22 : descCY, s: V ? 1.25 : 1.38 };
    const toHero = { x: lerp(W / 2, heroCX, 0.6), y: lerp(H / 2, floor - ph * 0.62, 0.7), s: 1.1 };
    const a = { x: lerp(rest.x, toDesc.x, go), y: lerp(rest.y, toDesc.y, go), s: lerp(rest.s, toDesc.s, go) };
    const out = last ? 0 : interpolate(tt, [L - F * 1.4, L - F * 0.2], [0, 1], { ...clamp, easing: ease });
    const b = { x: lerp(a.x, toHero.x, back), y: lerp(a.y, toHero.y, back), s: lerp(a.s, toHero.s, back) };
    return { x: lerp(b.x, W / 2, out), y: lerp(b.y, H / 2, out), s: lerp(b.s, 1, out) };
  };
  const raw = camAt(t); const prevCam = camAt(t - 1); const lag = camAt(t - 4);
  const cam = { x: lerp(raw.x, lag.x, 0.35), y: lerp(raw.y, lag.y, 0.35), s: lerp(raw.s, lag.s, 0.35) };
  const vx = (raw.x - prevCam.x) / W; const vy = (raw.y - prevCam.y) / H;
  const speed = clip(Math.hypot(vx, vy) * 40, 0, 1);
  cam.s *= 1 - 0.05 * speed;
  const lean = clip(-vx * 260, -5, 5); const tilt = 1 + clip(vy * 220, -4, 4);
  const focusDesc = ato.descricao ? clip(settle(t, L * 0.42, L * 0.14), 0, 1) * (1 - clip(settle(t, L * 0.66, L * 0.14), 0, 1)) : 0;
  const plane = (d: number): React.CSSProperties => ({ position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: `translate(${W / 2}px, ${H / 2}px) scale(${(1 + (cam.s - 1) * d).toFixed(4)}) translate(${(-(W / 2 + (cam.x - W / 2) * d)).toFixed(1)}px, ${(-(H / 2 + (cam.y - H / 2) * d)).toFixed(1)}px)` });

  // Giro de 180° na troca: o ato sai até 90° (com recuo antes) e o próximo entra de -90° e assenta.
  const ryOut = last ? 0 : interpolate(t, [L - F, L - F * 0.75, L], [0, -10, 90], { ...clamp, easing: Easing.in(Easing.cubic) });
  const ryIn = i ? -90 * (1 - settle(t, 0, F)) : 0;
  const ry = ryOut + ryIn;
  const sweep = clip(Math.abs(ry) / 90, 0, 1);
  const flipStyle: React.CSSProperties = { position: 'absolute', inset: 0, transformOrigin: '50% 55%', transform: `perspective(${Math.round(W * 1.7)}px) rotateX(${tilt.toFixed(2)}deg) rotateY(${(lean + ry).toFixed(2)}deg)` };
  const shook = shake(f, [start + land, ...(i ? [start] : [])], V ? 6 : 8);

  // Fundos: o do primeiro ato fica no plano de fundo; cada ato seguinte cobre com cortina circular (ou fade) a partir do fim do anterior.
  const R = Math.hypot(W, H) * 0.62;
  const trocas = atos.slice(1).map((a, k) => {
    const at = (k + 1) * L;
    const m = interpolate(f, [at - F * 0.7, at + F * 0.6], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
    return { a, m, light: color(a.luz, C.yellow) };
  }).filter(x => x.m > 0);

  const heroFilter = `brightness(${(1 - 0.38 * focusDesc).toFixed(2)}) saturate(${(1 - 0.45 * focusDesc).toFixed(2)}) blur(${(2.6 * focusDesc).toFixed(2)}px) drop-shadow(${(-descSide * H * 0.006).toFixed(1)}px ${(-H * 0.004).toFixed(1)}px ${(H * 0.005).toFixed(1)}px ${glow}) drop-shadow(0 0 ${(H * 0.022).toFixed(1)}px ${glow}88) drop-shadow(0 ${(H * 0.03).toFixed(1)}px ${(H * 0.04).toFixed(1)}px rgba(0,0,0,.7))`;
  const shadowScale = (0.55 + 0.45 * (1 - clip(lift, 0, 1))) * (1 + 0.12 * impact);
  const subW = Math.max(W * 0.3, Math.min(W * 0.9, 2 * Math.min(heroCX, W - heroCX) - W * 0.1));
  const subSize = V ? 60 : 54;
  const settledOut = clip(settle(t, L * 0.66, L * 0.14), 0, 1);

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Background kind={fundo} tint={atos[0]?.tom || TONS[0]} />
      {trocas.map(({ a, m, light }, k) => (
        <React.Fragment key={k}>
          <AbsoluteFill data-troca={a.tom} style={troca === 'fade' ? { opacity: m } : { clipPath: `circle(${(R * m).toFixed(1)}px at 50% 55%)` }}>
            <AbsoluteFill style={{ transform: 'scale(1.1)' }}><BackgroundLayer kind={fundo} tint={a.tom} /></AbsoluteFill>
          </AbsoluteFill>
          {troca !== 'fade' && m < 1 && <div style={{ position: 'absolute', left: W / 2 - R * m, top: H * 0.55 - R * m, width: R * m * 2, height: R * m * 2, borderRadius: '50%', boxShadow: `0 0 ${(H * 0.04).toFixed(0)}px ${(H * 0.01).toFixed(0)}px ${light}, inset 0 0 ${(H * 0.05).toFixed(0)}px ${light}aa`, opacity: Math.sin(m * Math.PI) }} />}
        </React.Fragment>
      ))}
      {/* Luz principal vinda do alto, do lado oposto ao herói. */}
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 55% 95% at ${(50 + descSide * 30).toFixed(0)}% -12%, rgba(255,255,255,.16), transparent 70%)`, mixBlendMode: 'screen' }} />
      <AbsoluteFill style={{ transform: shook }}>
        <div style={flipStyle}>
          {/* Contraluz na cor do ato, atrás do herói. */}
          <div style={plane(0.7)}><div style={{ position: 'absolute', inset: 0, background: `radial-gradient(ellipse ${(pw * 0.9).toFixed(0)}px ${(ph * 0.75).toFixed(0)}px at ${heroCX.toFixed(0)}px ${(floor - ph * 0.55).toFixed(0)}px, ${glow}66, ${glow}22 45%, transparent 75%)` }} /></div>
          {/* Plano de trás: título neon gigante. */}
          <div style={plane(0.55)}>
            <div style={{ position: 'absolute', left: titleX - W / 2, top: titleY, width: W, display: 'flex', justifyContent: 'center', transform: `translateY(-50%) scale(${titleScale.toFixed(4)})`, filter: focusDesc > 0.01 ? `blur(${(4 * focusDesc).toFixed(2)}px) brightness(${(1 - 0.3 * focusDesc).toFixed(2)})` : undefined }}>
              <TextoBrilho size={size} luz={glow} brilho={1.1} style={{ textAlign: 'center', maxWidth: W - 80 }}>{ato.titulo}</TextoBrilho>
            </div>
          </div>
          {/* Plano do herói: poça de luz e sombra no chão que reagem ao salto, e o personagem. */}
          <div style={plane(1)}>
            <div style={{ position: 'absolute', left: heroCX - pw * 0.7, top: floor - ph * 0.07, width: pw * 1.4, height: ph * 0.12, borderRadius: '50%', background: `radial-gradient(ellipse, ${glow}55, transparent 70%)`, opacity: clip(rise, 0, 1) }} />
            <div data-sombra style={{ position: 'absolute', left: heroCX - pw * 0.5, top: floor - ph * 0.045, width: pw, height: ph * 0.07, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,.75), transparent 70%)', transform: `scaleX(${shadowScale.toFixed(3)})`, opacity: (0.35 + 0.65 * (1 - clip(lift, 0, 1))) * clip(rise + 0.3, 0, 1) }} />
            {cut && <Img src={cut.src} style={{ position: 'absolute', left: heroCX - pw / 2, top: floor - ph + breathe, width: pw, height: ph, objectFit: 'contain', transformOrigin: '50% 100%', transform: `translateY(${heroY.toFixed(1)}px) rotate(${leanZ.toFixed(2)}deg) scale(${squashX.toFixed(3)}, ${squashY.toFixed(3)})`, filter: heroFilter, opacity: rise < -0.05 ? 0 : 1 }} />}
          </div>
          {/* Luz que varre o plano durante o giro. */}
          {sweep > 0.02 && <AbsoluteFill style={{ background: `linear-gradient(100deg, transparent ${(sweep * 100 - 30).toFixed(0)}%, ${glow}55 ${(sweep * 100 - 8).toFixed(0)}%, rgba(255,255,255,.55) ${(sweep * 100).toFixed(0)}%, transparent ${(sweep * 100 + 14).toFixed(0)}%)`, mixBlendMode: 'screen', opacity: Math.sin(sweep * Math.PI * 0.9) }} />}
        </div>
        {/* Plano da frente: faíscas desfocadas, mais rápidas que tudo (parallax 1,5). */}
        <div style={plane(1.5)}>
          {Array.from({ length: 18 }, (_, k) => { const x = (random(`px${k}`) * 1.2 - 0.1) * W - (f / 30) * (30 + k * 5); const y = ((random(`py${k}`) + f * (0.0025 + random(`pv${k}`) * 0.004)) % 1.1) * H; const s = 8 + random(`ps${k}`) * 26; return <div key={k} style={{ position: 'absolute', left: x, top: H - y, width: s, height: s, borderRadius: '50%', background: k % 3 ? glow : '#fff', opacity: 0.14 + random(`po${k}`) * 0.24, filter: `blur(${(s / 3).toFixed(1)}px)` }} />; })}
        </div>
      </AbsoluteFill>
      <VinhetaCinema forca={vinheta} baixo={sombraBaixo} centro={`${((heroCX / W) * 100).toFixed(1)}% 45%`} />
      {/* À frente da vinheta: descrição e subtítulo neon, na mesma câmera e no mesmo giro. */}
      <AbsoluteFill style={{ transform: shook }}>
        <div style={flipStyle}>
          <div style={plane(1)}>
            {ato.descricao && descVis > 0 && <div data-descricao style={{ position: 'absolute', left: descCX - descW / 2, top: descCY, width: descW, textAlign: V ? 'center' : descSide > 0 ? 'right' : 'left', opacity: descVis * (1 - 0.15 * settledOut), transform: `translateY(-50%) scale(${pop(t, d0, 12).toFixed(3)})`, transformOrigin: V ? '50% 50%' : descSide > 0 ? '100% 50%' : '0% 50%' }}>
              <TextoBrilho size={descSize} luz={glow} brilho={1.25}>{ato.descricao}</TextoBrilho>
            </div>}
            {ato.subtitulo && <div data-grupo="heroi" style={{ position: 'absolute', left: heroCX - subW / 2, width: subW, bottom: H * (V ? 0.1 : 0.07), display: 'flex', justifyContent: 'center', transform: `translateY(${(heroY * 0.35).toFixed(1)}px) scale(${pop(t, riseAt + 8, 12).toFixed(3)})`, opacity: clip(rise, 0, 1) }}>
              <TextoBrilho size={subSize} luz={glow} brilho={0.8} style={{ letterSpacing: 6, textAlign: 'center' }}>{ato.subtitulo}</TextoBrilho>
            </div>}
          </div>
        </div>
      </AbsoluteFill>
      {flash && atos.slice(1).map((a, k) => <Flash key={k} at={Math.round((k + 1) * L)} length={6} color={color(a.luz, '#fff')} />)}
    </AbsoluteFill>
  );
};
