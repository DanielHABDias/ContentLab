import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, random, useCurrentFrame } from 'remotion';
import { ANTON, C, LuzCinema, TextoBrilho, anticipate, pop, shake } from './fx';
import { Faixas } from './cinema';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';

/** Cenas de cinema que dão ritmo entre capítulos: `hudGame` (confronto/tensão em barras de vida) e `inserto` (cartão sobre fundo desfocado). */
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type Lutador = { nome: string; vida?: number; midia?: string; cor?: string };

/**
 * Transição em degraus de pixel: uma grade de blocos que some (ou volta) em ordem aleatória, em poucos degraus secos,
 * como a tela de um jogo. `p` vai de 0 (tudo coberto) a 1 (tudo aberto).
 */
export const PixelDegraus: React.FC<{ p: number; cor?: string; colunas?: number; degraus?: number }> = ({ p, cor = '#0B0B10', colunas = 16, degraus = 7 }) => {
  const { W, H } = useStage();
  if (p >= 1) return null;
  const size = W / colunas; const linhas = Math.ceil(H / size);
  const passo = Math.floor(p * degraus) / degraus;
  const blocos: React.ReactNode[] = [];
  for (let y = 0; y < linhas; y++) for (let x = 0; x < colunas; x++) {
    if (random(`px-${x}-${y}`) >= passo) blocos.push(<div key={`${x}-${y}`} style={{ position: 'absolute', left: x * size, top: y * size, width: size + 1, height: size + 1, background: cor }} />);
  }
  return <AbsoluteFill data-pixel-degraus style={{ pointerEvents: 'none', zIndex: 800 }}>{blocos}</AbsoluteFill>;
};

/**
 * HUD de jogo de luta: duas barras de vida segmentadas, com retrato opcional, e um texto neon no centro (ROUND, FIGHT, KO).
 * A vida desce em golpes (a barra branca de dano segue atrás com atraso); com pouca vida a barra fica vermelha e pisca.
 * A cena abre e fecha com a transição em degraus de pixel, sobre a grade-neon. Virada de capítulo, confronto, tensão.
 */
export const HudGame: React.FC<Base & { esquerda: Lutador; direita: Lutador; texto?: string; rotulo?: string; fundo?: Bg; tom?: string; golpes?: number[] }> = ({ len, esquerda, direita, texto = 'FIGHT', rotulo, fundo = 'grade-neon', tom, golpes }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const lados = [esquerda, direita];
  const entra = Math.min(18, len * 0.2); const sai = len - Math.min(14, len * 0.15);
  const aberta = interpolate(f, [0, entra], [0, 1], clamp) * (1 - interpolate(f, [sai, len], [0, 1], clamp));
  const hits = (golpes?.length ? golpes : [0.3, 0.5, 0.7]).map(t => Math.round(len * t));
  const queda = (alvo: number, lado: number) => { // vida em fração: cada golpe tira um pedaço até o valor final
    const finais = lim(alvo, 0, 1); const total = 1 - finais; const dano = hits.map((h, i) => ({ h: h + lado * 3, parte: total * ((i + 1) / hits.length - i / hits.length) }));
    let v = 1; let chip = 1;
    dano.forEach(({ h, parte }) => { v -= parte * lim((f - h) / 4, 0, 1); chip -= parte * lim((f - h - 10) / 12, 0, 1); });
    return { v: lim(v, 0, 1), chip: lim(chip, 0, 1) };
  };
  const barW = V ? W * 0.84 : W * 0.38; const barH = V ? 54 : 58; const seg = 10;
  const textoK = pop(f, Math.round(entra), 10);
  const piscar = f % 10 < 5;
  const barra = (l: Lutador, i: number) => {
    const { v, chip } = queda(l.vida ?? 0.5, i); const baixo = v < 0.3; const tom1 = baixo ? C.red : color(l.cor, C.yellow);
    const retrato = useAsset(l.midia);
    const x = V ? W * 0.08 : i ? W - W * 0.04 - barW : W * 0.04; const y = V ? H * (0.1 + i * 0.52) : H * 0.08;
    const delta = anticipate(f, 2 + i * 3, 14);
    return (
      <div key={i} data-hud-barra={i} style={{ position: 'absolute', left: x, top: y, width: barW, opacity: lim(delta * 1.5, 0, 1), transform: `translateX(${(1 - lim(delta, 0, 1.05)) * (i ? 1 : -1) * W * 0.3}px)` }}>
        <div style={{ display: 'flex', flexDirection: i ? 'row-reverse' : 'row', alignItems: 'center', gap: 16, marginBottom: 10 }}>
          {retrato && <div style={{ width: barH * 1.6, height: barH * 1.6, border: `6px solid ${tom1}`, overflow: 'hidden', background: C.ink, boxShadow: `0 0 18px ${tom1}` }}><Media asset={retrato} len={len} motion="fixo" /></div>}
          <TextoBrilho size={barH * 1.1} luz={tom1} brilho={0.8} piscar={false}>{l.nome}</TextoBrilho>
        </div>
        <div style={{ position: 'relative', height: barH, border: `6px solid #fff`, background: '#14141c', transform: i ? 'scaleX(-1)' : undefined, boxShadow: `0 0 22px ${tom1}88` }}>
          <div style={{ position: 'absolute', inset: 0, width: `${chip * 100}%`, background: '#fff' }} />
          <div data-vida={v.toFixed(3)} style={{ position: 'absolute', inset: 0, width: `${v * 100}%`, background: tom1, opacity: baixo ? (piscar ? 1 : 0.6) : 1 }} />
          {Array.from({ length: seg - 1 }, (_, k) => <div key={k} style={{ position: 'absolute', top: 0, bottom: 0, left: `${((k + 1) / seg) * 100}%`, width: 5, background: '#14141c' }} />)}
        </div>
      </div>
    );
  };
  return (
    <AbsoluteFill style={{ overflow: 'hidden', transform: shake(f, hits, 14) }}>
      <Background kind={fundo} tint={tom} />
      {lados.map(barra)}
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center' }}>
        <div style={{ transform: `scale(${textoK}) rotate(-3deg)`, textAlign: 'center' }}>
          <TextoBrilho size={fit(texto, W * 0.8, V ? 320 : 380, 1)} luz={C.red} nucleo="branco" brilho={1.1}>{texto}</TextoBrilho>
          {rotulo && <div style={{ marginTop: 18 }}><TextoBrilho size={V ? 70 : 64} luz={C.yellow} brilho={0.7} piscar={false}>{rotulo}</TextoBrilho></div>}
        </div>
      </AbsoluteFill>
      <LuzCinema de="cima" luz="#9CC8FF" forca={0.7} flashes={hits} halftone />
      <PixelDegraus p={aberta} />
    </AbsoluteFill>
  );
};

