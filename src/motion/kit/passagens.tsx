import React, { useId, useState } from 'react';
import { AbsoluteFill, Easing, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { ANTON, C, Flash } from './fx';
import { Extra, Extras } from './overlays';
import { FaixasBeat } from './cinema';
import { BackgroundSlot, ObraCtx, fit } from './stage';
import { InicioBeat } from './onda-sonora';
import { Moldura, MolduraObra, molduraDoBeat } from './moldura';
import { GlitchNox, Rastro, curvaEmpurrao } from './movimento';

/**
 * Transições entre beats (campo `transicao` do beat que ENTRA; o beat que sai fica montado alguns quadros por baixo):
 * - `fluida` (padrão): os elementos do beat que sai somem rápido e só o fundo fica; um fundo novo cruza por cima e,
 *   logo depois, os elementos do beat seguinte entram. Sem corte seco, sem flash e sem rush.
 * - `corte`: troca seca (com flash opcional).
 * - `empurrar` (wipe): a cena nova EMPURRA a anterior no mesmo plano (as duas andam juntas, coladas), com aceleração,
 *   overshoot leve e rastro de movimento na direção do empurrão. `direcao` = para onde o conteúdo anda.
 * - `glitch`: falha digital nas cores do Nox (canais vermelho/azul separados, faixas escorregando, blocos de cor).
 * - `janela` (track match): a palavra do beat anterior vira uma janela recortada no texto; a cena nova aparece dentro
 *   das letras e a janela cresce até ocupar a tela. Texto em `janela` ou a última palavra do título anterior.
 */
/** Beat do plano (contrato `contentlab-motion-v1`). */
export type Beat = { id: string; scene: string; at: number; duration: number; props?: Record<string, unknown>; sfx?: Array<{ name: string; at?: number; volume?: number }>; flash?: boolean; transicao?: Transicao; direcao?: Direcao; janela?: string; legenda?: boolean; extras?: Extra[]; faixas?: 'cinema' | 'ornamento'; obra?: string; espelhar?: boolean; moldura?: boolean | Moldura };
export type Transicao = 'fluida' | 'corte' | 'empurrar' | 'glitch' | 'janela';
export type Direcao = 'esquerda' | 'direita' | 'cima' | 'baixo';
/** Duração de cada transição em segundos (o beat anterior continua montado por baixo durante esse tempo). */
export const DURACAO_TRANSICAO: Record<Exclude<Transicao, 'corte'>, number> = { fluida: 10 / 30, empurrar: 16 / 30, glitch: 10 / 30, janela: 22 / 30 };
const VETOR: Record<Direcao, [number, number]> = { esquerda: [-1, 0], direita: [1, 0], cima: [0, -1], baixo: [0, 1] };
const lim01 = (v: number) => Math.max(0, Math.min(1, v));
const suave = Easing.inOut(Easing.cubic);

/** Linhas da palavra da janela, quebradas como o título gigante quebra (largura útil do quadro). */
const linhasJanela = (texto: string, size: number, largura: number) => {
  const linhas: string[] = []; let atual = '';
  for (const palavra of texto.split(/\s+/).filter(Boolean)) { const teste = atual ? `${atual} ${palavra}` : palavra; if (atual && teste.length * size * 0.56 > largura) { linhas.push(atual); atual = palavra; } else atual = teste; }
  if (atual) linhas.push(atual);
  return linhas;
};

/** Palavra da janela: `janela` do beat que entra ou o texto grande do beat que sai (última palavra do título, destaque, texto). */
export const palavraJanela = (beat: Beat, anterior?: Beat) => {
  if (beat.janela) return beat.janela.toUpperCase();
  const p = (anterior?.props || {}) as Record<string, unknown>;
  const palavras = Array.isArray(p.palavras) ? p.palavras as string[] : [];
  const texto = palavras.at(-1) || (typeof p.destaque === 'string' && p.destaque) || (typeof p.texto === 'string' && p.texto) || (typeof p.titulo === 'string' && p.titulo) || '';
  return String(texto).replace(/[.!?…]+$/, '').toUpperCase() || null;
};

/** Progresso da janela: segura 3 quadros no tamanho do título (a janela "acende"), depois cresce em escala exponencial (zoom uniforme). */
const escalaJanela = (k: number) => { const q = Easing.in(Easing.cubic)(lim01((k - 0.12) / 0.88)); return { q, s: Math.exp(Math.log(70) * q) }; };

/**
 * Janela em forma de texto: clipPath com as letras (Anton) no tamanho e no lugar da palavra do título, crescendo até cobrir a tela.
 * O beat que sai cresce na MESMA escala (a câmera entra na palavra), então as letras dele ficam sempre por baixo da janela.
 */
const JanelaTexto: React.FC<{ texto: string; titulo: boolean; k: number; children: React.ReactNode }> = ({ texto, titulo, k, children }) => {
  const { width: W, height: H } = useVideoConfig(); const V = H > W; const id = `janela-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const size = titulo ? fit(texto, W - 180, V ? 260 : 320, V ? 3 : 2) * 1.07 : fit(texto, W * 0.8, V ? 240 : 300, 2);
  const linhas = linhasJanela(texto, size, W - 340);
  const { q, s } = escalaJanela(k);
  const r = lim01((q - 0.5) / 0.5) * Math.hypot(W, H) * 0.55;
  // clipPath só aceita formas e texto (não <g>): a escala vai em cada <text>.
  const t = `translate(${W / 2} ${H / 2}) scale(${s.toFixed(4)}) translate(${-W / 2} ${-H / 2})`;
  const letras = (extra: Record<string, unknown> = {}) => linhas.map((linha, i) => <text key={i} transform={t} x={W / 2} y={H / 2 + (i - (linhas.length - 1) / 2) * size * 0.95} textAnchor="middle" dominantBaseline="central" fontFamily={ANTON} fontSize={size} letterSpacing={size * 0.01} {...extra}>{linha}</text>);
  return (
    <AbsoluteFill data-janela={texto}>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden><defs><clipPath id={id} clipPathUnits="userSpaceOnUse">{letras()}{r > 0 && <circle cx={W / 2} cy={H / 2} r={r} />}</clipPath></defs></svg>
      <AbsoluteFill style={{ clipPath: `url(#${id})` }}><AbsoluteFill style={{ transform: `scale(${(1.25 - 0.25 * q).toFixed(4)})` }}>{children}</AbsoluteFill></AbsoluteFill>
      <svg width={W} height={H} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 1 - q, filter: `drop-shadow(0 0 ${(size * 0.05).toFixed(1)}px ${C.yellow})` }} aria-hidden>{letras({ fill: 'none', stroke: C.yellow, strokeWidth: Math.max(3, size * 0.018), vectorEffect: 'non-scaling-stroke' })}</svg>
    </AbsoluteFill>
  );
};

