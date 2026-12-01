import React from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame } from 'remotion';
import { ANTON, LuzCinema, TextoBrilho, anticipate, pop, shake } from './fx';
import { Figura, Mood, figW } from './Personagem';
import { Background, Base, Bg, clamp, color, fit, useStage } from './stage';

/**
 * Número gigante em cena: o valor conta até o final como neon (uma cor, sem caixa), com a câmera empurrando devagar e,
 * quando o número assenta, um soco de câmera com clarão e tremor. Grade-neon ao fundo (piso em perspectiva que corre),
 * partículas de luz à frente, marcos como etiquetas neon que acendem quando o contador os passa.
 */
export const Numero: React.FC<Base & { valor: number; de?: number; sufixo?: string; rotulo: string; tendencia?: 'sobe' | 'desce'; fonte?: string; humor?: Mood; marcos?: string[]; fundo?: Bg; tom?: string }> = ({ len, valor, de = 0, sufixo = '', rotulo, tendencia, fonte = 'simulação', humor, marcos = [], fundo = 'grade-neon', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const up = tendencia ? tendencia === 'sobe' : valor >= de;
  const luz = color(tom, up ? '#FFD21F' : '#FF3B4E');
  const dur = Math.max(14, Math.round(len * 0.62)); const inicio = 6; const fim = inicio + dur;
  const t = interpolate(f, [inicio, fim], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const shown = de + (valor - de) * t; const digits = Math.abs(valor) < 10 && !Number.isInteger(valor) ? 1 : 0;
  const texto = `${shown.toFixed(digits).replace('.', ',')}${sufixo}`;
  const final = `${valor.toFixed(digits).replace('.', ',')}${sufixo}`;
  const size = Math.min(V ? 460 : 560, fit(final, W - (V ? 120 : 300), V ? 460 : 560, 1));
  // Câmera: entra com antecipação, empurra devagar durante a contagem e dá um soco quando o número assenta.
  const entra = anticipate(f, 0, 16);
  const soco = interpolate(f, [fim, fim + 3, fim + 9, fim + 16], [0, 0.1, -0.02, 0], clamp);
  const push = 1 + interpolate(f, [0, fim], [0, 0.07], clamp) + soco;
  const chegou = f >= fim;
  const flecha = up ? '▲' : '▼';
  const cx = V ? W / 2 : humor ? W * 0.4 : W / 2;
  const y = V ? H * 0.38 : H * 0.46;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', transform: shake(f, [fim], 16) }}>
      <AbsoluteFill style={{ transform: `scale(${(1.15 - 0.15 * Math.min(1, Math.max(0, entra))).toFixed(3)})` }}>
        <Background kind={fundo} tint={tom || (up ? '#FFD21F' : '#FF3B4E')} />
      </AbsoluteFill>
      <AbsoluteFill style={{ transform: `scale(${push.toFixed(4)})`, transformOrigin: `${(cx / W) * 100}% ${(y / H) * 100}%` }}>
        {/* Luz de fundo atrás do número: respira com a contagem. */}
        <div style={{ position: 'absolute', left: cx - size * 1.5, top: y - size * 0.9, width: size * 3, height: size * 1.8, borderRadius: '50%', background: `radial-gradient(ellipse, ${luz}${chegou ? '77' : '44'} 0%, transparent 65%)`, filter: 'blur(10px)' }} />
        <div style={{ position: 'absolute', left: cx, top: y, transform: `translate(-50%, -50%) scale(${(0.9 + 0.1 * Math.min(1, Math.max(0, entra))).toFixed(3)})`, display: 'flex', alignItems: 'center', gap: size * 0.1 }}>
          <TextoBrilho size={size * 0.28} luz={luz} brilho={0.9} nucleo="cor" style={{ opacity: pop(f, 4, 10) }}>{flecha}</TextoBrilho>
          <div data-numero style={{ display: 'flex' }}>
            {Array.from(texto).map((ch, i) => /\d/.test(ch)
              ? <span key={i} style={{ display: 'inline-block', width: size * 0.5, textAlign: 'center' }}><TextoBrilho size={size} luz={luz} brilho={chegou ? 1.25 : 1} piscar={chegou}>{ch}</TextoBrilho></span>
              : <TextoBrilho key={i} size={size} luz={luz} brilho={chegou ? 1.25 : 1} piscar={chegou}>{ch}</TextoBrilho>)}
          </div>
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, top: y + size * 0.62, textAlign: 'center', transform: `scale(${pop(f, 10, 10)})` }}>
          <TextoBrilho size={Math.min(V ? 84 : 92, fit(rotulo, W - 200, V ? 84 : 92, 2))} luz={luz} brilho={0.7} piscar={false}>{rotulo}</TextoBrilho>
        </div>
        {marcos.slice(0, 4).map((label, i) => {
          const m = (i + 1) / (marcos.length + 1); const at = inicio + dur * Math.pow(m, 1 / 1.8);
          const px = V ? W * (0.2 + (i % 2) * 0.55) : W * (0.14 + (i / Math.max(1, Math.min(4, marcos.length) - 1)) * 0.72);
          const py = V ? H * (0.58 + i * 0.045) : H * (i % 2 ? 0.8 : 0.17);
          return f >= at && <div key={label} style={{ position: 'absolute', left: px, top: py, transform: `translate(-50%, -50%) scale(${pop(f, at, 9)}) rotate(${(i % 2 ? 3 : -3)}deg)` }}><TextoBrilho size={V ? 56 : 54} luz={['#4C8DFF', '#FFD21F', '#FF3B4E', '#3ddc84'][i % 4]} brilho={0.8} piscar={false}>{label}</TextoBrilho></div>;
        })}
      </AbsoluteFill>
      {/* Plano da frente: partículas de luz mais rápidas que tudo. */}
      <AbsoluteFill style={{ pointerEvents: 'none' }}>
        {Array.from({ length: 16 }, (_, i) => { const x = random(`nm-x${i}`) * W; const s = 5 + random(`nm-s${i}`) * 16; const yy = ((random(`nm-y${i}`) + f * (0.003 + random(`nm-v${i}`) * 0.004)) % 1.1) * H; return <div key={i} style={{ position: 'absolute', left: x + Math.sin(f / 30 + i) * 14, top: H - yy, width: s, height: s, borderRadius: '50%', background: luz, opacity: 0.12 + random(`nm-o${i}`) * 0.3, filter: `blur(${(s / 3).toFixed(1)}px)` }} />; })}
      </AbsoluteFill>
      <div style={{ position: 'absolute', right: V ? 60 : 90, bottom: V ? H * 0.2 : 60, fontFamily: ANTON, fontSize: 34, color: 'rgba(255,255,255,.6)', letterSpacing: 2, textTransform: 'uppercase', opacity: pop(f, 14, 8) }}>{fonte}</div>
      {humor && !V && <Figura humor={humor} height={H * 0.62} x={W * 0.72} y={H * 0.36 + (1 - Math.min(1, Math.max(0, entra))) * 200} tilt={Math.sin(f / 9) * 3} />}
      <LuzCinema de="cima" luz={luz} forca={0.7} flashes={[inicio, fim]} halftone />
    </AbsoluteFill>
  );
};
