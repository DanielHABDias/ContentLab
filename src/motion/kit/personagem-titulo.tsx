import React from 'react';
import { AbsoluteFill, Img, random, useCurrentFrame } from 'remotion';
import { C, TextoBrilho, VinhetaCinema, anticipate, pop, slide } from './fx';
import { Background, Base, Bg, color, fit, useAsset, useStage } from './stage';

/**
 * Personagem com título atrás (2.5D): fundo, título gigante brilhante, personagem PNG, luz e partículas em planos com velocidades próprias,
 * vinheta de cinema (cantos escuros + sombra que sobe de baixo). O título nasce atrás do personagem e se aproxima; o personagem sobe com
 * antecipação e passa do ponto; o subtítulo anda junto com o herói.
 */
export const PersonagemTitulo: React.FC<Base & { personagem: string; titulo: string; subtitulo?: string; fundo?: Bg; tom?: string; luz?: string; lado?: 'centro' | 'esquerda' | 'direita'; vinheta?: number; sombraBaixo?: number }> = ({ len, personagem, titulo, subtitulo, fundo = 'solido', tom = 'azul', luz = 'amarelo', lado = 'centro', vinheta = 0.88, sombraBaixo = 0.85 }) => {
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
  // Grupo do herói: o personagem e o subtítulo dividem o mesmo deslocamento lateral e a mesma subida.
  const heroX = drift * 6; const heroY = (1 - rise) * ph * 0.55;
  const subSize = V ? 64 : 58;
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at ${(cx / W) * 100}% 58%, ${glow}40, transparent 55%)` }} />
      {/* Plano do fundo: título brilhante atrás do personagem, anda devagar para o lado contrário. */}
      <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', display: 'flex', transform: `translate(${-drift * 14}px, ${-H * 0.08}px) scale(${titleIn * (1 + f * 0.0004)})` }}>
        <TextoBrilho size={size} luz={glow} style={{ textAlign: 'center', maxWidth: W - 80 }}>{titulo}</TextoBrilho>
      </AbsoluteFill>
      {/* Chão: sombra projetada sob o personagem. */}
      <div style={{ position: 'absolute', left: cx - pw * 0.5 + heroX, bottom: H * 0.02, width: pw, height: ph * 0.07, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,.65), transparent 70%)', transform: `scaleX(${0.8 + 0.2 * Math.min(1, rise)})`, opacity: Math.min(1, rise) }} />
      {/* Plano do meio: o personagem, com contraluz e respiração. */}
      {cut && <Img src={cut.src} style={{ position: 'absolute', left: cx - pw / 2 + heroX, bottom: -H * 0.02 + breathe, width: pw, height: ph, objectFit: 'contain', transformOrigin: '50% 100%', transform: `translateY(${heroY}px) scale(${1 + (rise - 1) * 0.06})`, filter: `drop-shadow(0 0 ${H * 0.012}px ${glow}) drop-shadow(0 ${H * 0.03}px ${H * 0.04}px rgba(0,0,0,.7))` }} />}
      {/* Plano da frente: faíscas de luz desfocadas, mais rápidas que o personagem. */}
      {Array.from({ length: 14 }, (_, i) => { const x = (random(`px${i}`) * 1.2 - 0.1) * W - drift * (40 + i * 6); const y = ((random(`py${i}`) + f * (0.0025 + random(`pv${i}`) * 0.004)) % 1.1) * H; const s = 10 + random(`ps${i}`) * 26; return <div key={i} style={{ position: 'absolute', left: x, top: H - y, width: s, height: s, borderRadius: '50%', background: glow, opacity: 0.18 + random(`po${i}`) * 0.25, filter: `blur(${s / 3}px)` }} />; })}
      <VinhetaCinema forca={vinheta} baixo={sombraBaixo} centro={`${(cx / W) * 100}% 45%`} />
      {/* Subtítulo à frente da vinheta, preso ao grupo do herói (acompanha o deslocamento e a subida). */}
      {subtitulo && <div data-grupo="heroi" style={{ position: 'absolute', left: cx - W * 0.45 + heroX, width: W * 0.9, bottom: H * (V ? 0.1 : 0.07), display: 'flex', justifyContent: 'center', transform: `translateY(${heroY * 0.35}px) scale(${slide(f, 12, 12)})`, opacity: Math.min(1, Math.max(0, rise)) }}>
        <TextoBrilho size={subSize} luz={glow} brilho={0.8} style={{ letterSpacing: 6, textAlign: 'center' }}>{subtitulo}</TextoBrilho>
      </div>}
    </AbsoluteFill>
  );
};
