import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion';
import { ANTON, C, LuzCinema, Punch, shake } from './fx';
import { LetrasQueda } from './cinema';
import { Background, Base, Bg, clamp, color, fit, useStage } from './stage';
import { MascaraSobe, Rastro, itemAtual, useTemposFala } from './movimento';

/**
 * Título em modo "corte": uma palavra por vez, cada uma com a sua entrada. Todas passam por luz de cinema com halftone,
 * um clarão curto em cada troca e um push-in lento por palavra (a câmera nunca para).
 * Entradas: `estouro` (cresce e assenta), `queda` (letras caindo), `escrito` (a palavra é traçada à mão e depois preenchida),
 * `abrir` (abre do meio para fora), `pular` (sai de baixo da tela e salta para o lugar, em vez de cair) e `mascara`
 * (mask reveal: uma linha de luz se abre e a palavra sobe de trás dela).
 * Split text: cada palavra entra quando é FALADA (tempos da transcrição do beat, ou `tempos` explícitos em segundos);
 * sem transcrição, as palavras dividem o beat em partes iguais.
 */
export type EntradaTitulo = 'estouro' | 'queda' | 'escrito' | 'abrir' | 'pular' | 'mascara';
export const ENTRADAS_TITULO: EntradaTitulo[] = ['estouro', 'queda', 'escrito', 'abrir', 'pular', 'mascara'];

const out = Easing.out(Easing.cubic);
const lim01 = (v: number) => Math.max(0, Math.min(1, v));

/** A palavra se escreve: primeiro o contorno é traçado da esquerda para a direita com uma ponta de caneta, depois o preenchimento vem atrás. */
export const Escrito: React.FC<{ texto: string; size: number; cor: string; local: number; passo: number }> = ({ texto, size, cor, local, passo }) => {
  const traco = Math.max(8, Math.min(passo * 0.5, 26)); const preenche = Math.max(6, Math.min(passo * 0.28, 14));
  const a = out(Math.min(1, Math.max(0, local / traco)));
  const b = out(Math.min(1, Math.max(0, (local - traco * 0.45) / (traco * 0.55 + preenche))));
  const base: React.CSSProperties = { fontFamily: ANTON, fontSize: size, lineHeight: 1, textTransform: 'uppercase', whiteSpace: 'pre', letterSpacing: size * 0.012 };
  const grossura = Math.max(2, size * 0.014);
  return (
    <div data-escrito style={{ position: 'relative', display: 'inline-block', ...base }}>
      <span style={{ ...base, color: 'transparent', WebkitTextStroke: `${grossura}px ${cor}`, clipPath: `inset(-12% ${((1 - a) * 100).toFixed(2)}% -12% -4%)`, filter: `drop-shadow(0 0 ${size * 0.03}px ${cor})` }}>{texto}</span>
      <span style={{ ...base, position: 'absolute', left: 0, top: 0, color: cor, clipPath: `inset(-12% ${((1 - b) * 100).toFixed(2)}% -12% -4%)`, textShadow: `0 ${size * 0.05}px 0 rgba(0,0,0,.35)` }}>{texto}</span>
      {a < 1 && a > 0 && <span style={{ position: 'absolute', left: `${(a * 100).toFixed(2)}%`, top: `${(46 + Math.sin(local * 1.7) * 14).toFixed(1)}%`, width: size * 0.16, height: size * 0.16, marginLeft: -size * 0.08, borderRadius: '50%', background: '#fff', boxShadow: `0 0 ${size * 0.12}px ${size * 0.04}px ${cor}` }} />}
    </div>
  );
};

/** Abre do meio para fora: um fio de luz no centro se parte e as letras se revelam para os dois lados, apertando o espaçamento. */
export const AbrirMeio: React.FC<{ texto: string; size: number; cor: string; local: number }> = ({ texto, size, cor, local }) => {
  const k = out(Math.min(1, Math.max(0, local / 11)));
  const fio = interpolate(local, [0, 2, 12], [0, 1, 0], clamp);
  return (
    <div data-abrir style={{ position: 'relative', display: 'inline-block' }}>
      <Punch size={size} color={cor} split={5} style={{ whiteSpace: 'pre', letterSpacing: size * (0.01 + (1 - k) * 0.22), clipPath: `inset(-10% ${((1 - k) * 50).toFixed(2)}% -10% ${((1 - k) * 50).toFixed(2)}%)`, transform: `scaleY(${(0.82 + 0.18 * k).toFixed(3)})` }}>{texto}</Punch>
      <div style={{ position: 'absolute', left: '50%', top: '-6%', bottom: '-6%', width: Math.max(4, size * 0.03), marginLeft: -size * 0.015, background: '#fff', opacity: fio, boxShadow: `0 0 ${size * 0.15}px ${size * 0.05}px ${cor}` }} />
    </div>
  );
};

