import React, { useId, useState } from 'react';
import { AbsoluteFill, Easing, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { ANTON, C, Flash } from './fx';
import { Caixinha, Extra, Extras } from './overlays';
import { agruparFontesContinuas, extrasSemFontes } from './fontes-continuas';
import { FaixasBeat } from './cinema';
import { BackgroundSlot, ObraCtx, fit } from './stage';
import { InicioBeat } from './onda-sonora';
import { Moldura, MolduraObra, molduraDoBeat } from './moldura';
import { GlitchPersonagem, PixelarCamada, Rastro, curvaEmpurrao, degrauPixel } from './movimento';

/**
 * Transições entre beats (campo `transicao` do beat que ENTRA; o beat que sai fica montado alguns quadros por baixo):
 * - `fluida` (padrão): os elementos do beat que sai somem rápido e só o fundo fica; um fundo novo cruza por cima e,
 *   logo depois, os elementos do beat seguinte entram. Sem corte seco, sem flash e sem rush.
 * - `corte`: troca seca (com flash opcional).
 * - `empurrar` (wipe): a cena nova EMPURRA a anterior no mesmo plano (as duas andam juntas, coladas), com aceleração,
 *   overshoot leve e rastro de movimento na direção do empurrão. `direcao` = para onde o conteúdo anda.
 * - `glitch`: falha digital nas cores do personagem (canais vermelho/azul separados, faixas escorregando, blocos de cor).
 * - `pixel`: degraus de pixel: a imagem que sai vira mosaico de blocos cada vez maiores (até quase um bloco só) e a nova
 *   volta à nitidez em degraus, bloco a bloco, no beat seguinte (curta, sem rampa contínua).
 * - `janela` (track match): a palavra do beat anterior vira uma janela recortada no texto; a cena nova aparece dentro
 *   das letras e a janela cresce até ocupar a tela. Texto em `janela` ou a última palavra do título anterior.
 */
/** Beat do plano (contrato `contentlab-motion-v1`). */
export type Beat = { id: string; scene: string; at: number; duration: number; props?: Record<string, unknown>; sfx?: Array<{ name: string; at?: number; volume?: number }>; flash?: boolean; transicao?: Transicao; direcao?: Direcao; janela?: string; duracaoTransicao?: number; legenda?: boolean; extras?: Extra[]; faixas?: 'cinema' | 'ornamento'; obra?: string; espelhar?: boolean; moldura?: boolean | Moldura };
export type Transicao = 'fluida' | 'corte' | 'empurrar' | 'glitch' | 'pixel' | 'janela';
export type Direcao = 'esquerda' | 'direita' | 'cima' | 'baixo';
/** Duração padrão de cada transição em segundos (o beat anterior continua montado por baixo durante esse tempo). */
export const DURACAO_TRANSICAO: Record<Exclude<Transicao, 'corte'>, number> = { fluida: 10 / 30, empurrar: 16 / 30, glitch: 10 / 30, pixel: 12 / 30, janela: 39 / 30 };
/** Limites de `duracaoTransicao` (segundos) e a fração máxima do beat que entra que a passagem pode ocupar. */
export const LIMITES_TRANSICAO = { min: 0.15, max: 3, fracaoBeat: 0.75 } as const;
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

/** Fração da janela em que ela só "acende" no tamanho do título, antes de crescer. */
const ACENDE_JANELA = 0.2;
/** Escala final das letras: o resto da tela é coberto pelo círculo que abre do centro, então a freada fica visível. */
const ESCALA_JANELA = 14;
/**
 * Progresso da janela: o primeiro quarto acende o contorno no tamanho do título (a palavra pisca como neon ligando);
 * depois a janela cresce em escala exponencial (zoom uniforme) com ease-in-out suave: sai devagar, acelera e freia
 * quando termina de cobrir a tela (a freada acontece à vista, não depois de a janela já ter tomado o quadro).
 */
const escalaJanela = (k: number) => { const q = Easing.inOut(Easing.cubic)(lim01((k - ACENDE_JANELA) / (1 - ACENDE_JANELA))); return { q, s: Math.exp(Math.log(ESCALA_JANELA) * q) }; };
/** Brilho do contorno enquanto acende: duas piscadas curtas de neon e firma; some enquanto a janela cresce. */
const acendeJanela = (k: number, q: number) => { const a = lim01(k / ACENDE_JANELA); const pisca = a < 0.18 ? a / 0.18 : a < 0.3 ? 0.35 : a < 0.42 ? 1 : a < 0.5 ? 0.55 : 1; return pisca * (1 - q); };

/**
 * Janela em forma de texto: clipPath com as letras (Anton) no tamanho e no lugar da palavra do título, crescendo até cobrir a tela.
 * O beat que sai cresce na MESMA escala (a câmera entra na palavra), então as letras dele ficam sempre por baixo da janela.
 */
const JanelaTexto: React.FC<{ texto: string; titulo: boolean; k: number; children: React.ReactNode }> = ({ texto, titulo, k, children }) => {
  const { width: W, height: H } = useVideoConfig(); const V = H > W; const id = `janela-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const size = titulo ? fit(texto, W - 180, V ? 260 : 320, V ? 3 : 2) * 1.07 : fit(texto, W * 0.8, V ? 240 : 300, 2);
  const linhas = linhasJanela(texto, size, W - 340);
  const { q, s } = escalaJanela(k);
  const r = Easing.inOut(Easing.quad)(lim01((q - 0.45) / 0.55)) * Math.hypot(W, H) * 0.56;
  // clipPath só aceita formas e texto (não <g>): a escala vai em cada <text>.
  const t = `translate(${W / 2} ${H / 2}) scale(${s.toFixed(4)}) translate(${-W / 2} ${-H / 2})`;
  const letras = (extra: Record<string, unknown> = {}) => linhas.map((linha, i) => <text key={i} transform={t} x={W / 2} y={H / 2 + (i - (linhas.length - 1) / 2) * size * 0.95} textAnchor="middle" dominantBaseline="central" fontFamily={ANTON} fontSize={size} letterSpacing={size * 0.01} {...extra}>{linha}</text>);
  return (
    <AbsoluteFill data-janela={texto}>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden><defs><clipPath id={id} clipPathUnits="userSpaceOnUse">{letras()}{r > 0 && <circle cx={W / 2} cy={H / 2} r={r} />}</clipPath></defs></svg>
      <AbsoluteFill style={{ clipPath: `url(#${id})` }}><AbsoluteFill style={{ transform: `scale(${(1.25 - 0.25 * q).toFixed(4)})` }}>{children}</AbsoluteFill></AbsoluteFill>
      <svg width={W} height={H} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: acendeJanela(k, q), filter: `drop-shadow(0 0 ${(size * 0.05).toFixed(1)}px ${C.yellow})` }} aria-hidden>{letras({ fill: 'none', stroke: C.yellow, strokeWidth: Math.max(3, size * 0.018), vectorEffect: 'non-scaling-stroke' })}</svg>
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
  // Fusão fluida proporcional à duração (padrão 10 quadros): fundo novo em 80%, elementos novos dos 40% ao fim; os velhos saem na metade.
  const fluidIn = entra?.modo === 'fluida'; const qIn = Math.max(4, entra?.quadros ?? 10); const qOut = Math.max(4, sai?.quadros ?? 10);
  // Passagem longa: o fundo novo chega junto com os elementos novos (se vier antes, cobre a mídia que sai e deixa só o fundo).
  const bgIn = fluidIn ? (qIn > 15 ? suave(lim01((f - qIn * 0.4) / (qIn * 0.6))) : suave(lim01(f / (qIn * 0.8)))) : 1;
  const fgIn = fluidIn ? suave(lim01((f - qIn * 0.4) / (qIn * 0.6))) : 1;
  // Passagem curta: os elementos velhos somem logo. Passagem longa (>15 quadros): ficam até o beat novo quase cobrir o quadro e só então somem, senão a mídia em tela cheia some antes da nova chegar e sobra só o fundo.
  const fgOut = sai?.modo === 'fluida' ? (qOut > 15 ? suave(lim01((f - len - qOut * 0.65) / (qOut * 0.3))) : suave(lim01((f - len) / (qOut * 0.5)))) : 0;
  let conteudo = (
    <AbsoluteFill>
      <AbsoluteFill ref={setSlot} style={{ opacity: bgIn }} />
      <BackgroundSlot.Provider value={slot}>
        {slot && <AbsoluteFill style={{ opacity: fgIn * (1 - fgOut), transform: `scale(${(0.96 + 0.04 * fgIn) * (1 - fgOut * 0.06)})`, filter: fgOut > 0 ? `blur(${fgOut * 6}px)` : undefined }}>{children}</AbsoluteFill>}
      </BackgroundSlot.Provider>
    </AbsoluteFill>
  );
  // O wrapper do empurrão corta (overflow hidden): o fundo de cada cena é maior que o quadro (escala 1,1) e, sem corte, vazava ~5% por cima da cena vizinha, como uma faixa bege no encontro.
  // A cena que entra abre 6% maior e assenta em 6 quadros: a borda desfocada da câmera de entrada (primeiros quadros) fica fora do corte e não deixa o fundo aparecer na junção.
  // Empurrão: posição = fração do quadro na direção do movimento; as duas cenas usam a mesma curva e ficam coladas.
  const empurrao = (q: number, saindo: boolean, p: Passagem) => {
    const [dx, dy] = VETOR[p.direcao]; const tam = dx ? W : H;
    // O overshoot só vale para o beat que sai (já fora do quadro); o que entra para em 1, senão deixa uma faixa sem cena na borda de trás.
    const e = curvaEmpurrao(lim01(q / p.quadros));
    const k = saindo ? e : Math.min(e, 1) - 1;
    return { x: dx * k * tam, y: dy * k * tam };
  };
  const movendo = (p: Passagem, q: number, saindo: boolean) => {
    const agora = empurrao(q, saindo, p); const antes = empurrao(q - 1, saindo, p);
    return <Rastro dx={agora.x - antes.x} dy={agora.y - antes.y} forca={0.35} style={{ position: 'absolute', inset: 0, overflow: 'hidden', transform: `translate(${agora.x.toFixed(1)}px, ${agora.y.toFixed(1)}px)`, boxShadow: saindo ? undefined : '0 0 60px 10px rgba(0,0,0,.55)' }}>{saindo ? conteudo : <AbsoluteFill style={{ transform: `scale(${(1 + 0.06 * lim01(1 - q / 6)).toFixed(4)})` }}>{conteudo}</AbsoluteFill>}</Rastro>;
  };
  if (entra?.modo === 'empurrar' && f <= entra.quadros) conteudo = movendo(entra, f, false);
  else if (sai?.modo === 'empurrar' && f >= len) conteudo = movendo(sai, f - len, true);
  if (entra?.modo === 'glitch' && f < entra.quadros) {
    const corte = Math.round(entra.quadros * 0.45);
    const visivel = f >= corte || f === corte - 3;
    conteudo = <AbsoluteFill style={{ opacity: visivel ? 1 : 0 }}><GlitchPersonagem k={1 - f / entra.quadros} seed={`${seed}-in`}>{conteudo}</GlitchPersonagem></AbsoluteFill>;
  } else if (sai?.modo === 'glitch' && f >= len) {
    const q = f - len; const corte = Math.round(sai.quadros * 0.45);
    conteudo = <AbsoluteFill style={{ opacity: q < corte && q !== corte - 3 ? 1 : 0 }}><GlitchPersonagem k={Math.min(1, (q + 2) / corte)} seed={`${seed}-out`}>{conteudo}</GlitchPersonagem></AbsoluteFill>;
  }
  // Degraus de pixel: a metade final do beat que sai engrossa em degraus; o beat que entra aparece no bloco maior e afina até ficar nítido.
  if (entra?.modo === 'pixel' && f < entra.quadros) {
    const meio = Math.max(1, Math.round(entra.quadros / 2));
    conteudo = <AbsoluteFill style={{ opacity: f >= meio ? 1 : 0 }}><PixelarCamada degrau={f >= meio ? degrauPixel(1 - (f - meio) / Math.max(1, entra.quadros - meio)) : 0}>{conteudo}</PixelarCamada></AbsoluteFill>;
  } else if (sai?.modo === 'pixel' && f >= len) {
    const q = f - len; const meio = Math.max(1, Math.round(sai.quadros / 2));
    conteudo = <AbsoluteFill style={{ opacity: q < meio ? 1 : 0 }}><PixelarCamada degrau={degrauPixel((q + 1) / meio)}>{conteudo}</PixelarCamada></AbsoluteFill>;
  }
  if (entra?.modo === 'janela' && entra.janela && f < entra.quadros) conteudo = <JanelaTexto texto={entra.janela} titulo={Boolean(entra.titulo)} k={f / entra.quadros}>{conteudo}</JanelaTexto>;
  else if (sai?.modo === 'janela' && f >= len) { const { s } = escalaJanela((f - len) / sai.quadros); conteudo = <AbsoluteFill style={{ transform: `scale(${s.toFixed(4)})` }}>{conteudo}</AbsoluteFill>; }
  return conteudo;
};

