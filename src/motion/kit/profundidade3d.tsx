import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { ANTON, C, Punch, anticipate, ease, pop } from './fx';
import { Background, Base, Bg, Media, clamp, fit, useAsset, useStage } from './stage';

/**
 * Cenas de profundidade com CSS 3D (sem WebGL: rodam igual na prévia do navegador e no render).
 * Cada quadro aceita uma `midia` do projeto; sem ela vira um cartão de cor com o `titulo`.
 */
type Quadro = { midia?: string; titulo?: string; rotulo?: string; inicio?: number };
const CARD_COLORS = [C.yellow, C.red, C.blue, C.paper];
const cardInk = (index: number) => (CARD_COLORS[index % CARD_COLORS.length] === C.blue || CARD_COLORS[index % CARD_COLORS.length] === C.red ? '#fff' : C.ink);

/** Um quadro de HQ (borda de tinta e sombra) com a mídia, ou cartão de cor com título. */
const Quadro3D: React.FC<{ quadro: Quadro; index: number; w: number; h: number; len: number; extra?: React.CSSProperties; fontSize?: number }> = ({ quadro, index, w, h, len, extra, fontSize }) => {
  const asset = useAsset(quadro.midia);
  return (
    <div style={{ position: 'absolute', width: w, height: h, border: `${Math.max(6, w / 90)}px solid ${C.ink}`, background: asset ? C.ink : CARD_COLORS[index % CARD_COLORS.length], boxShadow: `${w / 60}px ${w / 60}px 0 ${C.ink}`, overflow: 'hidden', backfaceVisibility: 'hidden', ...extra }}>
      {asset ? <Media asset={asset} len={len} motion="fixo" inicio={quadro.inicio} /> : quadro.titulo && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: w * 0.06, textAlign: 'center', fontFamily: ANTON, textTransform: 'uppercase', lineHeight: 1.05, color: cardInk(index), fontSize: fontSize ?? fit(quadro.titulo, w * 0.88, h * 0.34, 3) }}>{quadro.titulo}</div>}
      {quadro.rotulo && <div style={{ position: 'absolute', left: 0, top: 0, background: C.yellow, borderRight: `6px solid ${C.ink}`, borderBottom: `6px solid ${C.ink}`, padding: '6px 18px', fontFamily: ANTON, fontSize: Math.max(30, w / 14), color: C.ink }}>{quadro.rotulo}</div>}
    </div>
  );
};

/**
 * Carrossel 3D: os quadros orbitam em anel e a câmera para no destaque, que cresce à frente dos outros.
 * Serve para comparar várias obras, versões ou fases lado a lado sem cortar entre elas.
 */
export const Carrossel3D: React.FC<Base & { quadros: Quadro[]; destaque?: number; fundo?: Bg; tom?: string; legenda?: string }> = ({ len, quadros, destaque = 0, fundo = 'meio-tom', tom, legenda }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const list = quadros.slice(0, 6); const n = Math.max(1, list.length);
  const step = 360 / n; const lead = Math.min(n - 1, Math.max(0, destaque));
  const stopAt = Math.max(24, len * 0.62);
  // Gira rápido no começo e desacelera até o destaque ficar de frente (0°).
  const spin = interpolate(f, [0, stopAt], [-step * lead - 360, -step * lead], { ...clamp, easing: ease }) + Math.sin(f / 22) * 1.5;
  const w = V ? W * 0.62 : W * 0.3; const h = V ? w * 1.25 : w * 0.62; const radius = (w / 2) / Math.tan(Math.PI / Math.max(n, 3)) + w * 0.12;
  const zoom = anticipate(f, stopAt - 8, 18);
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ perspective: W * 1.1, perspectiveOrigin: '50% 45%' }}>
        <div style={{ position: 'absolute', left: W / 2, top: H * (V ? 0.4 : 0.46), transformStyle: 'preserve-3d', transform: `translateZ(${-radius - zoom * -radius * 0.55}px) rotateX(-6deg) rotateY(${spin}deg)` }}>
          {list.map((quadro, i) => {
            // Cada quadro gira de volta sobre si mesmo para ficar sempre de frente para a câmera (texto legível no anel inteiro).
            const around = i * step + spin; const depthLight = 0.5 + 0.5 * (1 + Math.cos((around * Math.PI) / 180)) / 2;
            return <Quadro3D key={i} quadro={quadro} index={i} w={w} h={h} len={len} extra={{ left: -w / 2, top: -h / 2, transform: `rotateY(${i * step}deg) translateZ(${radius}px) rotateY(${-around}deg)`, filter: `brightness(${depthLight})` }} />;
          })}
        </div>
      </AbsoluteFill>
      {legenda && f >= stopAt && <div style={{ position: 'absolute', left: 0, right: 0, bottom: V ? H * 0.12 : 60, textAlign: 'center', transform: `scale(${pop(f, stopAt)})` }}><Punch size={V ? 90 : 84} color={C.yellow} split={4}>{legenda}</Punch></div>}
    </AbsoluteFill>
  );
};

