import React, { useContext } from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame, useVideoConfig } from 'remotion';
import { ANTON, C, LuzCinema, TextoBrilho, VinhetaCinema, anticipate, ease, neonFlicker, pop, slide, vinhetaObra } from './fx';
import { Asset, Background, Base, Bg, Img, Media, clamp, color, deveEspelhar, fit, tipoObra, useAsset, useObra, useStage } from './stage';
import { PersonagemCtx, choosePose } from './Personagem';
import { rimLight } from './personagens-png';
import { balancoProjetor, useTemposFala } from './movimento';

/**
 * Cenas de luz e sombra: o preto fica EM VOLTA (sala escura, moldura, vinheta) e a luz revela. A mídia da obra nunca é
 * escurecida nem tingida por cima, a não ser fora do foco da `lanterna`, onde o escuro é moderado e parametrizável
 * (`escuro`). A vinheta segue o tipo da obra (`vinhetaObra`): desenho mais suave que filme e série; `vinheta` (0–1) força.
 *
 * - `lanterna`: um foco de luz passeia pela mídia e revela um detalhe de cada vez.
 * - `salaProjecao`: o trecho da obra numa tela dentro de uma sala preta, com o feixe do projetor e a plateia.
 * - `revelacao`: faixas de cinema, push-in lento no rosto, título neon atrás do personagem e contraluz que acende.
 * - `silhueta`: o personagem entra preto contra a luz, o contorno acende e a cor se revela.
 * - `persianas`: luz noir passando por persianas sobre uma frase de gancho (nunca para mídia de obra).
 */