type Passagem = { modo: Transicao; quadros: number; direcao: Direcao; janela?: string | null; titulo?: boolean };

/**
 * Embrulha um beat com a entrada (`entra`, nos primeiros quadros) e a saída (`sai`, nos quadros extras depois de `len`,
 * enquanto o beat seguinte entra por cima). O fundo da cena vai para um plano próprio (BackgroundSlot) para a fusão fluida.
 */
export const PassagemBeat: React.FC<{ len: number; entra: Passagem | null; sai: Passagem | null; seed: string; children: React.ReactNode }> = ({ len, entra, sai, seed, children }) => {
  const f = useCurrentFrame(); const { width: W, height: H } = useVideoConfig();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const fluidIn = entra?.modo === 'fluida';
  const bgIn = fluidIn ? suave(lim01(f / 8)) : 1;
  const fgIn = fluidIn ? suave(lim01((f - 4) / 6)) : 1;
  const fgOut = sai?.modo === 'fluida' ? suave(lim01((f - len) / 5)) : 0;
  let conteudo = (
    <AbsoluteFill>
      <AbsoluteFill ref={setSlot} style={{ opacity: bgIn }} />
      <BackgroundSlot.Provider value={slot}>
        {slot && <AbsoluteFill style={{ opacity: fgIn * (1 - fgOut), transform: `scale(${(0.96 + 0.04 * fgIn) * (1 - fgOut * 0.06)})`, filter: fgOut > 0 ? `blur(${fgOut * 6}px)` : undefined }}>{children}</AbsoluteFill>}
      </BackgroundSlot.Provider>
    </AbsoluteFill>
  );
  // Empurrão: posição = fração do quadro na direção do movimento; as duas cenas usam a mesma curva e ficam coladas.
  const empurrao = (q: number, saindo: boolean, p: Passagem) => {
    const [dx, dy] = VETOR[p.direcao]; const tam = dx ? W : H;
    const e = curvaEmpurrao(lim01(q / p.quadros));
    const k = saindo ? e : e - 1;
    return { x: dx * k * tam, y: dy * k * tam };
  };
  const movendo = (p: Passagem, q: number, saindo: boolean) => {
    const agora = empurrao(q, saindo, p); const antes = empurrao(q - 1, saindo, p);
    return <Rastro dx={agora.x - antes.x} dy={agora.y - antes.y} forca={0.35} style={{ position: 'absolute', inset: 0, transform: `translate(${agora.x.toFixed(1)}px, ${agora.y.toFixed(1)}px)`, boxShadow: saindo ? undefined : '0 0 60px 10px rgba(0,0,0,.55)' }}>{conteudo}</Rastro>;
  };
  if (entra?.modo === 'empurrar' && f <= entra.quadros) conteudo = movendo(entra, f, false);
  else if (sai?.modo === 'empurrar' && f >= len) conteudo = movendo(sai, f - len, true);
  if (entra?.modo === 'glitch' && f < entra.quadros) {
    const corte = Math.round(entra.quadros * 0.45);
    const visivel = f >= corte || f === corte - 3;
    conteudo = <AbsoluteFill style={{ opacity: visivel ? 1 : 0 }}><GlitchNox k={1 - f / entra.quadros} seed={`${seed}-in`}>{conteudo}</GlitchNox></AbsoluteFill>;
  } else if (sai?.modo === 'glitch' && f >= len) {
    const q = f - len; const corte = Math.round(sai.quadros * 0.45);
    conteudo = <AbsoluteFill style={{ opacity: q < corte && q !== corte - 3 ? 1 : 0 }}><GlitchNox k={Math.min(1, (q + 2) / corte)} seed={`${seed}-out`}>{conteudo}</GlitchNox></AbsoluteFill>;
  }
  if (entra?.modo === 'janela' && entra.janela && f < entra.quadros) conteudo = <JanelaTexto texto={entra.janela} titulo={Boolean(entra.titulo)} k={f / entra.quadros}>{conteudo}</JanelaTexto>;
  else if (sai?.modo === 'janela' && f >= len) { const { s } = escalaJanela((f - len) / sai.quadros); conteudo = <AbsoluteFill style={{ transform: `scale(${s.toFixed(4)})` }}>{conteudo}</AbsoluteFill>; }
  return conteudo;
};