/**
 * Quadros da passagem: `duracaoTransicao` do beat (limitada a 0,15–3 s) ou a duração padrão do modo, nunca mais que 75% do
 * beat que entra (a cena nova precisa aparecer inteira depois da passagem) e nunca menos de 4 quadros.
 */
export const quadrosTransicao = (modo: Transicao, beat: Pick<Beat, 'duration' | 'duracaoTransicao'>, fps: number) => {
  if (modo === 'corte') return 0;
  const pedido = typeof beat.duracaoTransicao === 'number' && Number.isFinite(beat.duracaoTransicao) ? Math.max(LIMITES_TRANSICAO.min, Math.min(LIMITES_TRANSICAO.max, beat.duracaoTransicao)) : DURACAO_TRANSICAO[modo];
  const teto = Math.floor(Math.max(0, beat.duration) * fps * LIMITES_TRANSICAO.fracaoBeat);
  return Math.max(4, Math.min(Math.round(pedido * fps), teto));
};

/** Modo efetivo da passagem para o beat `beat` (a janela sem texto vira empurrão). */
export const passagemDe = (beat: Beat, anterior: Beat | undefined, fps: number): Passagem => {
  const pedido = beat.transicao ?? 'fluida';
  const janela = pedido === 'janela' ? palavraJanela(beat, anterior) : null;
  const modo: Transicao = pedido === 'janela' && !janela ? 'empurrar' : pedido;
  return { modo, quadros: quadrosTransicao(modo, beat, fps), direcao: beat.direcao || 'esquerda', janela, titulo: anterior?.scene === 'titulo' };
};