/** Pular na tela: a palavra sobe de fora do quadro em um salto (estica na subida, passa do ponto) e pousa amassando antes de assentar. */
export const PularNaTela: React.FC<{ texto: string; size: number; cor: string; local: number; alto: number }> = ({ texto, size, cor, local, alto }) => {
  const altura = (q: number) => interpolate(q, [0, 8, 13, 16, 19], [alto, -size * 0.34, size * 0.04, -size * 0.03, 0], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const y = altura(local);
  const sobe = interpolate(local, [0, 8], [1.16, 1], clamp);
  const pousa = interpolate(local, [12, 14, 17, 20], [1, 0.84, 1.06, 1], clamp);
  const sy = local < 12 ? sobe : pousa; const sx = local < 12 ? 2 - sobe : 2 - pousa;
  return <div data-pular style={{ transform: `translateY(${y.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, transformOrigin: '50% 100%' }}><Rastro dy={y - altura(local - 1)} forca={0.4}><Punch size={size} color={cor} split={5} style={{ whiteSpace: 'pre' }}>{texto}</Punch></Rastro></div>;
};

export const TituloCorte: React.FC<Base & { palavras: string[]; cores?: string[]; fundo?: Bg; tom?: string; entrada?: EntradaTitulo; saida?: 'corte' | 'mergulho'; tempos?: number[] }> = ({ len, palavras, cores = [], fundo = 'estrelas', tom, entrada = 'estouro', saida = 'corte', tempos }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const n = Math.max(1, palavras.length);
  const inicios = useTemposFala(palavras, len, tempos) ?? palavras.map((_, k) => Math.round((k * len) / n));
  const { i, local, dur: step } = itemAtual(inicios, f, len);
  const word = palavras[i] || '';
  const size = fit(word, W - 180, V ? 260 : 320, V ? 3 : 2);
  const cor = color(cores[i], entrada === 'queda' && fundo === 'gradiente' ? '#F0901C' : fundo === 'solido' && tom === 'branco' ? C.red : i === n - 1 && !(tom === 'amarelo' && fundo !== 'estrelas' && fundo !== 'solido') ? C.yellow : C.white);
  // Push-in lento em cada palavra; `estouro` já traz o próprio estouro de escala.
  const push = interpolate(local, [0, step], [1, 1.07], clamp);
  const estouro = interpolate(local, [0, 3, 7], [1.9, 0.94, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  // Saída `mergulho`: nos últimos quadros a câmera entra na última palavra (escala enorme, desfoque) e a tela estoura na cor dela.
  const mergulho = saida === 'mergulho' ? interpolate(f, [len - Math.min(18, len * 0.3), len], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const escala = (entrada === 'estouro' ? estouro * push : push) * (1 + mergulho * mergulho * 16);
  const conteudo = entrada === 'queda' ? <LetrasQueda texto={word} size={size} at={inicios[i]} cor={cor} style={{ textAlign: 'center' }} />
    : entrada === 'escrito' ? <Escrito texto={word} size={size} cor={cor} local={local} passo={step} />
      : entrada === 'abrir' ? <AbrirMeio texto={word} size={size} cor={cor} local={local} />
        : entrada === 'pular' ? <PularNaTela texto={word} size={size} cor={cor} local={local} alto={H * 0.62} />
          : entrada === 'mascara' ? <MascaraSobe local={local} size={size} cor={cor}><Punch size={size} color={cor} split={4} style={{ textAlign: 'center' }}>{word}</Punch></MascaraSobe>
          : <Punch size={size} color={cor} style={{ textAlign: 'center' }}>{word}</Punch>;
  return (
    <AbsoluteFill style={{ transform: entrada === 'escrito' || entrada === 'mascara' ? undefined : shake(f, inicios) }}>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', transform: `scale(${escala.toFixed(4)})`, padding: 80, filter: mergulho > 0.05 ? `blur(${(mergulho * 14).toFixed(1)}px)` : undefined, opacity: 1 - lim01((mergulho - 0.8) / 0.2) }}>{conteudo}</AbsoluteFill>
      {mergulho > 0.6 && <AbsoluteFill data-mergulho style={{ background: cor, opacity: lim01((mergulho - 0.6) / 0.4), pointerEvents: 'none' }} />}
      <LuzCinema de={i % 2 ? 'direita' : 'esquerda'} luz={cor === C.white ? '#FFE9C2' : cor} flashes={inicios.slice(1)} forca={0.85} />
    </AbsoluteFill>
  );
};
