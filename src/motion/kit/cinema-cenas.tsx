import React from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame } from 'remotion';
import { Img } from './stage';
import { ANTON, C, LuzCinema, TextoBrilho, anticipate, ease, pop, shake } from './fx';
import { Faixas } from './cinema';
import { Background, Base, Bg, Media, clamp, color, fit, useAsset, useStage } from './stage';
import { rimLight } from './personagens-png';
import { Rastro } from './movimento';

/** Cenas de cinema que dão ritmo entre capítulos: `hudGame` (confronto/tensão em barras de vida) e `inserto` (cartão sobre fundo desfocado). */
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));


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

export type Lutador = { nome: string; midia?: string; retrato?: string; cor?: string; vida?: number; virar?: boolean };
export type Golpe = { at: number; de: 'esquerda' | 'direita'; texto?: string; dano?: number };

/** Golpes normalizados: números viram golpes alternados (esquerda começa); fração 0–1 do beat, em ordem. */
export const prepararGolpes = (golpes: Array<number | Partial<Golpe>> | undefined): Golpe[] => {
  const lista = golpes?.length ? golpes : [{ at: 0.5, de: 'esquerda' as const, texto: 'POW' }, { at: 0.64, de: 'direita' as const, texto: 'KRAK' }, { at: 0.78, de: 'esquerda' as const, texto: 'BAM' }];
  return lista.map((g, i) => typeof g === 'number' ? { at: g, de: i % 2 ? 'direita' : 'esquerda' } as Golpe : { at: Number(g.at ?? 0.5), de: g.de === 'direita' ? 'direita' : 'esquerda', texto: g.texto, dano: g.dano } as Golpe)
    .map(g => ({ ...g, at: lim(g.at, 0.3, 0.95) })).sort((a, b) => a.at - b.at).slice(0, 8);
};

/** Vida de cada lado no quadro `f`: cada golpe recebido tira sua parte (ou `dano`) até a vida final; a barra branca de dano vem atrás. */
export const vidaNoQuadro = (f: number, golpes: Array<Golpe & { q: number }>, lado: 0 | 1, final: number) => {
  const recebidos = golpes.filter(g => (g.de === 'esquerda' ? 1 : 0) === lado);
  if (!recebidos.length) return { v: lim(final, 0, 1), chip: lim(final, 0, 1) };
  const livre = recebidos.filter(g => g.dano == null); const fixo = recebidos.reduce((s, g) => s + (g.dano ?? 0), 0);
  const parte = livre.length ? Math.max(0, 1 - lim(final, 0, 1) - fixo) / livre.length : 0;
  let v = 1; let chip = 1;
  recebidos.forEach(g => { const d = g.dano ?? parte; v -= d * lim((f - g.q) / 3, 0, 1); chip -= d * lim((f - g.q - 12) / 14, 0, 1); });
  return { v: lim(v, 0, 1), chip: lim(chip, 0, 1) };
};

/** Estouro de impacto de HQ: estrela de pontas irregulares amarela com contorno de tinta e a onomatopeia por cima. */
const Estouro: React.FC<{ x: number; y: number; size: number; k: number; texto?: string; seed: string }> = ({ x, y, size, k, texto, seed }) => {
  if (k <= 0 || k >= 1) return null;
  const s = interpolate(k, [0, 0.18, 0.3, 1], [0.2, 1.25, 1, 1.08], clamp); const o = interpolate(k, [0, 0.05, 0.7, 1], [0, 1, 1, 0], clamp);
  const pontas = 14; const pts = Array.from({ length: pontas * 2 }, (_, i) => { const r = i % 2 ? 0.48 : 0.62 + random(`${seed}-${i}`) * 0.38; const a = (i / (pontas * 2)) * Math.PI * 2; return `${(50 + Math.cos(a) * r * 50).toFixed(1)},${(50 + Math.sin(a) * r * 50).toFixed(1)}`; }).join(' ');
  return (
    <div data-estouro style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size, transform: `scale(${s.toFixed(3)}) rotate(${(random(seed) * 30 - 15).toFixed(1)}deg)`, opacity: o }}>
      <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
        <polygon points={pts} fill={C.yellow} stroke={C.ink} strokeWidth={3.5} strokeLinejoin="round" />
        <polygon points={pts} fill={C.red} transform="translate(50 50) scale(.62) translate(-50 -50)" />
      </svg>
      {texto && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: ANTON, fontSize: size * 0.26, color: '#fff', textTransform: 'uppercase', WebkitTextStroke: `${(size * 0.012).toFixed(1)}px ${C.ink}`, textShadow: `${size * 0.015}px ${size * 0.02}px 0 ${C.ink}`, transform: 'rotate(-8deg)' }}>{texto}</div>}
    </div>
  );
};

