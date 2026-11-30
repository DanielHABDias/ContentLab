import React from 'react';
import { AbsoluteFill, Img, interpolate, random, useCurrentFrame } from 'remotion';
import { ANTON, C, anticipate, ease, pop } from './fx';
import { Background, Base, Bg, clamp, color, fit, useAsset, useStage } from './stage';

/**
 * Personagem com título atrás (2.5D): fundo, título gigante, personagem PNG, luz e partículas em planos com velocidades próprias,
 * vinheta preta em volta. O título nasce atrás do personagem e se aproxima; o personagem sobe com antecipação e passa do ponto.
 */
export const PersonagemTitulo: React.FC<Base & { personagem: string; titulo: string; subtitulo?: string; fundo?: Bg; tom?: string; luz?: string; lado?: 'centro' | 'esquerda' | 'direita' }> = ({ len, personagem, titulo, subtitulo, fundo = 'solido', tom = 'azul', luz = 'amarelo', lado = 'centro' }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const cut = useAsset(personagem);
  const glow = color(luz, C.yellow);
  const ratio = cut?.w && cut?.h ? cut.w / cut.h : 0.62;
  const ph = H * (V ? 0.66 : 0.9); const pw = ph * ratio;
  const cx = lado === 'esquerda' ? W * 0.33 : lado === 'direita' ? W * 0.67 : W / 2;
  const rise = anticipate(f, 6, 16);
  const titleIn = pop(f, 0, 14);
  const drift = Math.min(f, len) / 30;
  const size = fit(titulo, W - (V ? 100 : 160), V ? 330 : 440, 2);
  const breathe = Math.sin(f / 22) * 4;
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${(cx / W) * 100}% 62%, ${glow}33, transparent 55%)` }} />
      {/* Plano do fundo: título atrás do personagem, anda devagar para o lado contrário. */}
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', display: 'flex', transform: `translate(${-drift * 14}px, ${-H * 0.08}px) scale(${titleIn * (1 + f * 0.0004)})` }}>
        <div style={{ fontFamily: ANTON, fontSize: size, lineHeight: 0.92, textTransform: 'uppercase', textAlign: 'center', color: '#fff', WebkitTextStroke: `${Math.max(3, size * 0.012)}px ${C.ink}`, textShadow: `0 ${size * 0.05}px 0 rgba(0,0,0,.35)`, whiteSpace: 'pre-line', maxWidth: W - 80 }}>{titulo}</div>
      </AbsoluteFill>
      {subtitulo && <div style={{ position: 'absolute', left: 0, right: 0, top: H * (V ? 0.2 : 0.14), textAlign: 'center', fontFamily: ANTON, fontSize: V ? 64 : 58, color: glow, letterSpacing: 6, textTransform: 'uppercase', opacity: pop(f, 8, 10) }}>{subtitulo}</div>}
      {/* Chão: sombra projetada sob o personagem. */}
      <div style={{ position: 'absolute', left: cx - pw * 0.5, bottom: H * 0.02, width: pw, height: ph * 0.07, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,.65), transparent 70%)', transform: `scaleX(${0.8 + 0.2 * Math.min(1, rise)})`, opacity: Math.min(1, rise) }} />
      {/* Plano do meio: o personagem, com contraluz e respiração. */}
      {cut && <Img src={cut.src} style={{ position: 'absolute', left: cx - pw / 2 + drift * 6, bottom: -H * 0.02 + breathe, width: pw, height: ph, objectFit: 'contain', transformOrigin: '50% 100%', transform: `translateY(${(1 - rise) * ph * 0.55}px) scale(${1 + (rise - 1) * 0.06})`, filter: `drop-shadow(0 0 ${H * 0.012}px ${glow}) drop-shadow(0 ${H * 0.03}px ${H * 0.04}px rgba(0,0,0,.7))` }} />}
      {/* Plano da frente: faíscas de luz desfocadas, mais rápidas que o personagem. */}
      {Array.from({ length: 14 }, (_, i) => { const x = (random(`px${i}`) * 1.2 - 0.1) * W - drift * (40 + i * 6); const y = ((random(`py${i}`) + f * (0.0025 + random(`pv${i}`) * 0.004)) % 1.1) * H; const s = 10 + random(`ps${i}`) * 26; return <div key={i} style={{ position: 'absolute', left: x, top: H - y, width: s, height: s, borderRadius: '50%', background: glow, opacity: 0.18 + random(`po${i}`) * 0.25, filter: `blur(${s / 3}px)` }} />; })}
      {/* Vinheta preta em volta. */}
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 38%, rgba(0,0,0,.88))' }} />
    </AbsoluteFill>
  );
};