const lim = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const suave = Easing.inOut(Easing.cubic);
const LUZ_QUENTE = '#FFE9C2';
/** Cor #RRGGBB com alfa 0–1. */
const rgba = (hex: string, a: number) => { const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : 'FFE9C2'; return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${lim(a, 0, 1).toFixed(3)})`; };

/** Vinheta da cena pelo tipo da obra da mídia (beat primeiro, depois a mídia); `vinheta` numérica manda. */
const useVinhetaObra = (asset: Asset | null, vinheta?: number) => vinhetaObra(tipoObra(useObra(), asset), vinheta);

/**
 * Preto em volta de uma caixa (a tela, a mídia): nada escurece dentro da elipse que contém a caixa; fora dela, os cantos
 * fecham no preto. `forca` 0–1.
 */
const PretoEmVolta: React.FC<{ x: number; y: number; w: number; h: number; forca: number }> = ({ x, y, w, h, forca }) => (
  <AbsoluteFill data-preto-em-volta style={{ pointerEvents: 'none', background: `radial-gradient(ellipse ${(w * 0.72).toFixed(0)}px ${(h * 0.74).toFixed(0)}px at ${(x + w / 2).toFixed(0)}px ${(y + h / 2).toFixed(0)}px, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 100%, rgba(0,0,0,${(forca * 0.55).toFixed(3)}) 135%, rgba(0,0,0,${forca.toFixed(3)}) 190%)` }} />
);

/** Partículas de poeira em deriva lenta, acesas pela luz (plano da frente). */
const Poeira: React.FC<{ n: number; seed: string; cor: string; k?: number; area?: { x: number; y: number; w: number; h: number } }> = ({ n, seed, cor, k = 1, area }) => {
  const f = useCurrentFrame(); const { W, H } = useStage(); const a = area || { x: 0, y: 0, w: W, h: H }; const u = Math.min(W, H) / 1080;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {Array.from({ length: n }, (_, i) => {
        const s = (3 + random(`${seed}-s${i}`) * 9) * u; const vy = 0.0015 + random(`${seed}-v${i}`) * 0.003;
        const x = a.x + random(`${seed}-x${i}`) * a.w + Math.sin(f / 37 + i * 1.7) * 14 * u; const y = a.y + (((random(`${seed}-y${i}`) - f * vy) % 1) + 1) % 1 * a.h;
        return <div key={i} style={{ position: 'absolute', left: x, top: y, width: s, height: s, borderRadius: '50%', background: cor, opacity: k * (0.18 + 0.4 * random(`${seed}-o${i}`)) * (0.7 + 0.3 * Math.sin(f / 9 + i)), filter: `blur(${(s / 3).toFixed(1)}px)` }} />;
      })}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ lanterna

export type PontoLanterna = { x: number; y: number; raio?: number; at?: number; texto?: string; fala?: string };
/** Rota automática quando não há `pontos`: esquerda, direita e centro-baixo da mídia. */
export const ROTA_LANTERNA: PontoLanterna[] = [{ x: 0.3, y: 0.38 }, { x: 0.7, y: 0.36 }, { x: 0.5, y: 0.64 }];
/** Quadros em que o foco fica aceso no tamanho original antes de passear. */
const ACENDE_LANTERNA = 12;

/**
 * Inícios (quadros) de cada ponto: `at` (segundos no beat) vence; depois a fala (`fala` de cada ponto, pela transcrição);
 * senão os pontos dividem o tempo entre o acender e o fim (ou a abertura final). Sempre em ordem e dentro do beat.
 */
export const temposLanterna = (pontos: PontoLanterna[], len: number, fps: number, falados: number[] | null, abrir: boolean) => {
  const fim = abrir ? Math.round(len * 0.82) : len; const passo = Math.max(1, (fim - ACENDE_LANTERNA) / Math.max(1, pontos.length));
  const out: number[] = [];
  pontos.forEach((p, i) => {
    const base = typeof p.at === 'number' ? Math.round(p.at * fps) : falados?.[i] != null && i > 0 ? falados[i] : i === 0 ? 0 : Math.round(ACENDE_LANTERNA + i * passo);
    out.push(lim(i ? Math.max(base, out[i - 1] + 6) : 0, 0, len - 1));
  });
  return out;
};

/**
 * Lanterna: a cena da obra no escuro e um foco de luz que passeia por ela, revelando um detalhe de cada vez (lista de
 * `pontos` com x/y em frações da mídia, `raio` em fração do lado menor do quadro, `at` em segundos ou `fala`: a palavra dita
 * que move o foco; legenda curta opcional em `texto`). A câmera acompanha o foco (no 9:16 ela percorre a mídia larga).
 * Fora do foco a mídia escurece só `escuro` (padrão 0,55); dentro, nada a cobre. `abrir` (padrão true) acende tudo no fim.
 */
export const Lanterna: React.FC<Base & { midia: string; pontos?: PontoLanterna[]; escuro?: number; luz?: string; abrir?: boolean; inicio?: number; vinheta?: number; tempos?: number[] }> = ({ len, midia, pontos, escuro = 0.55, luz, abrir = true, inicio, vinheta, tempos }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig(); const { W, H, V } = useStage();
  const asset = useAsset(midia); const beat = useObra(); const vin = useVinhetaObra(asset, vinheta);
  const lista = (pontos?.length ? pontos : ROTA_LANTERNA).slice(0, 8).map(p => ({ ...p, x: lim(Number(p.x), 0, 1), y: lim(Number(p.y), 0, 1) }));
  const falados = useTemposFala(lista.map(p => p.fala || ''), len, tempos);
  const starts = temposLanterna(lista, len, fps, lista.some(p => p.fala) || tempos?.length ? falados : null, abrir);
  const flip = deveEspelhar(beat, asset);
  const corLuz = color(luz, C.yellow);
  const menor = Math.min(W, H); const escuroK = lim(escuro, 0, 0.9);
  // Mídia em coordenadas de "mundo": cobre o quadro com folga; a câmera escolhe o centro e o zoom.
  const aw = asset?.w || 1600; const ah = asset?.h || 900; const s0 = Math.max(W / aw, H / ah) * 1.06; const mw = aw * s0; const mh = ah * s0;
  const ponto = (p: PontoLanterna) => ({ x: (flip ? 1 - p.x : p.x) * mw, y: p.y * mh, r: lim(Number(p.raio ?? 0.24), 0.08, 0.6) * menor });
  let k = 0; starts.forEach((s, i) => { if (f >= s) k = i; });
  const atual = ponto(lista[k]); const antes = ponto(lista[Math.max(0, k - 1)]);
  const janela = k > 0 ? Math.min(22, Math.max(8, (starts[k] - starts[k - 1]) * 0.5)) : 1;
  // Foco anda com antecipação leve e passa um pouco do ponto antes de assentar (Disney).
  const e = k > 0 ? interpolate(f - starts[k], [0, janela * 0.72, janela], [0, 1.045, 1], { ...clamp, easing: suave }) : 1;
  const P = { x: lerp(antes.x, atual.x, e), y: lerp(antes.y, atual.y, e), r: lerp(antes.r, atual.r, lim(e, 0, 1)) };
  // Câmera: empurra devagar, ganha um soco pequeno em cada troca e acompanha o foco (no vertical, inteiro).
  const fimAbre = Math.round(len * 0.84);
  const abre = abrir && len > 45 ? interpolate(f, [fimAbre, len - 4], [0, 1], { ...clamp, easing: suave }) : 0;
  const soco = k > 0 ? interpolate(f - starts[k], [0, janela * 0.6, janela + 10], [0, 0.035, 0], { ...clamp, easing: suave }) : 0;
  const z = (interpolate(f, [0, 24], [1.1, 1], { ...clamp, easing: ease }) + interpolate(f, [0, len], [0, 0.08], clamp) + soco) * (1 - 0.05 * abre);
  const segue = V ? 1 : 0.4;
  const centro = { x: mw / 2, y: mh / 2 };
  const alvo = { x: lerp(centro.x, P.x, segue * (1 - abre)), y: lerp(centro.y, P.y, segue * 0.6 * (1 - abre)) };
  const cx = lim(alvo.x, W / (2 * z), mw - W / (2 * z)); const cy = lim(alvo.y, H / (2 * z), mh - H / (2 * z));
  const sx = (P.x - cx) * z + W / 2; const sy = (P.y - cy) * z + H / 2;
  // Acender: duas piscadas de lanterna ligando e o foco abre do centro.
  const acende = f < 2 ? 0 : f < 4 ? 0.75 : f < 6 ? 0.12 : interpolate(f, [6, ACENDE_LANTERNA], [0.6, 1], { ...clamp, easing: ease });
  const respira = 1 + Math.sin(f / 13) * 0.025;
  const R = lerp(P.r * z * respira * (0.55 + 0.45 * acende), Math.hypot(W, H), abre);
  const fora = escuroK * (1 - abre); const dentro = escuroK * (1 - acende) * (1 - abre);
  const escuroCss = `radial-gradient(circle ${(R * 1.35).toFixed(0)}px at ${sx.toFixed(0)}px ${sy.toFixed(0)}px, rgba(0,0,0,${dentro.toFixed(3)}) 0%, rgba(0,0,0,${dentro.toFixed(3)}) 52%, rgba(0,0,0,${lerp(dentro, fora, 0.6).toFixed(3)}) 76%, rgba(0,0,0,${fora.toFixed(3)}) 100%)`;
  const borda = `radial-gradient(circle ${(R * 1.35).toFixed(0)}px at ${sx.toFixed(0)}px ${sy.toFixed(0)}px, transparent 58%, ${rgba(LUZ_QUENTE, 0.12 * acende * (1 - abre))} 72%, transparent 88%)`;
  // Legenda do ponto: neon de uma cor, fora do foco (embaixo; em cima quando não cabe), nunca sobre o detalhe.
  const p = lista[k]; const texto = p.texto && abre < 0.5 ? p.texto : '';
  const tSize = texto ? fit(texto, W * (V ? 0.8 : 0.42), V ? 92 : 80, 2) : 0;
  const m = W * (V ? 0.08 : 0.05);
  const baixoLimite = V ? H * 0.72 : H * 0.88;
  const embaixo = sy + R * 1.02 + tSize * 1.1 < baixoLimite;
  const ty = embaixo ? sy + R * 1.02 : Math.max(V ? H * 0.12 : m, sy - R * 1.02 - tSize * 1.05);
  const tw = W * (V ? 0.84 : 0.46); const tx = lim(sx - tw / 2, m, W - m - tw);
  const tIn = pop(f, starts[k] + (k > 0 ? janela * 0.6 : ACENDE_LANTERNA), 12);
  return (
    <AbsoluteFill data-lanterna style={{ overflow: 'hidden', background: C.ink }}>
      <div data-lanterna-midia style={{ position: 'absolute', left: 0, top: 0, width: mw, height: mh, transformOrigin: '0 0', transform: `translate(${(W / 2 - cx * z).toFixed(1)}px, ${(H / 2 - cy * z).toFixed(1)}px) scale(${z.toFixed(4)})` }}>
        <Media asset={asset} len={len} motion="fixo" inicio={inicio} />
      </div>
      <AbsoluteFill data-lanterna-escuro={escuroK.toFixed(2)} style={{ background: escuroCss, pointerEvents: 'none' }} />
      <AbsoluteFill style={{ background: borda, mixBlendMode: 'screen', pointerEvents: 'none' }} />
      <Poeira n={12} seed="lanterna" cor={LUZ_QUENTE} k={acende * (1 - abre) * 0.8} area={{ x: sx - R, y: sy - R, w: R * 2, h: R * 2 }} />
      <VinhetaCinema forca={vin.forca} baixo={vin.baixo} centro={`${((sx / W) * 100).toFixed(0)}% ${((sy / H) * 100).toFixed(0)}%`} />
      {texto && <div data-lanterna-texto style={{ position: 'absolute', left: tx, top: ty, width: tw, textAlign: 'center', transform: `scale(${tIn.toFixed(3)})`, opacity: lim(tIn * 1.5, 0, 1) }}><TextoBrilho size={tSize} luz={corLuz} brilho={0.9}>{texto}</TextoBrilho></div>}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ sala de projeção

/** Fileira de cabeças e ombros em silhueta (SVG), com contorno aceso pela tela e um balanço leve de plateia viva. */
const Plateia: React.FC<{ n: number; base: number; cabeca: number; seed: string; luz: string; f: number }> = ({ n, base, cabeca, seed, luz, f }) => {
  const { W } = useStage();
  const passo = W / (n - 0.4);
  return (
    <svg width={W} height={base + cabeca} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', filter: `drop-shadow(0 ${(-cabeca * 0.03).toFixed(1)}px ${(cabeca * 0.05).toFixed(1)}px ${rgba(luz, 0.45)})` }} aria-hidden>
      {Array.from({ length: n }, (_, i) => {
        const x = (i + 0.3 + (random(`${seed}-dx${i}`) - 0.5) * 0.35) * passo; const r = cabeca * (0.85 + random(`${seed}-r${i}`) * 0.3);
        const balanca = Math.sin(f / (40 + random(`${seed}-t${i}`) * 30) + i * 2) * r * 0.06;
        const inclina = (random(`${seed}-i${i}`) > 0.8 ? Math.sin(f / 55 + i) * 6 : 0);
        const ombro = r * 2.6;
        const cy = base - r * 1.55;
        return (
          <g key={i} transform={`translate(${(x + balanca).toFixed(1)} 0) rotate(${inclina.toFixed(2)} 0 ${base})`}>
            <path d={`M ${-ombro} ${base + r * 2} C ${-ombro} ${base - r * 0.2}, ${-r * 1.3} ${base - r * 0.55}, 0 ${base - r * 0.6} C ${r * 1.3} ${base - r * 0.55}, ${ombro} ${base - r * 0.2}, ${ombro} ${base + r * 2} Z`} fill="#040406" stroke={rgba(luz, 0.3)} strokeWidth={Math.max(1.5, r * 0.035)} />
            <ellipse cx={0} cy={cy} rx={r * 0.82} ry={r} fill="#040406" stroke={rgba(luz, 0.38)} strokeWidth={Math.max(1.5, r * 0.035)} />
          </g>
        );
      })}
    </svg>
  );
};

/**
 * Sala de projeção: o trecho da obra numa tela dentro de uma sala preta, com o cone de luz do projetor vindo de trás
 * (poeira no feixe, tremor e cintilação de projetor), cortinas nas laterais e silhuetas da plateia na frente, em 2.5D.
 * A mídia mantém as cores originais: o feixe passa por baixo da tela e o escuro fica só em volta.
 */
export const SalaProjecao: React.FC<Base & { midia: string; inicio?: number; som?: boolean; volume?: number; texto?: string; luz?: string; plateia?: boolean; vinheta?: number }> = ({ len, midia, inicio, som, volume, texto, luz, plateia = true, vinheta }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia); const vin = useVinhetaObra(asset, vinheta);
  const feixe = color(luz, LUZ_QUENTE);
  const razao = lim(asset?.w && asset?.h ? asset.w / asset.h : 16 / 9, 1.3, 2.4);
  const tw = W * (V ? 0.9 : 0.5); const th = tw / razao;
  const tcx = W / 2; const tcy = V ? H * 0.37 : H * 0.41;
  const tela = { x: tcx - tw / 2, y: tcy - th / 2, w: tw, h: th };
  // Projetor liga: duas piscadas e acende; depois cintila de leve (a imagem não muda de cor; só o feixe e o reflexo na sala).
  const liga = f < 3 ? 0 : f < 5 ? 0.6 : f < 8 ? 0.1 : interpolate(f, [8, 16], [0.5, 1], { ...clamp, easing: ease });
  const cintila = 0.9 + 0.1 * random(`proj-${Math.floor(f / 2)}`);
  const brilho = liga * cintila;
  // Câmera: entra de mais perto com acomodação e empurra devagar para a tela; planos com parallax.
  const z = interpolate(f, [0, 30], [1.12, 1], { ...clamp, easing: ease }) + interpolate(f, [0, len], [0, 0.07], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const deriva = Math.sin(f / 70) * W * 0.008;
  const plano = (d: number): React.CSSProperties => ({ transformOrigin: `50% ${((tcy / H) * 100).toFixed(1)}%`, transform: `translateX(${(deriva * d).toFixed(1)}px) scale(${(1 + (z - 1) * d).toFixed(4)})` });
  const apex = { x: tcx, y: V ? H * 0.74 : H * 0.88 };
  const raios = Array.from({ length: 7 }, (_, i) => ({ a: tela.x + tela.w * (0.06 + 0.88 * random(`raio-a${i}`)), b: tela.x + tela.w * (0.06 + 0.88 * random(`raio-b${i}`)), o: 0.05 + 0.08 * random(`raio-o${i}`) }));
  const fundoTela = tela.y + tela.h;
  const dobra = Math.max(18, W / 36);
  const tSize = texto ? fit(texto, W * (V ? 0.84 : 0.6), V ? 96 : 76, 1) : 0;
  return (
    <AbsoluteFill data-sala-projecao style={{ overflow: 'hidden', background: '#030305' }}>
      {/* Parede e cortinas: o reflexo da tela acende a sala em volta (plano distante). */}
      <AbsoluteFill style={plano(0.55)}>
        <AbsoluteFill style={{ background: `radial-gradient(ellipse ${(tw * 0.95).toFixed(0)}px ${(th * 1.1).toFixed(0)}px at ${tcx}px ${tcy}px, ${rgba(feixe, 0.2 * brilho)} 0%, ${rgba(feixe, 0.06 * brilho)} 55%, transparent 100%)` }} />
        {[-1, 1].map(lado => <div key={lado} data-cortina style={{ position: 'absolute', top: tela.y - th * 0.35, height: th * 1.7, width: W * (V ? 0.12 : 0.2), [lado < 0 ? 'right' : 'left']: lado < 0 ? W - tela.x + W * 0.015 : tela.x + tw + W * 0.015, backgroundImage: `repeating-linear-gradient(90deg, #2a0508 0px, #5a0d14 ${dobra * 0.45}px, #1c0306 ${dobra}px)`, opacity: 0.25 + 0.55 * brilho, maskImage: `linear-gradient(to ${lado < 0 ? 'right' : 'left'}, #000 0%, transparent 95%)`, WebkitMaskImage: `linear-gradient(to ${lado < 0 ? 'right' : 'left'}, #000 0%, transparent 95%)` } as React.CSSProperties} />)}
      </AbsoluteFill>
      {/* Feixe do projetor: passa por baixo da tela (que o cobre), então nunca tinge a mídia. */}
      <AbsoluteFill style={{ ...plano(0.6), mixBlendMode: 'screen' }}>
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0, filter: `blur(${(Math.min(W, H) / 180).toFixed(1)}px)` }} aria-hidden>
          <defs><linearGradient id="sala-feixe" x1="0" y1={apex.y} x2="0" y2={fundoTela} gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={feixe} stopOpacity={0.55 * brilho} /><stop offset="1" stopColor={feixe} stopOpacity={0.12 * brilho} /></linearGradient></defs>
          <polygon data-feixe points={`${apex.x - W * 0.01},${apex.y} ${apex.x + W * 0.01},${apex.y} ${tela.x + tw},${fundoTela} ${tela.x},${fundoTela}`} fill="url(#sala-feixe)" />
          {raios.map((r, i) => <polygon key={i} points={`${apex.x},${apex.y} ${r.a},${fundoTela} ${r.a + W * 0.025},${fundoTela}`} fill={feixe} opacity={r.o * brilho * (0.7 + 0.3 * Math.sin(f / 17 + i))} />)}
        </svg>
        <Poeira n={22} seed="feixe" cor={feixe} k={brilho} area={{ x: tela.x + tw * 0.1, y: fundoTela, w: tw * 0.8, h: apex.y - fundoTela }} />
      </AbsoluteFill>
      {/* Tela: a obra com as cores originais, tremendo como projeção; borda preta de mascaramento. */}
      <AbsoluteFill style={plano(0.6)}>
        <div data-tela style={{ position: 'absolute', left: tela.x, top: tela.y, width: tw, height: th, overflow: 'hidden', background: '#000', boxShadow: `0 0 0 ${Math.max(4, W * 0.004)}px #000, 0 0 ${(W * 0.04).toFixed(0)}px ${rgba(feixe, 0.25 * brilho)}`, opacity: lim(liga * 1.4, 0, 1) }}>
          <div style={{ position: 'absolute', inset: 0, transform: balancoProjetor(f, W) }}><Media asset={asset} len={len} motion="entrar" inicio={inicio} som={som} volume={volume} /></div>
        </div>
      </AbsoluteFill>
      {texto && <AbsoluteFill style={plano(0.6)}><div style={{ position: 'absolute', left: 0, right: 0, top: V ? tela.y - tSize * 1.4 : Math.max(H * 0.03, tela.y - tSize * 1.25), textAlign: 'center', transform: `scale(${pop(f, 16, 12).toFixed(3)})` }}><TextoBrilho size={tSize} luz={color(luz, C.yellow)} brilho={0.85}>{texto}</TextoBrilho></div></AbsoluteFill>}
      {/* Plateia: duas fileiras em silhueta, a da frente maior e mais rápida (parallax); o projetor brilha entre elas. */}
      <AbsoluteFill style={{ ...plano(0.7), background: `radial-gradient(ellipse ${(tw * 0.7).toFixed(0)}px ${(H * 0.22).toFixed(0)}px at ${apex.x}px ${apex.y}px, ${rgba(feixe, 0.16 * brilho)} 0%, transparent 100%)`, pointerEvents: 'none' }} />
      {plateia && <AbsoluteFill style={plano(0.85)}><div style={{ position: 'absolute', left: apex.x - W * 0.05, top: apex.y - W * 0.05, width: W * 0.1, height: W * 0.1, borderRadius: '50%', background: `radial-gradient(circle, ${rgba('#FFFFFF', 0.9 * brilho)} 0%, ${rgba(feixe, 0.5 * brilho)} 25%, transparent 70%)` }} /><Plateia n={V ? 5 : 9} base={V ? H * 0.81 : H * 0.99} cabeca={V ? W * 0.065 : H * 0.05} seed="fila2" luz={feixe} f={f} /></AbsoluteFill>}
      {plateia && <AbsoluteFill style={plano(1.2)}><Plateia n={V ? 3 : 6} base={V ? H * 0.93 : H * 1.07} cabeca={V ? W * 0.1 : H * 0.085} seed="fila1" luz={feixe} f={f + 30} /></AbsoluteFill>}
      <PretoEmVolta x={tela.x} y={tela.y} w={tw} h={th} forca={lim(vin.forca + 0.15, 0, 1)} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ revelação