/**
 * Inserto: um cartão (flashback, vídeo vertical, print, recorte de jornal) flutuando sobre uma cópia desfocada e escurecida da
 * própria mídia. O cartão entra com antecipação, tem sombra projetada, balança em 2.5D e a câmera empurra devagar.
 * `estilo`: `cartao` (padrão), `flashback` (sépia, grão e faixas de cinema) ou `vertical` (cartão em pé, para vídeo de celular).
 */
export const Inserto: React.FC<Base & { midia: string; rotulo?: string; estilo?: 'cartao' | 'flashback' | 'vertical'; inicio?: number; giro?: number; fundo?: Bg; tom?: string }> = ({ len, midia, rotulo, estilo = 'cartao', inicio, giro = -2.5, fundo, tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia);
  const entra = anticipate(f, 2, 16);
  const retrato = estilo === 'vertical' || Boolean(asset?.w && asset?.h && asset.h > asset.w * 1.1);
  const razao = asset?.w && asset?.h ? asset.w / asset.h : retrato ? 9 / 16 : 16 / 9;
  const maxH = H * (V ? (retrato ? 0.62 : 0.5) : 0.8); const maxW = W * (V ? 0.86 : retrato ? 0.5 : 0.62);
  const cartaoH = Math.min(maxH, maxW / razao); const cartaoW = cartaoH * razao;
  const push = 1 + interpolate(f, [0, len], [0, 0.06], clamp);
  const balanco = Math.sin(f / 34) * 1.4;
  const flash = estilo === 'flashback';
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${(1.12 + (1 - lim(entra, 0, 1)) * 0.1).toFixed(3)}) translateX(${(-f * 0.12).toFixed(1)}px)` }}>
        {fundo ? <Background kind={fundo} tint={tom} /> : <AbsoluteFill style={{ background: C.ink }} />}
        {asset && <AbsoluteFill style={{ filter: `blur(${V ? 26 : 34}px) brightness(.4) saturate(${flash ? 0.4 : 1.2})` }}><Media asset={asset} len={len} motion="entrar" inicio={inicio} /></AbsoluteFill>}
      </AbsoluteFill>
      <AbsoluteFill style={{ perspective: 1600, justifyContent: 'center', alignItems: 'center', display: 'flex', transform: `scale(${push.toFixed(4)})` }}>
        <div data-inserto-cartao style={{ position: 'relative', width: cartaoW, height: cartaoH, transform: `translateY(${((1 - lim(entra, 0, 1.1)) * H * 0.5).toFixed(1)}px) rotateY(${(balanco * 2).toFixed(2)}deg) rotateZ(${(giro * lim(entra, 0, 1) + balanco * 0.3).toFixed(2)}deg) scale(${lim(entra, 0, 1.08).toFixed(3)})` }}>
          <div style={{ position: 'absolute', inset: 0, transform: `translate(${cartaoW * 0.03}px, ${cartaoW * 0.045}px)`, background: 'rgba(0,0,0,.7)', filter: `blur(${cartaoW * 0.03}px)` }} />
          <div style={{ position: 'absolute', inset: 0, border: `${Math.max(6, cartaoW * 0.012)}px solid ${flash ? '#e9dcc0' : C.ink}`, background: C.ink, overflow: 'hidden', boxShadow: flash ? 'none' : `10px 10px 0 ${C.ink}` }}>
            <Media asset={asset} len={len} motion="entrar" inicio={inicio} style={flash ? { filter: 'sepia(.7) contrast(1.1) saturate(.8)' } : undefined} />
            <AbsoluteFill style={{ background: 'linear-gradient(135deg, rgba(255,255,255,.18), transparent 38%, rgba(0,0,0,.25))' }} />
            {flash && <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, transparent 45%, rgba(40,20,0,.55))', mixBlendMode: 'multiply' }} />}
          </div>
          {rotulo && <div style={{ position: 'absolute', left: -cartaoW * 0.03, top: -cartaoW * 0.045, background: C.yellow, border: `6px solid ${C.ink}`, padding: '6px 22px', fontFamily: ANTON, fontSize: V ? 52 : 46, color: C.ink, textTransform: 'uppercase', transform: `rotate(-3deg) scale(${pop(f, 10, 9)})`, transformOrigin: 'left bottom' }}>{rotulo}</div>}
        </div>
      </AbsoluteFill>
      <LuzCinema de={flash ? 'cima' : 'esquerda'} luz={flash ? '#FFD9A0' : '#FFE9C2'} forca={0.8} flashes={[2]} />
      {flash && <Faixas progresso={f / 8} />}
    </AbsoluteFill>
  );
};

export const SCENES_CINEMA: Record<string, React.FC<any>> = { hudGame: HudGame, inserto: Inserto };
