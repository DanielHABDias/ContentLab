import React from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame } from 'remotion';
import { ANTON, C, LuzCinema, TextoBrilho, anticipate, ease, pop } from './fx';
import { Faixas, LetrasQueda } from './cinema';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';

/**
 * Abertura de capítulo: o número do capítulo GIGANTE em contorno de tinta com meio-tom dentro, atrás de tudo e andando
 * devagar (parallax); a palavra CAPÍTULO acende em neon, o título cai letra a letra e a linha do tempo dos capítulos embaixo
 * mostra onde estamos (os anteriores acesos, o atual carregando). Com `midia`, a cena da obra entra como uma tira de filme
 * inclinada atrás do título. Faixas de cinema entram e, no fim, a câmera mergulha no número e entrega ao próximo beat.
 */
export const Capitulo: React.FC<Base & { numero: number; titulo: string; subtitulo?: string; total?: number; midia?: string; inicio?: number; cor?: string; fundo?: Bg; tom?: string; mergulho?: boolean }> = ({ len, numero = 1, titulo, subtitulo, total, midia, inicio, cor, fundo = 'gradiente', tom = '#12081f', mergulho = true }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const luz = color(cor, C.yellow); const asset = useAsset(midia);
  const n = Math.max(1, Math.min(12, Math.round(total || 0))); const atual = Math.max(1, Math.round(numero));
  const entra = anticipate(f, 0, 18);
  const push = 1 + interpolate(f, [0, len], [0, 0.06], { ...clamp, easing: ease });
  const fimMerg = mergulho ? interpolate(f, [len - 12, len], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const numSize = H * (V ? 0.62 : 1.05);
  const tituloSize = fit(titulo, W * (V ? 0.86 : 0.72), V ? 170 : 190, 2);
  const yTitulo = H * (V ? 0.44 : 0.5);
  const carrega = interpolate(f, [len * 0.3, len * 0.85], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: C.ink }}>
      <AbsoluteFill style={{ transform: `scale(${(1.12 * (1 + (push - 1) * 0.3)).toFixed(4)})` }}><Background kind={fundo} tint={tom} /></AbsoluteFill>
      {/* Número gigante (plano distante), contorno de tinta + meio-tom dentro; no mergulho cresce até encher a tela. */}
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', display: 'flex', transform: `translateX(${(V ? 0 : W * 0.18) - f * 0.25}px) scale(${((0.92 + 0.08 * Math.min(1, entra)) * push * (1 + fimMerg * 7)).toFixed(4)})`, opacity: 1 - fimMerg * 0.2 }}>
        <div data-capitulo-numero style={{ fontFamily: ANTON, fontSize: numSize, lineHeight: 0.9, color: 'transparent', WebkitTextStroke: `${(numSize * 0.012).toFixed(1)}px ${luz}`, backgroundImage: `radial-gradient(${luz}66 32%, transparent 36%)`, backgroundSize: `${(numSize * 0.035).toFixed(0)}px ${(numSize * 0.035).toFixed(0)}px`, WebkitBackgroundClip: 'text', backgroundClip: 'text', filter: `drop-shadow(0 0 ${(numSize * 0.03).toFixed(1)}px ${luz}88)` }}>{String(atual).padStart(2, '0')}</div>
      </AbsoluteFill>
      {/* Tira de filme com a cena da obra (plano do meio). */}
      {asset && <div style={{ position: 'absolute', left: V ? -W * 0.1 : -W * 0.05, right: V ? -W * 0.1 : -W * 0.05, top: yTitulo - H * (V ? 0.09 : 0.14), height: H * (V ? 0.18 : 0.28), transform: `rotate(-4deg) translateX(${((1 - Math.min(1, entra)) * W * 0.4 - f * 0.8).toFixed(1)}px)`, background: '#000', borderTop: `${(H * 0.012).toFixed(1)}px dashed #e9dcc0`, borderBottom: `${(H * 0.012).toFixed(1)}px dashed #e9dcc0`, opacity: 0.55, overflow: 'hidden' }}>
        <AbsoluteFill style={{ filter: 'saturate(.7) contrast(1.1) brightness(.8)' }}><Media asset={asset} len={len} inicio={inicio} motion="panoramica" /></AbsoluteFill>
      </div>}
      <AbsoluteFill style={{ transform: `scale(${(push * (1 + fimMerg * 0.6)).toFixed(4)})`, opacity: 1 - fimMerg }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: yTitulo - tituloSize * 1.25, textAlign: 'center', transform: `scale(${pop(f, 4, 12).toFixed(3)})` }}>
          <TextoBrilho size={V ? 64 : 58} luz={luz} brilho={0.8} style={{ letterSpacing: V ? 16 : 18 }}>{`CAPÍTULO ${atual}`}</TextoBrilho>
        </div>
        <div style={{ position: 'absolute', left: W * 0.07, right: W * 0.07, top: yTitulo - tituloSize * 0.5, textAlign: 'center' }}>
          <LetrasQueda texto={titulo} size={tituloSize} cor="#FFF7E8" at={10} atraso={2} style={{ textShadow: `0 0 ${(tituloSize * 0.08).toFixed(1)}px ${luz}, 0 ${(tituloSize * 0.06).toFixed(1)}px 0 rgba(0,0,0,.5)` }} />
        </div>
        {subtitulo && <div style={{ position: 'absolute', left: 0, right: 0, top: yTitulo + tituloSize * (V ? 1.25 : 0.75), textAlign: 'center', transform: `scale(${pop(f, 26, 10).toFixed(3)})` }}><TextoBrilho size={V ? 56 : 48} luz={C.blue} brilho={0.6} piscar={false}>{subtitulo}</TextoBrilho></div>}
        {/* Linha do tempo dos capítulos: anteriores acesos, o atual carregando. */}
        {n > 1 && <div data-capitulo-trilha style={{ position: 'absolute', left: W * (V ? 0.1 : 0.2), right: W * (V ? 0.1 : 0.2), top: H * (V ? 0.72 : 0.78), display: 'flex', gap: W * 0.008, transform: `translateY(${((1 - Math.min(1, anticipate(f, 14, 14))) * H * 0.1).toFixed(1)}px)` }}>
          {Array.from({ length: n }, (_, i) => { const pronto = i + 1 < atual; const agora = i + 1 === atual; return (
            <div key={i} style={{ flex: 1, height: H * 0.024, border: `${Math.max(2, H * 0.003).toFixed(1)}px solid ${pronto || agora ? luz : `${luz}55`}`, position: 'relative', overflow: 'hidden', boxShadow: agora ? `0 0 ${(H * 0.012).toFixed(1)}px ${luz}` : 'none' }}>
              <div style={{ position: 'absolute', inset: 0, width: `${(pronto ? 1 : agora ? carrega : 0) * 100}%`, background: luz }} />
            </div>
          ); })}
        </div>}
      </AbsoluteFill>
      {Array.from({ length: 14 }, (_, i) => { const x = random(`cp-x${i}`) * W; const s = 4 + random(`cp-s${i}`) * 12; const yy = ((random(`cp-y${i}`) + f * (0.002 + random(`cp-v${i}`) * 0.003)) % 1.1) * H; return <div key={i} style={{ position: 'absolute', left: x, top: H - yy, width: s, height: s, borderRadius: '50%', background: luz, opacity: 0.12 + random(`cp-o${i}`) * 0.25, filter: `blur(${(s / 3).toFixed(1)}px)` }} />; })}
      <LuzCinema de="cima" luz={luz} forca={0.7} flashes={[10]} />
      <Faixas progresso={interpolate(f, [2, 14], [0, 1], clamp) * (1 - fimMerg)} />
      {mergulho && <AbsoluteFill style={{ background: luz, opacity: interpolate(f, [len - 4, len], [0, 0.85], clamp), pointerEvents: 'none' }} />}
    </AbsoluteFill>
  );
};

export const SCENES_CAPITULO: Record<string, React.FC<any>> = { capitulo: Capitulo };