/** Faixas de cinema (letterbox) que entram com ease e ficam: 2,39:1 no 16:9, 9% em cima e embaixo no 9:16. */
const Letterbox: React.FC<{ k: number }> = ({ k }) => {
  const { W, H, V } = useStage(); const barra = (V ? H * 0.09 : Math.max(0, (H - W / 2.39) / 2)) * lim(k, 0, 1);
  return <AbsoluteFill data-letterbox style={{ pointerEvents: 'none' }}><div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: barra, background: '#000' }} /><div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: barra, background: '#000' }} /></AbsoluteFill>;
};

/** Neon ligando: piscadas curtas e firma no brilho cheio (0–1). */
const ligaNeon = (f: number, at: number, seed: string) => { const d = f - at; if (d < 0) return 0; if (d < 2) return 0.7; if (d < 4) return 0.1; if (d < 6) return 0.85; if (d < 8) return 0.35; return Math.min(1, 0.7 + (d - 8) * 0.06) * neonFlicker(f, seed); };

/**
 * Revelação: faixas de cinema entram, a câmera faz um push-in lento no rosto (`rosto` em frações da imagem) e o título neon
 * de uma cor acende ATRÁS do personagem (PNG em `personagem`; profundidade 2.5D), seguido do contraluz que acende no
 * contorno com um clarão curto. Só com `midia` (cena da obra), a mídia preenche o quadro entre as faixas e o título fica
 * na frente, no terço de baixo; com os dois, a cena vira o fundo (levemente desfocada, sem escurecer).
 */
