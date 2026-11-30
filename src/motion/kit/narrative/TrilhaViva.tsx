import React from 'react';
import { AbsoluteFill, Freeze, Sequence, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { Background, Media, useAsset, color } from '../stage';
import { ANTON, C } from '../fx';
import { clamp01, lineY, timelineState } from './trilha';
import { Caption, Common } from './shared';

type Chapter = { titulo: string; midia?: string; inicio?: number; fonte?: string; rotulo?: string };
type Props = Common & { capitulos?: Chapter[]; fragmentos?: Chapter[]; de?: number; ate?: number; entrar?: boolean; sair?: boolean; mergulhar?: boolean };

const smooth = (t: number) => t * t * (3 - 2 * t);
const pad = (n: number) => String(n).padStart(2, '0');

/** Mídia do capítulo: congelada no primeiro quadro, ou tocando enquanto a câmera está dentro dele. */
const ChapterMedia: React.FC<{ item: Chapter; len: number; liveFrom: number | null }> = ({ item, len, liveFrom }) => {
  const asset = useAsset(item.midia); const { fps } = useVideoConfig(); const frame = useCurrentFrame();
  // The chapter the camera will enter stays frozen like the others until the entrance starts.
  if (liveFrom !== null && frame < liveFrom) liveFrom = null;
  if (!asset) return <AbsoluteFill style={{ background: '#1c2233', backgroundImage: 'radial-gradient(#ffffff22 18%,transparent 22%)', backgroundSize: '18px 18px' }} />;
  const content = <Media asset={asset} len={len} inicio={item.inicio ?? 0} motion="entrar" />;
  // Frozen a little into the source: many clips open on black.
  return liveFrom === null ? <Freeze frame={asset.kind === 'video' ? Math.round(fps * 1.2) : 0}>{content}</Freeze> : <Sequence from={liveFrom} layout="none" premountFor={fps}>{content}</Sequence>;
};

/** Botão de rebobinar: dois triângulos para trás, como no controle de um videocassete. */
const RewindIcon: React.FC<{ size: number }> = ({ size }) => <svg width={size * 1.6} height={size} viewBox="0 0 160 100"><path d="M78 10 L8 50 L78 90Z M152 10 L82 50 L152 90Z" fill={C.white} stroke={C.ink} strokeWidth={6} strokeLinejoin="round" /></svg>;

/**
 * Linha do tempo como um corredor em três planos: numerais gigantes ao fundo (andam devagar), a linha com os
 * capítulos no meio e partículas desfocadas na frente (andam rápido). A câmera tem inércia: atrasa um pouco ao
 * acelerar, se inclina na direção da viagem e recua levemente na velocidade máxima. Uma luz acompanha o
 * capítulo em foco; os demais ficam escuros e fora de foco. Ao entrar num capítulo, tudo isso se apaga e a
 * mídia ocupa a tela inteira, sem inclinação nem filtro.
 */
export const TrilhaViva: React.FC<Props> = p => {
  const f = useCurrentFrame(); const { width: W, height: H, fps } = useVideoConfig(); const V = H > W;
  const s = timelineState(f, p.len, p); const prev = timelineState(Math.max(0, f - 1), p.len, p);
  const accent = color(p.tom, C.blue);
  // Cards share the frame's aspect ratio, so entering one lands exactly on full screen without cropping.
  const cw = V ? W * .36 : W * .25, ch = cw * H / W, S = V ? W * .62 : W * .34;
  const xOf = (c: number) => (c - 1) * S;
  // Vertical keeps every card above the line, clear of the Shorts interface at the bottom.
  const above = (c: number) => V || c % 2 === 1;
  const ly = (x: number) => lineY(x, H, V);
  const gap = V ? H * .035 : H * .07;
  const cardBox = (c: number) => { const x = xOf(c), y = ly(x); return { x: x - cw / 2, y: above(c) ? y - gap - ch : y + gap, cx: x, cy: above(c) ? y - gap - ch / 2 : y + gap + ch / 2 }; };

  // Velocity, normalised to ~1 at the peak of the smoothstep travel: drives lean, lag, pull-back and blur.
  const dir = s.to >= s.from ? 1 : -1; const span = Math.abs(s.to - s.from);
  const speed = span ? clamp01(Math.abs(s.pos - prev.pos) * (s.travelEnd - s.travelStart) * Math.max(1, p.len - 1) / (1.5 * span)) : 0;
  // Opening dolly only when the beat starts on the line (not coming out of a chapter, not after the blackout).
  const intro = !s.exit && !s.rewind ? 1 - smooth(clamp01(f / (fps * .55))) : 0;
  const outro = !s.enter ? smooth(clamp01((s.t - .9) / .1)) : 0;

  // Camera: line view centred slightly behind the travelling position (inertia), blended into a cover-fit view.
  const camX = xOf(s.pos || 1) - dir * speed * S * .08;
  // 16:9 frames the line a little low so the cards below it keep a margin from the bottom edge under the tilt.
  const lineView = { s: (1 - .09 * intro) * (1 - .07 * speed) * (1 + .02 * outro), x: camX, y: V ? H / 2 : H * .535 };
  const box = s.inside ? cardBox(s.inside) : null; const full = Math.max(W / cw, H / ch) * 1.002;
  const z = s.zoom; const cam = box ? { s: lineView.s + (full - lineView.s) * z, x: lineView.x + (box.cx - lineView.x) * z, y: lineView.y + (box.cy - lineView.y) * z } : lineView;
  const deco = 1 - z;
  const shakeX = s.rewinding ? (random(`rw${Math.floor(f / 2)}`) - .5) * (10 + 18 * speed) : 0;
  const shakeY = s.rewinding ? (random(`rwy${Math.floor(f / 2)}`) - .5) * 8 * speed : 0;
  // Margin covers the tilted plane's wider far edge, so cards never pop in at the border.
  const view = { left: cam.x - W / (2 * cam.s) - cw * 1.6, right: cam.x + W / (2 * cam.s) + cw * 1.6 };
  const visible = s.chapters.map((item, i) => ({ item, c: i + 1 })).filter(({ c }) => xOf(c) + cw / 2 >= view.left && xOf(c) - cw / 2 <= view.right);
  const enterFrame = Math.round(s.enterStart * (p.len - 1));
  const toScreen = (x: number, y: number) => ({ x: W / 2 + (x - cam.x) * cam.s + shakeX, y: H / 2 + (y - cam.y) * cam.s + shakeY });

  // Only the stretch of line inside the view is drawn, so a 40-chapter history costs the same as a 5-chapter one.
  const x0 = Math.max(xOf(1) - S * .4, view.left), x1 = Math.min(xOf(s.n) + S * .4, view.right);
  const pts = (a: number, b: number) => { const out: string[] = []; for (let x = a; x <= b; x += 24) out.push(`${out.length ? 'L' : 'M'} ${x.toFixed(1)} ${ly(x).toFixed(1)}`); out.push(`L ${b.toFixed(1)} ${ly(b).toFixed(1)}`); return out.join(' '); };
  // Time marks: a major tick halfway between chapters, minor ones in between.
  const step = S / 6; const ticks: number[] = [];
  if (s.n > 0) for (let k = Math.ceil(x0 / step); k * step <= x1; k++) if (k % 6) ticks.push(k);
  const headX = Math.max(x0, Math.min(camX, x1));

  // Light follows the chapter in focus, sliding between the cards above and below the line.
  const posC = Math.max(1, Math.min(s.n || 1, s.pos || 1)); const lo = Math.floor(posC), hi = Math.min(s.n || 1, lo + 1), fr = smooth(posC - lo);
  const light = toScreen(xOf(posC), cardBox(lo).cy + (cardBox(hi).cy - cardBox(lo).cy) * fr);
  const tilt = (7 + 8 * intro) * deco; const lean = -dir * speed * 6 * deco; const skew = s.rewinding ? speed * 7 * deco : 0;
  const horizon = toScreen(camX, ly(camX)).y;
  const pulse = (f % Math.round(fps)) / Math.round(fps);

  return <AbsoluteFill style={{ overflow: 'hidden', background: C.ink }}>
    <Background kind={p.fundo || 'estrelas'} tint={p.tom} />
    {/* Far plane: chapter numerals and a horizon band, moving at less than half the camera speed. */}
    {s.n > 0 && deco > .01 && <AbsoluteFill style={{ opacity: deco * .9, pointerEvents: 'none', filter: 'blur(2px)' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: horizon - H * .19, height: H * .38, background: `linear-gradient(transparent, ${accent}14 50%, transparent)` }} />
      {s.chapters.map((_, i) => { const c = i + 1, sx = W / 2 + (xOf(c) - camX) * .42 * cam.s; if (sx < -W * .4 || sx > W * 1.4) return null;
        // Only the chapter in focus shows its numeral; neighbours crossfade in as the camera reaches them.
        const near = 1 - Math.min(1, Math.abs(s.pos - c) * 1.3); if (near <= 0) return null;
        return <div key={c} style={{ position: 'absolute', left: sx - W * .2, width: W * .4, top: V ? H * .3 : H * .16, textAlign: 'center', fontFamily: ANTON, fontSize: V ? H * .2 : H * .5, lineHeight: 1, color: 'transparent', WebkitTextStroke: `3px ${near > .5 ? accent : '#ffffff'}`, opacity: .16 * near }}>{pad(c)}</div>; })}
    </AbsoluteFill>}
    <div style={{ position: 'absolute', inset: 0, transformOrigin: `50% ${horizon.toFixed(1)}px`, transform: `perspective(${Math.round(W * 1.7)}px) rotateX(${tilt.toFixed(2)}deg) rotateY(${lean.toFixed(2)}deg) skewX(${skew.toFixed(2)}deg)` }}>
      <div data-timeline-world style={{ position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', transform: `translate(${W / 2 - cam.x * cam.s + shakeX}px, ${H / 2 - cam.y * cam.s + shakeY}px) scale(${cam.s})`, filter: s.rewinding ? `saturate(.35) contrast(1.3) sepia(.22) blur(${(speed * 1.8).toFixed(2)}px)` : undefined }}>
        {s.n > 0 && x1 > x0 && <svg style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, overflow: 'visible', opacity: deco }}>
          <path d={pts(x0, x1)} fill="none" stroke="#05060a" strokeWidth={26} strokeLinecap="round" opacity={.55} transform="translate(6 10)" />
          <path d={pts(x0, x1)} fill="none" stroke="#343b4a" strokeWidth={14} strokeLinecap="round" />
          {ticks.map(k => { const x = k * step, major = k % 3 === 0, y = ly(x); return <line key={k} x1={x} x2={x} y1={y - (major ? 22 : 12)} y2={y + (major ? 22 : 12)} stroke={x <= camX ? accent : '#566078'} strokeWidth={major ? 5 : 3} opacity={major ? .9 : .6} />; })}
          {camX > x0 && <>
            <path d={pts(x0, headX)} fill="none" stroke={accent} strokeWidth={26} strokeLinecap="round" opacity={.22} />
            <path d={pts(x0, headX)} fill="none" stroke={accent} strokeWidth={8} strokeLinecap="round" />
            <circle cx={headX} cy={ly(headX)} r={30 + 10 * speed} fill={accent} opacity={.18} />
            <circle cx={headX} cy={ly(headX)} r={11} fill={C.white} stroke={accent} strokeWidth={5} />
          </>}
        </svg>}
        {visible.map(({ item, c }) => {
          const b = cardBox(c); const here = s.inside === c || (!s.moving && Math.abs(s.pos - c) < .5) || (s.moving && Math.abs(s.pos - c) < .35);
          const inside = s.inside === c; const fade = inside ? deco : 1;
          const prox = inside ? 1 : 1 - Math.min(1, Math.abs(s.pos - c) / 1.1); const lift = prox * deco;
          const lit = c <= s.pos + .01;
          const live = s.enter && c === s.to ? enterFrame : s.exit && c === s.from ? 0 : null;
          const dotX = xOf(c), dotY = ly(dotX);
          // Cards sit on a nearer plane than the line: during travel they trail a little behind it.
          const drag = -dir * speed * cw * .12 * deco;
          return <React.Fragment key={c}>
            <div style={{ position: 'absolute', left: dotX - 3, top: above(c) ? dotY - gap : dotY, width: 6, height: gap, background: here ? accent : lit ? `${accent}99` : '#4a5163', opacity: deco }} />
            {here && deco > .01 && <div style={{ position: 'absolute', left: b.x - cw * .25, top: b.y - ch * .25, width: cw * 1.5, height: ch * 1.5, background: `radial-gradient(closest-side, ${accent}66, transparent)`, opacity: lift, zIndex: 4, transform: `translateX(${drag}px)` }} />}
            {here && deco > .01 && <div style={{ position: 'absolute', left: dotX - 46, top: dotY - 46, width: 92, height: 92, borderRadius: 46, border: `4px solid ${accent}`, boxSizing: 'border-box', opacity: deco * (1 - pulse) * .9, transform: `scale(${1 + pulse * .9})` }} />}
            <div style={{ position: 'absolute', left: dotX - 30, top: dotY - 30, width: 60, height: 60, borderRadius: 30, background: here ? accent : lit ? '#2b3550' : '#1a1f2b', border: `5px solid ${here ? C.white : C.ink}`, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: ANTON, fontSize: 26, color: here ? C.white : lit ? '#cfd5e4' : '#6b7386', opacity: deco, transform: `scale(${1 + .3 * prox})`, boxShadow: here ? `0 0 26px ${accent}, 4px 4px 0 ${C.ink}` : `3px 3px 0 ${C.ink}` }}>{pad(c)}</div>
            <div data-trail-item={c - 1} data-trail-active={here ? 'true' : 'false'} style={{ position: 'absolute', left: b.x, top: b.y, width: cw, height: ch, background: C.ink, zIndex: inside ? 30 : 5,
              transform: `translateX(${drag}px) translateY(${(above(c) ? -1 : 1) * 14 * lift}px) scale(${1 - .08 * (1 - prox) * deco + .03 * lift})`,
              filter: inside && deco < .02 ? 'none' : `grayscale(${(.85 * (1 - prox)).toFixed(2)}) brightness(${(.5 + .5 * prox).toFixed(2)}) blur(${((1 - prox) * 1.8 * deco).toFixed(2)}px)`,
              boxShadow: here && fade > .2 ? `9px 9px 0 ${C.red},-4px -3px 0 ${C.blue},0 30px 60px #000c` : fade > .2 ? '0 18px 40px #000a' : 'none', outline: fade > .2 ? `${here ? 4 : 2}px solid ${here ? accent : '#687080'}` : 'none' }}>
              <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}><ChapterMedia item={item} len={p.len} liveFrom={live} />
                {/* Key light from the upper left falling off to the lower right; gone once the chapter fills the screen. */}
                {fade > .01 && <AbsoluteFill style={{ background: 'linear-gradient(135deg, rgba(255,244,214,.16), transparent 45%, rgba(0,0,0,.45))', opacity: fade * (here ? .7 : 1) }} />}
              </div>
              <div style={{ position: 'absolute', left: 0, top: 0, background: C.yellow, color: C.ink, fontFamily: ANTON, fontSize: V ? 26 : 20, padding: '2px 10px', opacity: fade, boxShadow: `3px 3px 0 ${C.ink}` }}>{item.rotulo || `CAP. ${pad(c)}`}</div>
              <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, opacity: fade, fontFamily: ANTON, fontSize: V ? 38 : 30, lineHeight: 1.05, color: here ? C.yellow : '#d4d5da', textShadow: '2px 3px 2px #000', background: '#0b0b10cc', padding: '4px 12px', textTransform: 'uppercase' }}>{item.titulo}{item.fonte && <small style={{ display: 'block', fontSize: 16, color: '#ddd' }}>{item.fonte}</small>}</div>
            </div>
          </React.Fragment>;
        })}
      </div>
    </div>
    {/* Near plane: out-of-focus dust moving faster than the line (parallax), only while on the line. */}
    {s.n > 0 && deco > .01 && <AbsoluteFill style={{ pointerEvents: 'none', opacity: deco }}>
      {Array.from({ length: 12 }, (_, i) => { const P = W * 1.6, r = 6 + random(`dz${i}`) * 26; const x = (((random(`dx${i}`) * P - camX * 1.7 * cam.s) % P) + P) % P - W * .3;
        const y = H * (V ? .12 + random(`dy${i}`) * .62 : .08 + random(`dy${i}`) * .84);
        return <div key={i} style={{ position: 'absolute', left: x, top: y, width: r * 2, height: r * 2, borderRadius: '50%', background: i % 3 ? '#ffffff' : accent, opacity: .07 + random(`do${i}`) * .1, filter: `blur(${(r * .35).toFixed(1)}px)` }} />; })}
    </AbsoluteFill>}
    {/* Light on the chapter in focus plus a vignette: the rest of the line falls into shadow. */}
    {s.n > 0 && deco > .01 && <AbsoluteFill style={{ pointerEvents: 'none', opacity: deco, background: `radial-gradient(${Math.round(V ? W * .75 : W * .42)}px ${Math.round(V ? H * .3 : H * .5)}px at ${light.x.toFixed(0)}px ${light.y.toFixed(0)}px, rgba(255,236,190,.09), transparent 70%), radial-gradient(ellipse ${V ? '95% 70%' : '75% 85%'} at ${light.x.toFixed(0)}px ${light.y.toFixed(0)}px, transparent 45%, rgba(4,5,9,.72) 100%)` }} />}
    <div style={{ position: 'absolute', left: W * .06, top: V ? H * .13 : H * .07, width: W * .88, height: V ? 140 : 170, opacity: deco * (s.rewinding ? (V ? 0 : .25) : 1), clipPath: `inset(-20px ${(intro * 100).toFixed(1)}% -20px -40px)` }}>
      {p.titulo && <div style={{ position: 'absolute', left: -W * .02, top: 4, width: 10, height: V ? 58 : 72, background: accent }} />}
      <Caption text={p.titulo} w={V ? W * .86 : W * .66} size={V ? 58 : 72} style={{ textShadow: `4px 4px 0 ${C.ink}` }} />
    </div>
    {/* Counter: under the cards in 9:16; top right in 16:9, where it never covers a card below the line. */}
    {s.n > 0 && <div style={{ position: 'absolute', ...(V ? { left: W * .06, bottom: H * .28 } : { right: W * .05, top: H * .07, textAlign: 'right' }), opacity: deco * (s.rewinding ? .4 : 1), fontFamily: ANTON, fontSize: V ? 46 : 56, color: C.yellow, textShadow: `3px 3px 0 ${C.ink}` }}>
      {pad(Math.round(s.pos))} <span style={{ color: '#abb1c0', fontSize: V ? 26 : 28 }}>/ {pad(s.n)}</span>
      <div style={{ width: V ? W * .4 : W * .18, height: 6, marginTop: 6, marginLeft: V ? 0 : 'auto', background: '#2a3040', boxShadow: `2px 2px 0 ${C.ink}` }}><div style={{ width: `${(s.n > 1 ? (s.pos - 1) / (s.n - 1) : 1) * 100}%`, height: '100%', background: accent }} /></div>
    </div>}
    {s.rewinding && <>
      <AbsoluteFill style={{ pointerEvents: 'none', background: 'repeating-linear-gradient(0deg, rgba(255,255,255,.06) 0 2px, transparent 2px 5px)' }} />
      {/* Speed streaks, chromatic fringes on the edges and a tracking band rolling down the picture. */}
      {Array.from({ length: 9 }, (_, i) => { const w = W * (.15 + random(`sl${i}`) * .35); const x = ((random(`sx${i}`) * W * 1.6 + f * W * .09) % (W * 1.6)) - W * .3;
        return <div key={`s${i}`} style={{ position: 'absolute', left: x, top: random(`sy${i}`) * H, width: w, height: 2 + random(`sh${i}`) * 4, background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.55))', opacity: speed * .8 }} />; })}
      <AbsoluteFill style={{ pointerEvents: 'none', background: 'linear-gradient(90deg, rgba(230,57,70,.28), transparent 9%, transparent 91%, rgba(38,118,232,.28))' }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: ((f * 23) % (H * 1.2)) - H * .1, height: H * .07, background: 'repeating-linear-gradient(90deg, rgba(255,255,255,.12) 0 3px, transparent 3px 11px)', transform: `translateX(${((random(`tb${f}`) - .5) * 40).toFixed(1)}px)`, mixBlendMode: 'screen' }} />
      {[0, 1, 2].map(i => { const y = random(`bar${i}-${Math.floor(f / 3)}`) * H; return <div key={i} style={{ position: 'absolute', left: 0, right: 0, top: y, height: 6 + i * 5, background: 'rgba(255,255,255,.22)', mixBlendMode: 'screen' }} />; })}
      <div data-timeline-rewind style={{ position: 'absolute', left: 0, right: 0, top: V ? H * .14 : H * .08, display: 'flex', flexDirection: 'column', alignItems: 'center', opacity: Math.floor(f / 8) % 2 ? .6 : 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}><RewindIcon size={V ? 70 : 64} /><span style={{ fontFamily: ANTON, fontSize: V ? 60 : 56, color: C.white, textShadow: `4px 0 0 rgba(230,57,70,.85), -4px 0 0 rgba(38,118,232,.85)` }}>VOLTANDO</span></div>
        <span style={{ fontFamily: ANTON, fontSize: V ? 34 : 30, color: C.yellow, letterSpacing: 4, textShadow: `3px 3px 0 ${C.ink}` }}>CAP. {Math.max(1, s.pos).toFixed(2).padStart(5, '0')}</span>
      </div>
    </>}
    {/* Tape stop: a short white hit when the rewind lands on its chapter. */}
    {s.rewind && s.t >= s.travelEnd && s.t < s.travelEnd + .04 && <AbsoluteFill style={{ background: '#fff', opacity: .45 * (1 - (s.t - s.travelEnd) / .04), pointerEvents: 'none' }} />}
    {s.dark > 0 && <AbsoluteFill style={{ background: '#000', opacity: s.dark, pointerEvents: 'none' }} />}
  </AbsoluteFill>;
};