/**
 * Confronto de jogo de luta (`hudGame`): dois lutadores frente a frente, cada um num lado (PNG recortado com contraluz na sua cor),
 * com o HUD de jogo de luta em cima: retrato, nome, barra de vida segmentada e o relógio no meio. Roteiro fixo do beat:
 * 1) degraus de pixel abrem, os lutadores entram com antecipação e um VS gigante bate no centro (clarão e tremor);
 * 2) ROUND e FIGHT! estouram; 3) cada golpe: quem ataca recua, avança e acerta; a câmera dá um soco no ponto de contato,
 * a tela treme, sai um estouro de HQ com a onomatopeia, quem apanha pisca branco e recua, e a barra cai (a branca de dano vem atrás);
 * 4) se a vida de um lado zera, K.O. em neon com o perdedor em cinza; os degraus de pixel fecham.
 */
export const HudGame: React.FC<Base & { esquerda: Lutador; direita: Lutador; rodada?: string; texto?: string; golpes?: Array<number | Partial<Golpe>>; final?: string; tempo?: number; fundo?: Bg; tom?: string }> = ({ len, esquerda, direita, rodada = 'ROUND 1', texto = 'FIGHT!', golpes, final, tempo = 99, fundo = 'grade-neon', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const lados = [esquerda || { nome: 'P1' }, direita || { nome: 'P2' }];
  const cores = lados.map((l, i) => color(l.cor, i ? C.red : C.blue));
  const pngs = [useAsset(lados[0].midia), useAsset(lados[1].midia)];
  const retratos = [useAsset(lados[0].retrato || lados[0].midia), useAsset(lados[1].retrato || lados[1].midia)];
  const gs = prepararGolpes(golpes).map(g => ({ ...g, q: Math.round(g.at * len) }));
  const hits = gs.map(g => g.q);
  // Tempos do roteiro (quadros), proporcionais ao beat.
  const tVs = Math.round(Math.min(14, len * 0.08)); const tRound = Math.round(len * 0.24); const tFight = Math.round(len * 0.33); const tFimFight = Math.round(len * 0.44);
  const fechar = len - Math.min(14, Math.round(len * 0.1));
  const aberta = interpolate(f, [0, Math.min(16, len * 0.1)], [0, 1], clamp) * (1 - interpolate(f, [fechar, len], [0, 1], clamp));
  const vidas = lados.map((l, i) => vidaNoQuadro(f, gs, i as 0 | 1, l.vida ?? (i ? 0.25 : 0.6)));
  const perdedor = lados.findIndex(l => (l.vida ?? 1) <= 0.001);
  const ultimo = hits.length ? hits[hits.length - 1] : len;
  const ko = perdedor >= 0 && f >= ultimo + 6; const textoFinal = perdedor >= 0 ? (final || 'K.O.') : final;
  // Geometria (margens seguras nos dois formatos).
  const m = W * (V ? 0.05 : 0.035);
  const altura = H * (V ? 0.27 : 0.74); const chao = H * (V ? 0.8 : 0.95);
  // 9:16: os lutadores se empilham na diagonal (um acima à esquerda, outro abaixo à direita) em vez de se espremerem lado a lado.
  const chaos = [V ? H * 0.5 : chao, V ? H * 0.84 : chao];
  const baseX = [W * (V ? 0.34 : 0.28), W * (V ? 0.66 : 0.72)];
  const contato = { x: W / 2, y: V ? (chaos[0] + chaos[1]) / 2 - altura * 0.62 : chao - altura * 0.62 };
  // Câmera: entra de perto, empurra devagar, procura quem ataca e dá um soco em cada golpe.
  const atual = [...gs].reverse().find(g => f >= g.q - 10);
  const foco = atual && f < atual.q + 18 ? (atual.de === 'esquerda' ? -1 : 1) : 0;
  const focoK = atual ? interpolate(f - atual.q, [-10, 0, 10, 24], [0, 1, 1, 0], clamp) : 0;
  const soco = hits.reduce((s, h) => s + interpolate(f - h, [0, 2, 8, 16], [0, 0.11, -0.015, 0], clamp), 0);
  const cam = { z: interpolate(f, [0, 20], [1.18, 1], { ...clamp, easing: ease }) + interpolate(f, [0, len], [0, 0.06], clamp) + soco + (ko ? interpolate(f, [ultimo + 6, len], [0, 0.12], clamp) : 0), x: foco * W * 0.035 * focoK + Math.sin(f / 37) * 4, y: Math.cos(f / 43) * 3 };
  const plano = (d: number): React.CSSProperties => ({ transformOrigin: `50% ${(contato.y / H) * 100}%`, transform: `scale(${(1 + (cam.z - 1) * d).toFixed(4)}) translate(${(-cam.x * d).toFixed(1)}px, ${(-cam.y * d).toFixed(1)}px)` });
  // Ataque: recua (antecipação), dispara até o contato e volta; quem apanha pisca e é empurrado.
  const deslocamento = (i: number, q = f) => {
    const dir = i ? -1 : 1; let dx = 0; let branco = 0;
    gs.forEach(g => {
      const atk = (g.de === 'esquerda' ? 0 : 1) === i; const d = q - g.q;
      if (atk) dx += dir * W * interpolate(d, [-9, -4, 0, 4, 16], [0, -0.04, V ? 0.12 : 0.17, V ? 0.11 : 0.16, 0], { ...clamp, easing: Easing.inOut(Easing.quad) });
      else { dx += -dir * W * interpolate(d, [0, 3, 18], [0, V ? 0.03 : 0.05, 0], { ...clamp, easing: Easing.out(Easing.cubic) }); branco = Math.max(branco, interpolate(d, [0, 1, 5], [0, 1, 0], clamp)); }
    });
    const entra = anticipate(q, 2 + i * 3, 18);
    return { dx: dx + (1 - entra) * -dir * W * 0.45, branco, entra };
  };
  const vs = pop(f, tVs, 12) * (1 - interpolate(f, [tRound - 6, tRound], [0, 1], clamp));
  const roundK = f >= tRound && f < tFight ? pop(f, tRound, 10) : 0;
  const fightK = f >= tFight && f < tFimFight ? pop(f, tFight, 10) : 0;
  const fightSai = f >= tFight ? interpolate(f, [tFimFight - 8, tFimFight], [0, 1], clamp) : 0;
  const koK = ko || (textoFinal && f >= ultimo + 6) ? pop(f, ultimo + 6, 14) : 0;
  const relogio = Math.max(0, Math.round(tempo - interpolate(f, [tFight, len], [0, Math.min(tempo, 12)], clamp)));
  // HUD
  const timerW = V ? W * 0.13 : W * 0.075; const gap = W * 0.012; const barW = (W - 2 * m - timerW - 2 * gap) / 2; const barH = V ? 40 : 56; const ret = barH * 1.75;
  const hudY = V ? H * 0.06 : H * 0.055;
  const barra = (i: number) => {
    const l = lados[i]; const { v, chip } = vidas[i]; const baixo = v < 0.3; const cor = baixo ? C.red : cores[i];
    const entra = anticipate(f, 4 + i * 3, 14); const piscar = baixo && f % 10 < 5;
    const x = i ? W - m - barW : m;
    return (
      <div key={i} data-hud-barra={i} style={{ position: 'absolute', left: x, top: hudY, width: barW, opacity: lim(entra * 1.5, 0, 1), transform: `translateY(${((1 - lim(entra, 0, 1.05)) * -H * 0.15).toFixed(1)}px)` }}>
        <div style={{ display: 'flex', flexDirection: i ? 'row-reverse' : 'row', alignItems: 'flex-start', gap: barH * 0.35 }}>
          <div style={{ width: ret, height: ret, flex: 'none', border: `5px solid ${C.ink}`, outline: `3px solid ${cores[i]}`, background: `radial-gradient(circle at 50% 30%, ${cores[i]}, ${C.ink})`, overflow: 'hidden', boxShadow: `0 0 18px ${cores[i]}aa, 6px 6px 0 ${C.ink}`, filter: ko && perdedor === i ? 'grayscale(1) brightness(.7)' : undefined }}>
            {retratos[i] && <Img src={retratos[i]!.src} style={{ width: '100%', height: '170%', objectFit: 'cover', objectPosition: '50% 0%', transform: i && l.virar !== false ? 'scaleX(-1)' : undefined }} />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ position: 'relative', height: barH, background: '#15151d', border: `4px solid #fff`, boxShadow: `0 0 0 4px ${C.ink}, 0 0 22px ${cor}88`, transform: `skewX(${i ? 14 : -14}deg)`, overflow: 'hidden' }}>
              <div style={{ position: 'absolute', top: 0, bottom: 0, [i ? 'right' : 'left']: 0, width: `${chip * 100}%`, background: '#fff' }} />
              <div data-vida={v.toFixed(3)} style={{ position: 'absolute', top: 0, bottom: 0, [i ? 'right' : 'left']: 0, width: `${v * 100}%`, background: `linear-gradient(to bottom, ${cor}, ${cor} 55%, ${C.ink}55)`, opacity: piscar ? 0.55 : 1 }} />
              {Array.from({ length: 9 }, (_, k) => <div key={k} style={{ position: 'absolute', top: 0, bottom: 0, left: `${((k + 1) / 10) * 100}%`, width: 3, background: '#15151d' }} />)}
            </div>
            <div style={{ marginTop: barH * 0.2, textAlign: i ? 'right' : 'left', whiteSpace: 'nowrap', overflow: 'visible' }}>
              <TextoBrilho size={Math.min(barH * 1.15, fit(l.nome, barW - ret, barH * 1.15, 1))} luz={cores[i]} brilho={0.75} piscar={false}>{l.nome}</TextoBrilho>
            </div>
          </div>
        </div>
      </div>
    );
  };
  const lutador = (i: number) => {
    const png = pngs[i]; const { dx, branco, entra } = deslocamento(i); const l = lados[i];
    // Rastro do golpe: borrão horizontal proporcional à velocidade do avanço (no espelhado, o eixo é o mesmo).
    const veloc = dx - deslocamento(i, f - 1).dx;
    const ratio = png?.w && png?.h ? png.w / png.h : 0.6; const h = altura; const w = h * ratio;
    const x = baseX[i] + dx; const respira = 1 + Math.sin(f / 9 + i * 2) * 0.012; const caido = ko && perdedor === i;
    const filtro = `${rimLight(cores[i], h)} brightness(${(1 + branco * 2.2).toFixed(2)})${caido ? ' grayscale(1) brightness(.55)' : ''}`;
    return (
      <React.Fragment key={i}>
        <div style={{ position: 'absolute', left: x - w * 0.6, top: chaos[i] - h * 0.03, width: w * 1.2, height: h * 0.06, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,.8), transparent 70%)', opacity: lim(entra, 0, 1) }} />
        <div style={{ position: 'absolute', left: x - h * 0.5, top: chaos[i] - h * 1.0, width: h, height: h, borderRadius: '50%', background: `radial-gradient(circle, ${cores[i]}66, transparent 65%)`, filter: 'blur(12px)', opacity: caido ? 0.2 : 0.9 }} />
        <div data-lutador={i} style={{ position: 'absolute', left: x - w / 2, top: chaos[i] - h, width: w, height: h, transformOrigin: '50% 100%', transform: `${i && l.virar !== false ? 'scaleX(-1) ' : ''}scaleY(${respira.toFixed(4)}) rotate(${(caido ? interpolate(f, [ultimo, ultimo + 12], [0, i ? 8 : -8], clamp) : 0).toFixed(2)}deg)`, filter: filtro, opacity: lim(entra * 1.6, 0, 1) }}>
          <Rastro dx={veloc} forca={0.3} style={{ width: '100%', height: '100%' }}>{png ? <Img src={png.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} /> : <div style={{ width: '100%', height: '100%', borderRadius: '45% 45% 18% 18%', background: `linear-gradient(to top, ${C.ink}, ${cores[i]})` }} />}</Rastro>
        </div>
      </React.Fragment>
    );
  };
  const centroTexto = (t: string, k: number, luz: string, extra = '') => k > 0 && (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', display: 'flex' }}>
      <div style={{ transform: `translateY(${(V ? -H * 0.05 : -H * 0.04).toFixed(0)}px) scale(${k.toFixed(3)}) ${extra}`, textAlign: 'center' }}>
        <TextoBrilho size={fit(t, W * 0.78, V ? 260 : 330, 1)} luz={luz} brilho={1.15}>{t}</TextoBrilho>
      </div>
    </AbsoluteFill>
  );
  const flashes = [tVs, tFight, ...hits, ...(ko ? [ultimo + 6] : [])];
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: C.ink, transform: shake(f, [tVs, ...hits], 22) }}>
      <AbsoluteFill style={plano(0.35)}>
        <div style={{ position: 'absolute', inset: '-15%' }}><Background kind={fundo} tint={tom} /></div>
        <AbsoluteFill style={{ background: `linear-gradient(90deg, ${cores[0]}55 0%, transparent 42%, transparent 58%, ${cores[1]}55 100%)`, mixBlendMode: 'screen' }} />
      </AbsoluteFill>
      <AbsoluteFill style={plano(1)}>
        {centroTexto('VS', vs, C.yellow, 'rotate(-4deg)')}
        {[0, 1].map(lutador)}
        {gs.map((g, k) => <Estouro key={k} seed={`hit${k}`} x={contato.x + (g.de === 'esquerda' ? 1 : -1) * W * 0.06} y={contato.y} size={V ? W * 0.36 : H * 0.36} k={(f - g.q) / 16} texto={g.texto} />)}
      </AbsoluteFill>
      <AbsoluteFill style={plano(1.3)}>
        {Array.from({ length: 14 }, (_, i) => { const x = random(`hg-x${i}`) * W; const s = 5 + random(`hg-s${i}`) * 14; const yy = ((random(`hg-y${i}`) + f * (0.003 + random(`hg-v${i}`) * 0.004)) % 1.1) * H; return <div key={i} style={{ position: 'absolute', left: x, top: H - yy, width: s, height: s, borderRadius: '50%', background: cores[i % 2], opacity: 0.18 + random(`hg-o${i}`) * 0.25, filter: `blur(${(s / 3).toFixed(1)}px)` }} />; })}
      </AbsoluteFill>
      {centroTexto(rodada, roundK, C.yellow)}
      {centroTexto(texto, fightK * (1 - fightSai) + fightSai * 1.6 * (1 - fightSai), C.red, `rotate(-3deg)`)}
      {textoFinal && koK > 0 && centroTexto(textoFinal, koK, perdedor >= 0 ? C.red : C.yellow, 'rotate(-2deg)')}
      <LuzCinema de="cima" luz="#BFD8FF" forca={0.65} flashes={flashes} />
      {/* HUD fora da câmera: fica sempre enquadrado, por cima da vinheta. */}
      {[0, 1].map(barra)}
      <div data-hud-relogio style={{ position: 'absolute', left: W / 2 - timerW / 2, top: hudY - barH * 0.15, width: timerW, textAlign: 'center', opacity: lim(anticipate(f, 6, 14) * 1.5, 0, 1) }}>
        <TextoBrilho size={barH * 2} luz={C.yellow} brilho={0.8} piscar={false}>{String(relogio)}</TextoBrilho>
      </div>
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