export const Revelacao: React.FC<Base & { titulo: string; personagem?: string; midia?: string; rosto?: { x: number; y: number }; luz?: string; fundo?: Bg; tom?: string; inicio?: number; vinheta?: number }> = ({ len, titulo, personagem, midia, rosto, luz, fundo = 'solido', tom, inicio, vinheta }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const png = useAsset(personagem); const cena = useAsset(midia); const vin = useVinhetaObra(cena || png, vinheta);
  const corLuz = color(luz, C.yellow);
  const faixas = interpolate(f, [0, 16], [0, 1], { ...clamp, easing: ease });
  const tTitulo = Math.round(len * 0.2); const tRim = Math.round(len * 0.42);
  const titK = ligaNeon(f, tTitulo, titulo); const titIn = slide(f, tTitulo, 16);
  const rim = interpolate(f, [tRim, tRim + 10], [0, 1], { ...clamp, easing: ease });
  const clarao = interpolate(f, [tRim, tRim + 2, tRim + 14], [0, 0.5, 0], clamp);
  const luzK = interpolate(f, [0, len * 0.4], [0.25, 1], { ...clamp, easing: ease });
  const push = interpolate(f, [0, len], [0, 1], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const z = interpolate(f, [0, 22], [1.06, 1], { ...clamp, easing: ease }) + 0.16 * push;
  const rx = lim(Number(rosto?.x ?? 0.5), 0, 1); const ry = lim(Number(rosto?.y ?? 0.26), 0, 1);
  if (!png) {
    // Modo cena: a mídia inteira entre as faixas, push-in no rosto e o título na frente, embaixo.
    const size = fit(titulo, W * (V ? 0.84 : 0.7), V ? 170 : 150, 2);
    return (
      <AbsoluteFill data-revelacao="cena" style={{ overflow: 'hidden', background: '#000' }}>
        <AbsoluteFill style={{ transformOrigin: `${(rx * 100).toFixed(1)}% ${(ry * 100).toFixed(1)}%`, transform: `scale(${z.toFixed(4)})` }}><Media asset={cena} len={len} motion="fixo" inicio={inicio} foco={`${(rx * 100).toFixed(0)}% ${(ry * 100).toFixed(0)}%`} /></AbsoluteFill>
        <VinhetaCinema forca={vin.forca} baixo={vin.baixo} centro={`${(rx * 100).toFixed(0)}% ${(ry * 100).toFixed(0)}%`} />
        <AbsoluteFill style={{ background: `linear-gradient(90deg, transparent 10%, ${rgba(corLuz, 0.55 * clarao)} 50%, transparent 90%)`, mixBlendMode: 'screen', maskImage: `linear-gradient(to bottom, transparent ${V ? 62 : 66}%, #000 ${V ? 67 : 72}%, transparent ${V ? 72 : 78}%)`, WebkitMaskImage: `linear-gradient(to bottom, transparent ${V ? 62 : 66}%, #000 ${V ? 67 : 72}%, transparent ${V ? 72 : 78}%)`, pointerEvents: 'none' } as React.CSSProperties} />
        <div data-revelacao-titulo style={{ position: 'absolute', left: W * 0.06, right: W * 0.06, top: V ? H * 0.6 : H * 0.62, textAlign: 'center', opacity: titK, transform: `translateY(${((1 - lim(titIn, 0, 1.1)) * size * 0.4).toFixed(1)}px)` }}><TextoBrilho size={size} luz={corLuz} brilho={1} piscar={false}>{titulo}</TextoBrilho></div>
        <Letterbox k={faixas} />
      </AbsoluteFill>
    );
  }
  // Modo personagem: fundo, título atrás, personagem, partículas; cada plano com seu parallax.
  // 16:9: personagem no terço direito e o título à esquerda, passando por trás dele (só o fim da palavra fica escondido).
  // 9:16: personagem no centro e o título por cima da cabeça, encostando atrás do topo dela.
  const h = H * (V ? 0.6 : 0.86); const ratio = png.w && png.h ? png.w / png.h : 0.62; const w = h * ratio;
  const pcx = V ? W / 2 : W * 0.7;
  const chao = V ? H * 0.82 : H * 1.02; const x0 = pcx - w / 2; const y0 = chao - h;
  const foco = { x: x0 + rx * w, y: y0 + ry * h };
  const plano = (d: number): React.CSSProperties => ({ transformOrigin: `${((foco.x / W) * 100).toFixed(1)}% ${((foco.y / H) * 100).toFixed(1)}%`, transform: `translate(${(Math.sin(f / 60) * W * 0.004 * d).toFixed(1)}px, 0px) scale(${(1 + (z - 1) * d).toFixed(4)})` });
  const tituloW = V ? W * 0.92 : W * 0.6;
  const size = fit(titulo, tituloW, V ? 250 : 300, 2);
  const tituloY = V ? H * 0.19 : y0 + h * 0.34; const tituloX = V ? W / 2 : W * 0.36;
  const entra = anticipate(f, 0, 20);
  return (
    <AbsoluteFill data-revelacao="personagem" style={{ overflow: 'hidden', background: C.ink }}>
      <AbsoluteFill style={plano(0.4)}>
        <div style={{ position: 'absolute', inset: '-12%' }}>{cena ? <AbsoluteFill style={{ filter: 'blur(5px)' }}><Media asset={cena} len={len} motion="entrar" inicio={inicio} /></AbsoluteFill> : <Background kind={fundo} tint={tom} />}</div>
        {!cena && <AbsoluteFill style={{ background: `radial-gradient(ellipse ${(w * 1.4).toFixed(0)}px ${(h * 0.8).toFixed(0)}px at ${foco.x.toFixed(0)}px ${(y0 + h * 0.4).toFixed(0)}px, ${rgba(corLuz, 0.38 * luzK)} 0%, ${rgba(corLuz, 0.12 * luzK)} 45%, transparent 100%)` }} />}
      </AbsoluteFill>
      <AbsoluteFill style={plano(0.75)}>
        <div data-revelacao-titulo style={{ position: 'absolute', left: tituloX - tituloW / 2, width: tituloW, top: tituloY - size * 0.5, textAlign: 'center', opacity: titK, transform: `scale(${(1.08 - 0.08 * lim(titIn, 0, 1)).toFixed(3)})` }}><TextoBrilho size={size} luz={corLuz} brilho={1.1} piscar={false}>{titulo}</TextoBrilho></div>
      </AbsoluteFill>
      <AbsoluteFill style={plano(1)}>
        <div style={{ position: 'absolute', left: x0 - w * 0.1, top: chao - h * 0.04, width: w * 1.2, height: h * 0.08, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,.7), transparent 70%)' }} />
        <div data-revelacao-personagem style={{ position: 'absolute', left: x0, top: y0 + (1 - entra) * h * 0.08, width: w, height: h, opacity: lim(entra * 1.5, 0, 1), filter: rim > 0.02 ? rimLight(corLuz, h * (0.4 + 0.6 * rim)) : 'drop-shadow(0 12px 24px rgba(0,0,0,.6))' }}>
          <Img src={png.src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%' }} />
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={plano(1.3)}><Poeira n={14} seed="revelacao" cor={corLuz} k={0.8} /></AbsoluteFill>
      <VinhetaCinema forca={vin.forca} baixo={vin.baixo} centro={`${((foco.x / W) * 100).toFixed(0)}% 45%`} />
      {clarao > 0 && <AbsoluteFill data-flash style={{ background: `radial-gradient(ellipse at ${((foco.x / W) * 100).toFixed(0)}% ${((foco.y / H) * 100).toFixed(0)}%, ${rgba(corLuz, 1)}, transparent 55%)`, opacity: clarao, mixBlendMode: 'screen', pointerEvents: 'none' }} />}
      <Letterbox k={faixas} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ silhueta

/**
 * Silhueta: o personagem (PNG recortado em `personagem`, ou uma pose do personagem do projeto em `pose`) entra como
 * silhueta preta contra uma contraluz forte; o contorno acende na cor `luz` e, em `revela` (fração do beat, padrão 0,45),
 * a cor dele aparece com um clarão curto. A sombra projetada cai para a frente, no chão iluminado. `texto`: nome em neon
 * que acende junto com a cor.
 */
export const Silhueta: React.FC<Base & { personagem?: string; pose?: string; luz?: string; texto?: string; lado?: 'esquerda' | 'centro' | 'direita'; revela?: number; fundo?: Bg; tom?: string }> = ({ len, personagem, pose, luz, texto, lado, revela = 0.45, fundo = 'solido', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const png = useAsset(personagem); const ctx = useContext(PersonagemCtx);
  const escolhida = !png && pose ? choosePose(ctx, { pose, seed: 'silhueta' }) : null;
  const src = png?.src || escolhida?.src; const iw = png?.w || escolhida?.w; const ih = png?.h || escolhida?.h;
  const corLuz = color(luz, C.blue);
  const onde = lado || (texto && !V ? 'esquerda' : 'centro');
  const h = H * (V ? 0.46 : 0.8); const ratio = iw && ih ? iw / ih : 0.62; const w = h * ratio;
  const cx = onde === 'esquerda' ? W * (V ? 0.4 : 0.34) : onde === 'direita' ? W * (V ? 0.6 : 0.66) : W / 2;
  const chao = V ? H * 0.68 : H * 0.88;
  const dir = onde === 'direita' ? 1 : -1;
  const entra = anticipate(f, 2, 20);
  const pouso = interpolate(f, [16, 19, 24], [1, 0.965, 1], { ...clamp, easing: Easing.out(Easing.quad) });
  const tR = Math.round(len * lim(revela, 0.15, 0.85));
  const cor = interpolate(f, [tR, tR + 14], [0, 1], { ...clamp, easing: ease });
  const contorno = interpolate(f, [4, 18], [0.35, 1], { ...clamp, easing: ease }) * (1 - 0.35 * cor);
  const clarao = interpolate(f, [tR, tR + 2, tR + 16], [0, 0.55, 0], clamp);
  const contraluz = interpolate(f, [0, 12], [0.4, 1], { ...clamp, easing: ease }) * (0.94 + 0.06 * Math.sin(f / 15));
  const z = interpolate(f, [0, 24], [1.1, 1], { ...clamp, easing: ease }) + interpolate(f, [0, len], [0, 0.07], clamp) + interpolate(f - tR, [0, 3, 12], [0, 0.03, 0], clamp);
  const plano = (d: number): React.CSSProperties => ({ transformOrigin: `${((cx / W) * 100).toFixed(1)}% ${(((chao - h * 0.55) / H) * 100).toFixed(1)}%`, transform: `scale(${(1 + (z - 1) * d).toFixed(4)}) translateX(${(Math.sin(f / 50) * W * 0.004 * d).toFixed(1)}px)` });
  const x = cx + (1 - entra) * dir * W * 0.4;
  const veloc = (anticipate(f, 2, 20) - anticipate(f - 1, 2, 20)) * dir * W * 0.4;
  const respira = 1 + Math.sin(f / 16) * 0.01;
  const figura = (extra: React.CSSProperties) => src ? <Img src={src} style={{ width: '100%', height: '100%', objectFit: 'contain', objectPosition: '50% 100%', ...extra }} /> : <div style={{ width: '100%', height: '100%', borderRadius: '45% 45% 18% 18%', background: '#000', ...extra }} />;
  const tSize = texto ? fit(texto, V ? W * 0.84 : W * 0.4, V ? 170 : 190, 2) : 0;
  const tIn = pop(f, tR + 6, 14);
  return (
    <AbsoluteFill data-silhueta style={{ overflow: 'hidden', background: C.ink }}>
      <AbsoluteFill style={plano(0.4)}>
        <div style={{ position: 'absolute', inset: '-12%' }}><Background kind={fundo} tint={tom} /></div>
        {/* Contraluz atrás do personagem: halo grande na parede e raios saindo de trás da cabeça. */}
        <AbsoluteFill data-contraluz style={{ background: `radial-gradient(ellipse ${(h * 0.75).toFixed(0)}px ${(h * 0.7).toFixed(0)}px at ${cx.toFixed(0)}px ${(chao - h * 0.62).toFixed(0)}px, ${rgba('#FFFFFF', 0.55 * contraluz)} 0%, ${rgba(corLuz, 0.6 * contraluz)} 22%, ${rgba(corLuz, 0.18 * contraluz)} 58%, transparent 100%)` }} />
        <AbsoluteFill style={{ background: `conic-gradient(from 0deg at ${cx.toFixed(0)}px ${(chao - h * 0.8).toFixed(0)}px, transparent 0deg, ${rgba(corLuz, 0.12)} 8deg, transparent 18deg, transparent 40deg, ${rgba(corLuz, 0.1)} 50deg, transparent 62deg, transparent 150deg, ${rgba(corLuz, 0.1)} 160deg, transparent 170deg, transparent 210deg, ${rgba(corLuz, 0.12)} 220deg, transparent 232deg, transparent 300deg, ${rgba(corLuz, 0.1)} 312deg, transparent 324deg)`, opacity: contraluz, transform: `rotate(${(f * 0.08).toFixed(2)}deg)`, transformOrigin: `${cx.toFixed(0)}px ${(chao - h * 0.8).toFixed(0)}px` }} />
      </AbsoluteFill>
      {/* Chão: poça de luz atrás dos pés e a sombra projetada que cai para a frente. */}
      <AbsoluteFill style={plano(0.85)}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: chao, bottom: 0, background: `linear-gradient(to bottom, ${rgba(corLuz, 0.22 * contraluz)} 0%, rgba(0,0,0,0) 35%), #060609` }} />
        <div style={{ position: 'absolute', left: cx - h * 0.6, top: chao - h * 0.04, width: h * 1.2, height: h * 0.1, borderRadius: '50%', background: `radial-gradient(ellipse, ${rgba(corLuz, 0.55 * contraluz)} 0%, transparent 70%)` }} />
        <div data-sombra-projetada style={{ position: 'absolute', left: x - w / 2, top: chao - h, width: w, height: h, transformOrigin: '50% 100%', transform: `scaleY(-0.5) skewX(${(-dir * 14).toFixed(1)}deg)`, filter: 'brightness(0) blur(5px)', opacity: 0.75 * lim(entra, 0, 1), maskImage: 'linear-gradient(to top, #000 0%, transparent 85%)', WebkitMaskImage: 'linear-gradient(to top, #000 0%, transparent 85%)' } as React.CSSProperties}>{figura({})}</div>
      </AbsoluteFill>
      {texto && <AbsoluteFill style={plano(0.9)}><div data-silhueta-texto style={{ position: 'absolute', ...(V ? { left: W * 0.08, right: W * 0.08, top: H * 0.13, textAlign: 'center' } : onde === 'direita' ? { left: W * 0.06, width: W * 0.42, top: H * 0.38, textAlign: 'left' } : { right: W * 0.06, width: W * 0.42, top: H * 0.38, textAlign: 'right' }), transform: `scale(${tIn.toFixed(3)})`, opacity: lim(tIn * 1.5, 0, 1) } as React.CSSProperties}><TextoBrilho size={tSize} luz={corLuz} brilho={1}>{texto}</TextoBrilho></div></AbsoluteFill>}
      <AbsoluteFill style={plano(1)}>
        <div data-silhueta-figura={cor.toFixed(2)} style={{ position: 'absolute', left: x - w / 2, top: chao - h, width: w, height: h, transformOrigin: '50% 100%', transform: `scale(${(2 - pouso).toFixed(4)}, ${(pouso * respira).toFixed(4)})`, filter: `brightness(${cor.toFixed(3)}) ${rimLight(corLuz, h * (0.5 + 0.5 * contorno))}`, opacity: lim(entra * 2, 0, 1) }}>
          {figura(Math.abs(veloc) > 2 ? { filter: `blur(${Math.min(8, Math.abs(veloc) * 0.08).toFixed(1)}px)` } : {})}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={plano(1.3)}><Poeira n={16} seed="silhueta" cor={corLuz} k={0.9} /></AbsoluteFill>
      <VinhetaCinema forca={0.85} baixo={0.7} centro={`${((cx / W) * 100).toFixed(0)}% 45%`} />
      {clarao > 0 && <AbsoluteFill data-flash style={{ background: `radial-gradient(ellipse at ${((cx / W) * 100).toFixed(0)}% ${(((chao - h * 0.6) / H) * 100).toFixed(0)}%, ${rgba(corLuz, 1)}, transparent 60%)`, opacity: clarao, mixBlendMode: 'screen', pointerEvents: 'none' }} />}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ persianas

/** Faixas de persiana como gradiente repetido: `aberto` (0–1) é a fração acesa de cada período; `desvio` anda as lâminas. */
export const faixasPersiana = (angulo: number, periodo: number, aberto: number, desvio: number, cor: string) => {
  const a = lim(aberto, 0.02, 0.95) * periodo; const borda = periodo * 0.08; const o = ((desvio % periodo) + periodo) % periodo;
  return `repeating-linear-gradient(${(180 + angulo).toFixed(1)}deg, transparent ${o.toFixed(1)}px, ${cor} ${(o + borda).toFixed(1)}px, ${cor} ${(o + a).toFixed(1)}px, transparent ${(o + a + borda).toFixed(1)}px, transparent ${(o + periodo).toFixed(1)}px)`;
};

/**
 * Persianas (noir): faixas de luz atravessando uma persiana cortam a sala, uma frase grande de abertura ou gancho (neon de
 * uma cor, `luz`) e, opcionalmente, uma `imagem` (foto ou arte; NUNCA mídia de obra). As lâminas abrem com estouro, depois
 * inclinam e andam devagar; o texto fica legível nas faixas escuras (brilho baixo) e acende inteiro nas faixas de luz.
 */
export const Persianas: React.FC<Base & { texto: string; imagem?: string; luz?: string; angulo?: number; laminas?: number; fundo?: Bg; tom?: string }> = ({ len, texto, imagem, luz, angulo = -22, laminas = 7, fundo = 'solido', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const foto = useAsset(imagem); const corLuz = color(luz, C.yellow);
  const periodo = Math.max(W, H) / lim(laminas, 3, 14);
  const abre = interpolate(f, [2, 10, 14, 18], [0.04, 0.54, 0.42, 0.46], { ...clamp, easing: Easing.out(Easing.cubic) });
  const aberto = abre + 0.06 * Math.sin(f / 40);
  const desvio = f * 0.45 + Math.sin(f / 60) * periodo * 0.08;
  const ang = lim(angulo, -60, 60) + Math.sin(f / 80) * 1.5;
  const luzParede = faixasPersiana(ang, periodo, aberto, desvio, rgba(LUZ_QUENTE, 0.2));
  const sombra = faixasPersiana(ang, periodo, 1 - aberto, desvio + aberto * periodo, 'rgba(0,0,0,.62)');
  const mascara = faixasPersiana(ang, periodo, aberto, desvio, '#000');
  const z = interpolate(f, [0, 24], [1.12, 1], { ...clamp, easing: ease }) + interpolate(f, [0, len], [0, 0.07], { ...clamp, easing: Easing.inOut(Easing.sin) });
  const plano = (d: number): React.CSSProperties => ({ transform: `translate(${(Math.sin(f / 55) * W * 0.006 * d).toFixed(1)}px, ${(Math.cos(f / 70) * H * 0.004 * d).toFixed(1)}px) scale(${(1 + (z - 1) * d).toFixed(4)}) rotate(${(Math.sin(f / 90) * 0.4 * d).toFixed(2)}deg)` });
  const m = W * (V ? 0.08 : 0.07);
  const size = fit(texto, W - 2 * m, V ? 190 : 210, V ? 4 : 3);
  const liga = ligaNeon(f, 8, texto); const sobe = slide(f, 6, 16);
  const cy = V ? H * 0.42 : H * 0.5;
  const textoEl = (style: React.CSSProperties, brilho: number) => <div style={{ position: 'absolute', left: m, right: m, top: cy, transform: `translateY(-50%) translateY(${((1 - lim(sobe, 0, 1.1)) * size * 0.5).toFixed(1)}px)`, textAlign: 'center', ...style }}><TextoBrilho size={size} luz={corLuz} brilho={brilho} piscar={false}>{texto}</TextoBrilho></div>;
  return (
    <AbsoluteFill data-persianas style={{ overflow: 'hidden', background: C.ink }}>
      <AbsoluteFill style={plano(0.4)}>
        <div style={{ position: 'absolute', inset: '-14%' }}>{foto ? <Media asset={foto} len={len} motion="entrar" /> : <Background kind={fundo} tint={tom} />}</div>
        <AbsoluteFill data-persiana-luz style={{ backgroundImage: luzParede, mixBlendMode: 'screen' }} />
        <AbsoluteFill data-persiana-sombra style={{ backgroundImage: sombra }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ ...plano(0.6), background: `radial-gradient(ellipse 60% 40% at ${(50 + Math.sin(f / 90) * 10).toFixed(1)}% 40%, ${rgba(LUZ_QUENTE, 0.07)}, transparent 70%)` }} />
      <AbsoluteFill style={plano(1)}>
        {/* Texto em duas camadas: a base fica sempre legível com brilho baixo; a camada acesa só aparece nas faixas de luz. */}
        {textoEl({ opacity: 0.5 * liga }, 0.4)}
        {textoEl({ opacity: liga, maskImage: mascara, WebkitMaskImage: mascara } as React.CSSProperties, 1.2)}
      </AbsoluteFill>
      <AbsoluteFill style={plano(1.3)}><Poeira n={18} seed="persianas" cor={LUZ_QUENTE} k={0.7} /></AbsoluteFill>
      <LuzCinema de={ang < 0 ? 'direita' : 'esquerda'} luz={LUZ_QUENTE} forca={0.4} vinheta={0.9} baixo={0.75} />
    </AbsoluteFill>
  );
};

export const SCENES_LUZ_SOMBRA: Record<string, React.FC<any>> = { lanterna: Lanterna, salaProjecao: SalaProjecao, revelacao: Revelacao, silhueta: Silhueta, persianas: Persianas };