/** Modo efetivo da passagem para o beat `beat` (a janela sem texto vira empurrão). */
export const passagemDe = (beat: Beat, anterior: Beat | undefined, fps: number): Passagem => {
  const pedido = beat.transicao ?? 'fluida';
  const janela = pedido === 'janela' ? palavraJanela(beat, anterior) : null;
  const modo: Transicao = pedido === 'janela' && !janela ? 'empurrar' : pedido;
  return { modo, quadros: modo === 'corte' ? 0 : Math.max(4, Math.round(DURACAO_TRANSICAO[modo] * fps)), direcao: beat.direcao || 'esquerda', janela, titulo: anterior?.scene === 'titulo' };
};

/**
 * Os beats do plano, cada um no seu tempo, com as transições entre eles. Usado pelo vídeo e pelas prévias de transição
 * da Documentação (mesmo código, mesmo resultado).
 */
export const CamadaBeats: React.FC<{ beats: Beat[]; fps: number; cenas: Record<string, React.FC<any>> }> = ({ beats, fps, cenas }) => {
  const frames = (s: number) => Math.max(0, Math.round(s * fps));
  return (
    <>
      {beats.map((beat, index) => {
        const Scene = cenas[beat.scene];
        const len = Math.max(1, frames(beat.duration));
        const anterior = beats[index - 1]; const next = beats[index + 1];
        const entra = index > 0 ? passagemDe(beat, anterior, fps) : null;
        const encostado = next && Math.abs(frames(next.at) - (frames(beat.at) + len)) <= 1;
        const sai = encostado ? passagemDe(next, beat, fps) : null;
        const tail = sai && sai.modo !== 'corte' ? sai.quadros : 0;
        return Scene ? <Sequence key={beat.id} from={frames(beat.at)} durationInFrames={len + tail} style={{ isolation: 'isolate', zIndex: 0 }}><InicioBeat.Provider value={frames(beat.at)}><ObraCtx.Provider value={{ obra: beat.obra, espelhar: beat.espelhar }}><PassagemBeat len={len} entra={entra} sai={tail ? sai : null} seed={beat.id}><Scene len={len} {...(beat.props || {})} />{beat.extras?.length ? <Extras extras={beat.extras} fps={fps} beatLen={len} /> : null}{beat.faixas ? <FaixasBeat tipo={beat.faixas} /> : null}{(() => { const m = molduraDoBeat(beat); return m ? <MolduraObra moldura={m} len={len} /> : null; })()}</PassagemBeat></ObraCtx.Provider></InicioBeat.Provider></Sequence> : null;
      })}
      {beats.filter(b => b.flash !== false && b.transicao === 'corte' && b.at > 0).map(b => <Flash key={`f${b.id}`} at={frames(b.at)} length={5} />)}
    </>
  );
};