/**
 * Túnel de quadros: a câmera voa por dentro de uma fila de quadros no espaço e atravessa o último,
 * onde a palavra de impacto estala. Dá sensação de avanço e escalada (etapas, camadas, descida).
 */
export const TunelQuadros: React.FC<Base & { quadros: Quadro[]; palavra?: string; fundo?: Bg; tom?: string }> = ({ len, quadros, palavra, fundo = 'solido', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const list = quadros.slice(0, 7); const n = Math.max(1, list.length);
  const gap = 900; const flyEnd = Math.max(20, len - (palavra ? 22 : 8));
  const travel = interpolate(f, [0, flyEnd], [0, gap * (n - 0.15)], { ...clamp, easing: (t: number) => 0.18 * t + 0.82 * ease(t) });
  const w = V ? W * 0.74 : W * 0.46; const h = V ? w * 1.2 : w * 0.58;
  const word = palavra ? pop(f, flyEnd - 2, 8) : 0;
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ perspective: 1000, perspectiveOrigin: '50% 50%' }}>
        {list.map((quadro, i) => {
          const z = i * -gap + travel - 200; // posição relativa à câmera
          if (z > 900) return null;
          const near = interpolate(z, [-gap * 2.6, -gap * 1.2, 500, 900], [0, 1, 1, 0], clamp);
          const sway = Math.sin(i * 1.7) * (V ? 70 : 150);
          return <Quadro3D key={i} quadro={quadro} index={i} w={w} h={h} len={len} extra={{ left: W / 2 - w / 2 + sway, top: H / 2 - h / 2 + Math.cos(i * 2.3) * 60, transform: `translateZ(${z}px) rotateZ(${(i % 2 ? 1 : -1) * 3}deg)`, opacity: near }} />;
        })}
      </AbsoluteFill>
      {palavra && f >= flyEnd - 2 && <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', display: 'flex', transform: `scale(${word})` }}><Punch size={fit(palavra, W - 160, V ? 260 : 300, 2)} color={C.yellow} split={5}>{palavra}</Punch></AbsoluteFill>}
    </AbsoluteFill>
  );
};

/**
 * Cubo giratório: cada face é uma ideia, mídia ou cartão; o cubo gira 90° para a próxima face com um solavanco
 * de stop motion. Bom para listas curtas e viradas “por outro lado…” sem cortar a cena.
 */
export const CuboRevelacao: React.FC<Base & { faces: Quadro[]; fundo?: Bg; tom?: string }> = ({ len, faces, fundo = 'halftone', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const list = faces.slice(0, 4); const n = Math.max(2, list.length);
  const hold = Math.max(14, Math.floor(len / n));
  const k = Math.min(n - 1, Math.floor(f / hold)); const local = f - k * hold;
  // O cubo recua um pouco, gira rápido, passa do ponto e assenta (antecipação + estouro).
  const turn = anticipate(local, 0, 12);
  const angle = k === 0 ? 0 : -((k - 1) + turn) * 90;
  const size = V ? W * 0.74 : H * 0.7; const depth = size / 2;
  const intro = interpolate(f, [0, 8], [0.6, 1], { ...clamp, easing: ease });
  const wobble = Math.sin(f / 14) * 4;
  return (
    <AbsoluteFill>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ perspective: 1600, perspectiveOrigin: '50% 50%', alignItems: 'center', justifyContent: 'center', display: 'flex' }}>
        <div style={{ width: size, height: size, position: 'relative', transformStyle: 'preserve-3d', transform: `scale(${intro}) translateZ(${-depth}px) rotateX(${-12 + wobble}deg) rotateY(${angle}deg)` }}>
          {list.map((face, i) => <Quadro3D key={i} quadro={face} index={i} w={size} h={size} len={len} extra={{ left: 0, top: 0, transform: `rotateY(${i * 90}deg) translateZ(${depth}px)`, backfaceVisibility: 'hidden' }} fontSize={fit(face.titulo || '', size * 0.84, size * 0.2, 4)} />)}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const SCENES_PROFUNDIDADE: Record<string, React.FC<any>> = { carrossel3d: Carrossel3D, tunelQuadros: TunelQuadros, cuboRevelacao: CuboRevelacao };