export const FontePersistente: React.FC<{ extra: Extract<Extra, { tipo: 'caixinha' }>; len: number }> = ({ extra, len }) => {
  const local = useCurrentFrame();
  const { width: W, height: H } = useVideoConfig();
  const mascara = extra.preset === 'fonte' && extra.cobrirBorda && H <= W;
  return <>
    {mascara && <div data-fonte-mascara style={{ position: 'absolute', right: 0, bottom: H * 0.075, width: W * 0.25, height: H * 0.095, background: '#0E0E12', zIndex: 959, pointerEvents: 'none' }} />}
    <Caixinha extra={extra} local={local} len={len} />
  </>;
};

/**
 * Os beats do plano, cada um no seu tempo, com as transições entre eles. Usado pelo vídeo e pelas prévias de transição
 * da Documentação (mesmo código, mesmo resultado).
 */
export const CamadaBeats: React.FC<{ beats: Beat[]; fps: number; cenas: Record<string, React.FC<any>> }> = ({ beats, fps, cenas }) => {
  const frames = (s: number) => Math.max(0, Math.round(s * fps));
  const molduras = agruparMolduras(beats, fps);
  const fontes = agruparFontesContinuas(beats, fps);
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
        const extras = extrasSemFontes(beat.extras);
        return Scene ? <Sequence key={beat.id} from={frames(beat.at)} durationInFrames={len + tail} style={{ isolation: 'isolate', zIndex: 0 }}><InicioBeat.Provider value={frames(beat.at)}><ObraCtx.Provider value={{ obra: beat.obra, espelhar: beat.espelhar }}><PassagemBeat len={len} entra={entra} sai={tail ? sai : null} seed={beat.id}><Scene len={len} {...(beat.props || {})} />{extras?.length ? <Extras extras={extras} fps={fps} beatLen={len} /> : null}{beat.faixas ? <FaixasBeat tipo={beat.faixas} /> : null}</PassagemBeat></ObraCtx.Provider></InicioBeat.Provider></Sequence> : null;
      })}
      {fontes.map(run => <Sequence key={`fonte-${run.id}-${run.from}`} from={run.from} durationInFrames={run.len} style={{ zIndex: 950, pointerEvents: 'none' }}><FontePersistente extra={run.extra} len={run.len} /></Sequence>)}
      {molduras.map(run => <Sequence key={`moldura-${run.id}`} from={run.from} durationInFrames={run.len} style={{ zIndex: 940, pointerEvents: 'none' }}><MolduraObra moldura={run.moldura} len={run.len} /></Sequence>)}
      {beats.filter(b => b.flash !== false && b.transicao === 'corte' && b.at > 0).map(b => <Flash key={`f${b.id}`} at={frames(b.at)} length={5} />)}
    </>
  );
};

/** Identical frames stay mounted over contiguous hard cuts; a visual transition starts a new run. */
export const agruparMolduras = (beats: Beat[], fps: number) => {
  const runs: Array<{ id: string; from: number; len: number; moldura: Moldura }> = [];
  let previous: typeof runs[number] | undefined;
  for (const beat of beats) {
    const moldura = molduraDoBeat(beat);
    if (!moldura) { previous = undefined; continue; }
    const from = Math.round(beat.at * fps); const len = Math.max(1, Math.round(beat.duration * fps));
    const same = previous && JSON.stringify(previous.moldura) === JSON.stringify(moldura);
    if (same && beat.transicao === 'corte' && Math.abs(previous!.from + previous!.len - from) <= 1) previous!.len = from + len - previous!.from;
    else { previous = { id: beat.id, from, len, moldura }; runs.push(previous); }
  }
  return runs;
};

