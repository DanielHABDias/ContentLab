import { Livre } from './livre';
import React, { createContext, useContext } from 'react';
import { AbsoluteFill, interpolate, random, useCurrentFrame, useVideoConfig, Easing } from 'remotion';
import { Img } from './stage';
import { ANTON, C, Halftone, LuzCinema, TextoBrilho, Panel, Punch, ROUND, Espiral, Stars, TelaTV, NivelTV, anticipate, ease, pop, shake, slide, tvFilter } from './fx';
import { Figura, Mood, PersonagemPose, figW, useHasPersonagem } from './Personagem';
import { IconArt } from './icons';
import { MascaraSobe, useTemposFala } from './movimento';
import { CameraQuadro, CameraSpec, FalaFlutuante, FalaSpec, LetrasQueda, estadoCamera, pontoNaTela, resolverCamera } from './cinema';

/**
 * Cenas do kit de motion do Content Lab. Cada cena recebe `len` (frames do beat) e ajusta os próprios tempos.
 * Mídias entram por referência `media:<id>` (imagem ou vídeo da obra, resolvida pelo editor).
 * Todas as cenas são diagramadas para 16:9 (1920×1080) e para 9:16 (1080×1920, Shorts): no vertical,
 * o conteúdo fica entre 12% e 72% da altura, fora da faixa da interface do Shorts e da legenda.
 */
import { Assets, Background, Camera, Media, OBRAS_ESPELHADAS, isPortrait, tipoObra, useAsset, useObra, useStage, color, fit, clamp, Base, Bg } from './stage';
export { Assets, Background, Camera, Media, isPortrait, useStage } from './stage';
export type { Asset } from './stage';
import { NARRATIVE_SCENES } from './narrative';
import { SCENES_PROFUNDIDADE } from './profundidade3d';
import { SCENES_MOTION_DESIGN, TituloEmpilhado } from './motion-design';
import { ApresentacaoPersonagem } from './apresentacao-personagem';
import { SCENES_PERSONAGENS_PNG } from './personagens-png';
import { SCENES_ELENCO_CINEMA } from './elenco-cinema';
import { SCENES_TRANSICOES } from './transicoes';
import { SCENES_CAPAS } from './capas';
import { SCENES_CINEMA } from './cinema-cenas';
import { SCENES_CONFRONTO } from './confronto';
import { SCENES_ONDA } from './onda-sonora';
import { SCENES_RANKING } from './ranking';
import { SCENES_CAPITULO } from './capitulo';
import { SCENES_LUZ_SOMBRA } from './luz-sombra';
import { EntradaTitulo, TituloCorte } from './titulo';
import { Numero } from './numero';

/** Palavras gigantes em cortes secos, distribuídas pela duração do beat (entradas em titulo.tsx). */
export const Titulo: React.FC<Base & { palavras: string[]; cores?: string[]; fundo?: Bg; tom?: string; modo?: 'corte' | 'empilhar'; entrada?: EntradaTitulo; saida?: 'corte' | 'mergulho'; tons?: string[] }> = props => props.modo === 'empilhar' ? <TituloEmpilhado {...props} fundo={props.fundo || 'meio-tom'} /> : <TituloCorte {...props} />;

/**
 * Frases em caixas Anton com contorno, linha a linha, sobre um fundo que varia; pode riscar uma palavra e fechar com destaque gigante.
 * `estilo` troca o jeito de entrar mantendo a caixa e a borda: `caixas` (estalam), `maquina` (digitadas, com cursor),
 * `carimbo` (descem enormes e batem no lugar com tremor), `camera` (todas ficam na tela e a câmera passa de uma para a outra)
 * e `mascara` (mask reveal: cada caixa sobe de trás de uma linha de luz).
 * Split text: com transcrição, cada linha entra quando a primeira palavra dela é falada (ou em `tempos`, segundos no beat).
 */
export type EstiloFrase = 'caixas' | 'maquina' | 'carimbo' | 'camera' | 'mascara';
export const Frase: React.FC<Base & { linhas: string[]; riscar?: string; destaque?: string; humor?: Mood; fundo?: Bg; tom?: string; estilo?: EstiloFrase; tempos?: number[] }> = ({ len, linhas, riscar, destaque, humor, fundo, tom, estilo = 'caixas', tempos }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage(); const has = useHasPersonagem();
  const gapLinha = estilo === 'maquina' ? Math.min(34, (len * 0.5) / Math.max(1, linhas.length)) : Math.min(16, (len * 0.45) / Math.max(1, linhas.length));
  const falado = useTemposFala(linhas, len, tempos);
  const lineAt = (i: number) => falado ? (falado[i] ?? falado[falado.length - 1]) : Math.round(i * gapLinha);
  const big = destaque ? Math.round(len * 0.55) : Infinity;
  const cursor = estilo === 'camera' ? interpolate(f, linhas.map((_, i) => lineAt(i)), linhas.map((_, i) => i), { ...clamp, easing: Easing.inOut(Easing.cubic) }) : 0;
  const boxed = (line: string, i: number) => {
    const local = f - lineAt(i); const size = fit(line, W - (V ? 200 : 360), V ? 150 : 130, 2);
    const base: React.CSSProperties = { fontFamily: ANTON, fontSize: size, lineHeight: 1.05, maxWidth: W - (V ? 140 : 300), textTransform: 'uppercase', color: i % 2 ? C.yellow : C.white, background: C.ink, padding: '6px 28px', margin: '10px 0', boxShadow: `10px 10px 0 ${i % 2 ? C.red : C.blue}`, border: estilo === 'caixas' ? undefined : `4px solid ${i % 2 ? C.yellow : C.white}` };
    const girar = i % 2 ? 2 : -2;
    let text: React.ReactNode = line; let tf = `rotate(${girar}deg) scale(${local < 1 ? 1.25 : 1})`; const extra: React.CSSProperties = {};
    if (estilo === 'maquina') { const n = Math.max(0, Math.floor(local / 1.1)); text = <>{line.slice(0, n)}<span style={{ opacity: n < line.length && f % 8 < 5 ? 1 : n >= line.length ? 0 : 0.2 }}>▌</span></>; tf = `rotate(${girar * 0.4}deg)`; }
    if (estilo === 'carimbo') { const s = interpolate(local, [0, 4, 7, 10], [2.6, 0.92, 1.04, 1], { ...clamp, easing: Easing.in(Easing.quad) }); tf = `rotate(${girar * 1.6}deg) scale(${s})`; extra.opacity = interpolate(local, [0, 2], [0, 1], clamp); }
    if (estilo === 'camera') { const d = Math.abs(i - cursor); const foco = 1 - Math.min(1, d); tf = `rotate(${girar}deg) scale(${(0.86 + 0.2 * foco).toFixed(3)})`; extra.opacity = 0.42 + 0.58 * foco; extra.filter = foco < 0.5 ? `blur(${((1 - foco * 2) * 2.5).toFixed(1)}px)` : undefined; }
    if (estilo === 'mascara') tf = `rotate(${girar * 0.5}deg)`;
    const body = riscar && line.includes(riscar) && estilo !== 'maquina' ? <>{line.split(riscar)[0]}<span style={{ position: 'relative' }}>{riscar}<span style={{ position: 'absolute', left: -10, right: -10, top: '52%', height: 12, background: C.red, transform: `scaleX(${slide(f, lineAt(i) + 18, 8)})`, transformOrigin: 'left' }} /></span>{line.split(riscar).slice(1).join(riscar)}</> : text;
    const caixa = <div key={i} data-linha={i} style={{ ...base, ...extra, transform: tf }}>{body}</div>;
    return estilo === 'mascara' ? <div key={i} style={{ margin: '4px 0' }}><MascaraSobe local={local} size={size} cor={i % 2 ? C.red : C.blue} atraso={2}>{caixa}</MascaraSobe></div> : caixa;
  };
  const shift = estilo === 'camera' ? ((linhas.length - 1) / 2 - cursor) * (V ? 90 : 62) : 0;
  const dest = f >= big;
  return (
    <AbsoluteFill style={{ transform: shake(f, Number.isFinite(big) ? [big, ...(estilo === 'carimbo' ? linhas.map((_, i) => lineAt(i) + 4) : [])] : estilo === 'carimbo' ? linhas.map((_, i) => lineAt(i) + 4) : [], estilo === 'carimbo' ? 12 : 16) }}>
      {fundo ? <Background kind={fundo} tint={tom} /> : <Stars />}
      <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center', padding: V ? 70 : 120, paddingBottom: V ? 380 : 120 }}>
        <div style={{ transform: `translateY(${shift.toFixed(1)}px)`, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          {!dest && linhas.map((line, i) => (estilo === 'camera' ? f >= lineAt(0) : f >= lineAt(i)) && boxed(line, i))}
        </div>
        {dest && <div style={{ transform: `scale(${interpolate(f - big, [0, 4, 8, len - big], [1.7, 0.95, 1, 1.08], clamp)})` }}><div style={{ display: 'inline-block', background: fundo && fundo !== 'estrelas' && (fundo !== 'solido' || tom === 'branco') ? C.ink : 'transparent', padding: '14px 36px', boxShadow: fundo && fundo !== 'estrelas' && (fundo !== 'solido' || tom === 'branco') ? `14px 14px 0 ${C.red}` : 'none' }}><Punch size={fit(destaque!, W - 220, V ? 220 : 240, V ? 3 : 2)} color={C.yellow} style={{ textAlign: 'center' }}>{destaque}</Punch></div></div>}
        {humor && has && !dest && f >= lineAt(linhas.length) + 6 && <div style={{ marginTop: 30, transform: `scale(${pop(f, lineAt(linhas.length) + 6)})`, position: 'relative', width: figW(300), height: 300 }}><Figura humor={humor} height={300} x={0} y={0} /></div>}
      </AbsoluteFill>
      <LuzCinema de={estilo === 'carimbo' ? 'cima' : 'direita'} luz={estilo === 'camera' ? '#BFD8FF' : '#FFE9C2'} forca={0.8} flashes={[...linhas.map((_, i) => lineAt(i)).slice(1), ...(Number.isFinite(big) ? [big] : [])]} />
    </AbsoluteFill>
  );
};

/**
 * Personagem do projeto em destaque, reagindo, com texto de impacto ao lado (no vertical, texto em cima).
 * `enquadramento`: `inteiro` (corpo todo, padrão), `meio` (do joelho para cima) ou `close` (rosto e ombros, com push-in mais forte).
 * `entrada`: `pulo` (sobe com antecipação e assenta) ou `deslizar` (entra deslizando de lado, passando do ponto).
 */
export type EnquadramentoPersonagem = 'inteiro' | 'meio' | 'close';
/** Texto de HQ sem caixa: letras chapadas com contorno grosso de tinta e sombra seca vermelha (para fundos claros). */
export const TextoHQ: React.FC<{ children: React.ReactNode; size: number; cor?: string; style?: React.CSSProperties }> = ({ children, size, cor = C.white, style }) => (
  <div data-texto-hq style={{ fontFamily: ANTON, fontSize: size, lineHeight: 0.98, textTransform: 'uppercase', color: cor, letterSpacing: size * 0.01, WebkitTextStroke: `${Math.max(3, size * 0.045).toFixed(1)}px ${C.ink}`, paintOrder: 'stroke fill', textShadow: `${(size * 0.05).toFixed(1)}px ${(size * 0.06).toFixed(1)}px 0 ${C.red}, ${(size * 0.07).toFixed(1)}px ${(size * 0.085).toFixed(1)}px 0 ${C.ink}`, ...style }}>{children}</div>
);

export const PersonagemCena: React.FC<Base & { humor?: Mood; texto?: string; subtexto?: string; fundo?: Bg; tom?: string; lado?: 'direita' | 'esquerda'; poses?: Array<{ pose?: string; humor?: Mood }>; enquadramento?: EnquadramentoPersonagem; entrada?: 'pulo' | 'deslizar' }> = ({ len, humor = 'feliz', texto, subtexto, fundo = 'espiral', tom, lado = 'direita', poses, enquadramento = 'inteiro', entrada = 'pulo' }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const right = lado === 'direita';
  // Fundo claro (espiral, halftone, papel): texto de HQ com contorno de tinta; fundo escuro: neon de uma cor.
  const claro = ['espiral', 'halftone', 'papel', 'papel-dobras', 'meio-tom'].includes(fundo);
  const k = enquadramento === 'close' ? 1.9 : enquadramento === 'meio' ? 1.4 : 1;
  const base = V ? 900 : 880; const nh = base * k;
  const cx0 = V ? W / 2 + (right ? 60 : -60) : (right ? 1160 : 140) + figW(base) / 2;
  const nx = cx0 - figW(nh) / 2 + (entrada === 'deslizar' ? (1 - slide(f, 0, 14)) * W * 0.4 * (right ? 1 : -1) : 0);
  const ny = V ? H * 0.68 - nh * (enquadramento === 'close' ? 0.64 : enquadramento === 'meio' ? 0.8 : 1) : enquadramento === 'close' ? -30 : enquadramento === 'meio' ? 70 : 190;
  const textBox: React.CSSProperties = V
    ? { left: 60, right: 60, top: H * 0.13, textAlign: 'center', transformOrigin: 'center' }
    : { [right ? 'left' : 'right']: 120, top: 300, maxWidth: 1000, transformOrigin: right ? 'left' : 'right', textAlign: right ? 'left' : 'right' };
  return (
    <Camera push={enquadramento === 'close' ? 0.0009 : 0.00035}>
      <Background kind={fundo} tint={tom} />
      {/* Câmera: travelling lento em direção ao personagem e leve inclinação; no close, a câmera desce até o rosto. */}
      <AbsoluteFill style={{ transform: `translateX(${(interpolate(f, [0, len], [0, 1], clamp) * (right ? -1 : 1) * W * 0.025).toFixed(1)}px) rotate(${(interpolate(f, [0, len], [-0.8, 0.8], clamp) * (right ? 1 : -1)).toFixed(2)}deg)`, transformOrigin: `${right ? 70 : 30}% 40%` }}>
      {poses?.length
        ? (() => { const i = Math.min(poses.length - 1, Math.floor(f / Math.max(1, len / poses.length))); const p = poses[i]; return <PersonagemPose pose={p.pose} humor={p.humor || humor} height={nh} cx={nx + figW(nh) / 2} bottom={ny + nh} flip={(V ? !right : false) !== (i % 2 === 1)} seed={`personagem${i}`} />; })()
        : <Figura humor={humor} height={nh} x={nx} y={ny} flip={V ? !right : false} tilt={Math.sin(f / 6) * 3} squash={entrada === 'pulo' ? interpolate(f, [0, 4, 9], [0.22, -0.07, 0], clamp) : 0} />}
      {texto && <div style={{ position: 'absolute', ...textBox, transform: `scale(${pop(f, 6)}) rotate(${right ? -4 : 4}deg)` }}>
        {claro
          ? <TextoHQ size={fit(texto, V ? W - 200 : 900, V ? 160 : 200, V ? 3 : 2)} cor={C.white}>{texto}</TextoHQ>
          : <TextoBrilho size={fit(texto, V ? W - 200 : 900, V ? 160 : 200, V ? 3 : 2)} luz={color(tom, C.yellow)} brilho={1.05}>{texto}</TextoBrilho>}
        {subtexto && f >= Math.min(20, len / 3) && <div style={{ marginTop: 24, transform: `scale(${pop(f, Math.min(20, len / 3))})` }}>{claro ? <TextoHQ size={V ? 100 : 120} cor={C.blue}>{subtexto}</TextoHQ> : <TextoBrilho size={V ? 100 : 120} luz={C.blue} brilho={0.9} piscar={false}>{subtexto}</TextoBrilho>}</div>}
      </div>}
      </AbsoluteFill>
      <LuzCinema de={right ? 'esquerda' : 'direita'} luz="#9CC8FF" forca={0.85} flashes={poses?.length ? poses.map((_, i) => Math.round(i * len / poses.length)).slice(1) : []} />
    </Camera>
  );
};

/** Evidência da obra: imagem/vídeo num painel HQ com Ken Burns, etiqueta, legenda e reação opcional do personagem (só a parte de cima, num canto). */
/** Evidência: com `camera` a mídia segue pontos-chave (zoomRosto abre do rosto para a cena); `fala` põe palavras flutuantes ao lado da cabeça. */
export const Evidencia: React.FC<Base & { ajuste?: 'cover' | 'contain'; midia: string; rotulo?: string; legenda?: string; humor?: Mood; movimento?: 'entrar' | 'sair' | 'panoramica' | 'fixo'; fundo?: Bg; tom?: string; tela?: NivelTV; cheia?: boolean; inicio?: number; som?: boolean; volume?: number; zoom?: number; foco?: string; camera?: CameraSpec; fala?: FalaSpec }> = ({ len, midia, rotulo, legenda, humor, ajuste = 'cover', movimento = 'entrar', fundo = 'halftone', tom, tela: telaProp, cheia, inicio, som, volume, zoom, foco, camera, fala }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage(); const { fps } = useVideoConfig();
  const asset = useAsset(midia);
  // Filme, desenho e série: TV forte por padrão (a mídia já sai espelhada pelo Img/Media do kit).
  const tela: NivelTV = telaProp ?? (OBRAS_ESPELHADAS.has(tipoObra(useObra(), asset) || '') ? 'forte' : false);
  const tvMidia = tvFilter(tela, Math.min(W, H));
  const full = cheia ?? false;
  const reage = Boolean(humor) && useHasPersonagem();
  // Capa/pôster vertical no 16:9: painel em pé, do tamanho da proporção da imagem, para não cortar o rosto.
  const tall = !full && !V && isPortrait(asset);
  const tallH = 880; const tallW = tall ? Math.max(420, Math.min(900, tallH * (asset!.w! / asset!.h!))) : 0;
  const box = full ? { x: -10, y: -10, w: W + 20, h: H + 20 } : tall ? { x: (W - tallW) / 2 - (reage ? 200 : 0), y: (H - tallH) / 2, w: tallW, h: tallH } : V ? { x: 40, y: H * 0.13, w: W - 80, h: H * 0.5 } : { x: reage ? 90 : 180, y: 110, w: reage ? 1300 : 1560, h: 820 };
  // Imagem vertical em tela cheia: o rosto costuma ficar no terço de cima.
  const focus = foco || (full && isPortrait(asset) ? '50% 28%' : undefined);
  const peek = reage ? interpolate(f, [2, 10], [0, 1], { ...clamp, easing: ease }) : 0;
  const nh = V ? 760 : 620;
  return (
    <>
    <Camera from={1.1} fixed={movimento === 'fixo' || (Boolean(camera) && full)}>
      <Background kind={fundo} tint={tom} />
      {tall && <AbsoluteFill style={{ opacity: 0.6 }}><Media asset={asset} len={len} motion={movimento === 'fixo' ? 'fixo' : 'panoramica'} style={{ filter: 'blur(26px) brightness(.5) saturate(1.2)' }} /></AbsoluteFill>}
      <Panel x={box.x} y={box.y} w={box.w} h={box.h} rotate={full ? 0 : -1.2} bg={C.ink} style={tela ? { borderRadius: 30 } : full ? { border: 'none', boxShadow: 'none' } : undefined}>
        {camera ? <CameraQuadro spec={camera} len={len}><Media asset={asset} len={len} fit={ajuste} motion="fixo" inicio={inicio} som={som} volume={volume} zoom={zoom} foco={focus} style={tvMidia ? { filter: tvMidia } : undefined} /></CameraQuadro>
          : <Media asset={asset} len={len} fit={ajuste} motion={movimento} inicio={inicio} som={som} volume={volume} zoom={zoom} foco={focus} style={tvMidia ? { filter: tvMidia } : undefined} />}
        {tela ? <TelaTV nivel={tela} /> : null}
        {rotulo && <div style={{ position: 'absolute', left: 0, top: 0, background: C.yellow, borderRight: `7px solid ${C.ink}`, borderBottom: `7px solid ${C.ink}`, padding: '8px 22px', fontFamily: ANTON, fontSize: V ? 56 : 52, color: C.ink, transform: `translateX(${(1 - anticipate(f, 3, 12)) * -400}px)` }}>{rotulo}</div>}
      </Panel>
      {legenda && f >= 10 && <div style={{ position: 'absolute', left: V ? 50 : reage ? 140 : 260, right: V ? 50 : undefined, top: V ? box.y + box.h + 50 : undefined, bottom: V ? undefined : 70, textAlign: V ? 'center' : 'left', transform: `scale(${pop(f, 10)}) rotate(-1.5deg)`, transformOrigin: V ? 'center' : 'left' }}><span style={{ fontFamily: ANTON, fontSize: V ? 80 : 74, lineHeight: 1.3, color: '#fff', background: C.ink, padding: '4px 26px', boxShadow: `10px 10px 0 ${C.red}`, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{legenda}</span></div>}
      {reage && <div style={{ position: 'absolute', right: V ? -40 : 20, top: (V ? H * 0.72 : H) - nh * 0.62 * peek, width: figW(nh), height: nh * 0.62, overflow: 'hidden' }}>
        <Figura humor={humor} height={nh} x={0} y={0} tilt={Math.sin(f / 8) * 3} flip />
      </div>}
      {tela !== 'sutil' && <LuzCinema de="cima" forca={0.7} flashes={[0]} />}
    </Camera>
    {fala && <FalaFlutuante spec={fala} posicao={(p, t) => {
      // A âncora é um ponto da mídia: segue a câmera (se houver) e a caixa do painel.
      const q = camera ? pontoNaTela(p, estadoCamera(resolverCamera(camera, len / fps), t, len / fps)) : p;
      return { x: (box.x + q.x * box.w) / W, y: (box.y + q.y * box.h) / H };
    }} />}
    </>
  );
};

/**
 * Aparte do personagem (momentos cômicos, opinião): a cena da obra continua atrás e desfoca; o personagem aparece
 * INTEIRO, subindo pela borda de baixo, com o resto do corpo fora do quadro. Cada fala é uma pose nova
 * em stop motion: troca seca de desenho e de lugar, sem quadros intermediários, com uma tremidinha.
 * Um balão com ícone ou texto mostra o que ele diz. No fim ele sai de uma vez e o fundo volta nítido.
 */
export const Aparte: React.FC<Base & { midia?: string; inicio?: number; falas: Array<{ pose?: string; humor?: Mood; icone?: string; texto?: string }>; fundo?: Bg; tom?: string }> = ({ len, midia, inicio, falas, fundo = 'solido', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia);
  const n = Math.max(1, Math.min(5, falas.length));
  const inAt = 3; const outAt = Math.max(inAt + 10, len - 6);
  const step = (outAt - inAt) / n; const k = Math.min(n - 1, Math.max(0, Math.floor((f - inAt) / step))); const localAt = inAt + k * step; const local = f - localAt;
  const fala = falas[k] || {};
  // Entrada e saída em dois "quadros" de stop motion, não em animação contínua.
  const shown = f < inAt ? 0 : f < inAt + 2 ? 0.55 : f < outAt ? 1 : f < outAt + 2 ? 0.55 : 0;
  const blur = 18 * interpolate(f, [0, inAt + 3], [0, 1], clamp) * (1 - interpolate(f, [outAt, outAt + 5], [0, 1], clamp));
  const spots = V ? [0, -0.17, 0.16, -0.06, 0.1] : [0, -0.2, 0.18, -0.08, 0.12];
  const cx = W / 2 + spots[k % spots.length] * W;
  const flip = k % 2 === 1;
  // Figura inteira; ~28% do corpo (pernas) fica abaixo da borda, para tronco, braços e mãos aparecerem.
  const nh = V ? H * 0.56 : H * 0.95;
  const bottom = H + nh * 0.28 + (1 - shown) * nh * 0.75;
  const top = bottom - nh;
  // O balão é o da última fala com ícone ou texto: continua na tela enquanto as poses trocam e só estala quando muda.
  let b = k; while (b > 0 && !(falas[b]?.icone || falas[b]?.texto)) b -= 1;
  const said = falas[b] || {}; const bubbleLocal = f - (inAt + b * step);
  const pop_ = bubbleLocal < 1 ? 1.25 : 1;
  const bubbleOn = shown === 1 && bubbleLocal >= 2 && (said.icone || said.texto);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ filter: blur > 0.3 ? `blur(${blur}px) brightness(${1 - blur / 45})` : undefined, transform: `scale(${1.04 + blur / 300})` }}>
        {asset ? <Media asset={asset} len={len} motion="panoramica" inicio={inicio} /> : <Background kind={fundo} tint={tom} />}
      </AbsoluteFill>
      {shown > 0 && <PersonagemPose pose={fala.pose} humor={fala.humor || 'feliz'} height={nh} cx={cx} bottom={bottom} flip={flip} seed={`aparte${k}`} />}
      {bubbleOn && (
        <div style={{ position: 'absolute', left: cx, top: top - (V ? 30 : 20), transform: `translate(-50%, -100%) scale(${pop_}) rotate(${(b % 2 ? 3 : -3)}deg)`, transformOrigin: '50% 100%' }}>
          <div style={{ background: '#fff', border: `8px solid ${C.ink}`, borderRadius: 46, boxShadow: `12px 12px 0 ${C.ink}`, padding: '22px 34px', display: 'flex', alignItems: 'center', gap: 22, maxWidth: V ? W - 120 : 900 }}>
            {said.icone && <IconArt name={said.icone} size={said.texto ? (V ? 170 : 150) : (V ? 260 : 210)} />}
            {said.texto && <span style={{ fontFamily: ANTON, fontSize: fit(said.texto, V ? W - 360 : 640, V ? 96 : 92, 2), color: C.ink, textTransform: 'uppercase', lineHeight: 1 }}>{said.texto}</span>}
          </div>
          <div style={{ width: 0, height: 0, margin: '0 auto', borderLeft: '26px solid transparent', borderRight: '26px solid transparent', borderTop: `42px solid ${C.ink}` }} />
        </div>
      )}
      <LuzCinema de={k % 2 ? 'direita' : 'esquerda'} forca={0.8} flashes={Array.from({ length: n }, (_, j) => Math.round(inAt + j * step))} />
    </AbsoluteFill>
  );
};

/** Página HQ com 2–3 painéis que entram em sequência (lado a lado no 16:9, empilhados no 9:16). */
export const Pagina: React.FC<Base & { paineis: Array<{ midia?: string; humor?: Mood; rotulo?: string; onomatopeia?: string; tom?: string }>; conclusao?: string }> = ({ len, paineis, conclusao }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const assets = useContext(Assets);
  const n = Math.min(3, Math.max(1, paineis.length)); const gap = Math.max(8, Math.round((len * (conclusao ? 0.55 : 0.75)) / n));
  const typedAt = n * gap + 4; const chars = Math.max(0, Math.floor((f - typedAt) / 1.5));
  const area = V ? { top: H * 0.12, h: H * 0.58 } : { top: 80, h: 640 };
  const rect = (i: number) => V
    ? { x: 60 + (i % 2) * 24, y: area.top + i * (area.h / n), w: W - 144, h: area.h / n - 34 }
    : { x: 70 + i * ((n === 3 ? 560 : n === 2 ? 840 : 1300) + 50), y: 80 + (i % 2) * 30, w: n === 3 ? 560 : n === 2 ? 840 : 1300, h: 640 };
  return (
    <Camera>
      <Halftone />
      {paineis.slice(0, 3).map((p, i) => { const r = rect(i); const nh = Math.min(r.h * 0.85, 460); return f >= i * gap && (
        <Panel key={i} x={r.x} y={r.y} w={r.w} h={r.h} rotate={[-2, 1.5, -1][i]} bg={color(p.tom, ['#d9cfbd', C.yellow, '#e8e2d6'][i])} style={{ opacity: interpolate(f, [i * gap, i * gap + 3], [0, 1], clamp), transform: `translate${V ? 'X' : 'Y'}(${(1 - slide(f, i * gap, 9)) * (V ? (i % 2 ? 300 : -300) : 80)}px) rotate(${[-2, 1.5, -1][i]}deg)` }}>
          {p.midia ? <Media asset={assets[p.midia.replace(/^media:/, '')] || null} len={len} fit={assets[p.midia.replace(/^media:/, '')]?.kind === 'video' ? 'cover' : 'contain'} /> : <><Espiral bg={color(p.tom, ['#d9cfbd', C.yellow, '#e8e2d6'][i])} color="rgba(11,11,16,.2)" arms={10} /><Figura humor={p.humor || 'bravo'} height={nh} x={(r.w - figW(nh)) / 2} y={r.h - nh * 0.95} squash={interpolate(f - i * gap, [0, 4, 10], [0.3, -0.1, 0], clamp)} /></>}
          {p.onomatopeia && <div style={{ position: 'absolute', right: 20, top: 30, transform: `rotate(12deg) scale(${pop(f, i * gap + 6)})` }}><Punch size={V ? 96 : 110} color={C.red} split={3}>{p.onomatopeia}</Punch></div>}
          {p.rotulo && <div style={{ position: 'absolute', left: 0, bottom: 0, background: '#fff', borderRight: `6px solid ${C.ink}`, borderTop: `6px solid ${C.ink}`, padding: '8px 18px', fontFamily: ANTON, fontSize: V ? 46 : 40, color: C.ink, maxWidth: r.w - 40 }}>{p.rotulo}</div>}
        </Panel>
      ); })}
      {conclusao && f >= typedAt && <div style={{ position: 'absolute', left: 30, right: 30, top: V ? area.top + area.h + 30 : undefined, bottom: V ? undefined : 70, textAlign: 'center' }}><span style={{ fontFamily: ANTON, fontSize: V ? 88 : 100, color: '#fff', background: C.ink, padding: '6px 34px', boxShadow: `10px 10px 0 ${C.red}` }}>{conclusao.slice(0, chars)}<span style={{ opacity: f % 10 < 5 ? 1 : 0 }}>|</span></span></div>}
      <LuzCinema de="cima" forca={0.75} flashes={Array.from({ length: n }, (_, i) => i * gap).slice(1)} />
    </Camera>
  );
};

/** Ficha com barras que enchem (atributos, estatísticas) e carimbo opcional. */
export const Ficha: React.FC<Base & { titulo: string; itens: Array<{ rotulo: string; valor: number }>; carimbo?: string; humor?: Mood; midia?: string }> = ({ len, titulo, itens, carimbo, humor = 'feliz', midia }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const asset = useAsset(midia);
  const step = Math.max(6, Math.min(16, (len * 0.6) / Math.max(1, itens.length)));
  const stampAt = Math.round(itens.length * step + 14);
  const pic = V ? { x: 60, y: H * 0.1, w: W - 120, h: H * 0.24 } : { x: 90, y: 170, w: 600, h: 740 };
  const sheet = V ? { x: 50, y: H * 0.37, w: W - 100, h: H * 0.36 } : { x: 760, y: 150, w: 1020, h: 780 };
  const n = Math.min(5, itens.length);
  return (
    <Camera>
      <Halftone bg={C.blue} dot="rgba(255,255,255,.12)" />
      {asset ? <Panel x={pic.x} y={pic.y} w={pic.w} h={pic.h} rotate={2} bg={C.ink}><Media asset={asset} len={len} /></Panel> : <Figura humor={humor} height={V ? pic.h * 1.1 : 700} x={V ? (W - figW(pic.h * 1.1)) / 2 : 120} y={V ? pic.y : 300} squash={interpolate(f, [0, 4, 9], [0.25, -0.08, 0], clamp)} tilt={Math.sin(f / 12) * 2} />}
      <Panel x={sheet.x} y={sheet.y} w={sheet.w} h={sheet.h} rotate={-1.5}>
        <div style={{ position: 'absolute', left: 40, top: 26, fontFamily: ANTON, fontSize: 64, color: C.ink }}>{titulo}</div>
        {itens.slice(0, n).map((item, i) => {
          const start = 8 + i * step; const p = slide(f, start, 14); const low = item.valor <= 10;
          return (
            <div key={i} style={{ position: 'absolute', left: 40, top: 130 + i * ((sheet.h - 190) / Math.max(4, n)), width: sheet.w - 100, opacity: interpolate(f, [start - 3, start], [0, 1], clamp), transform: `translateX(${(1 - slide(f, start - 3, 6)) * 60}px)` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: ANTON, fontSize: 48, color: C.ink }}><span>{item.rotulo}</span><span style={{ color: low ? C.red : C.ink }}>{Math.round(item.valor * p)}</span></div>
              <div style={{ height: 30, border: `5px solid ${C.ink}`, background: '#fff' }}><div style={{ width: `${Math.max(2, item.valor) * p}%`, height: '100%', background: low ? C.red : C.yellow, backgroundImage: 'repeating-linear-gradient(45deg, rgba(0,0,0,.15) 0 10px, transparent 10px 20px)' }} /></div>
            </div>
          );
        })}
        {carimbo && f >= stampAt && <div style={{ position: 'absolute', right: 40, bottom: 30, transform: `rotate(-12deg) scale(${interpolate(f, [stampAt, stampAt + 4, stampAt + 8], [2.4, 0.9, 1], clamp)})`, border: `8px solid ${C.red}`, color: C.red, fontFamily: ANTON, fontSize: 80, padding: '0 26px', background: 'rgba(242,232,213,.85)' }}>{carimbo}</div>}
      </Panel>
      <LuzCinema de="esquerda" luz="#CFE0FF" forca={0.8} flashes={[stampAt]} />
    </Camera>
  );
};

/** Fórmula com cartas e operadores (em linha no 16:9, em coluna no 9:16); cartas podem "virar"; carimbo final. */
export const Formula: React.FC<Base & { titulo?: string; termos: Array<{ rotulo: string; valor: string; vira?: string }>; operadores?: string[]; carimbo?: string; humor?: Mood; fundo?: Bg; tom?: string }> = ({ len, titulo, termos, operadores, carimbo, humor = 'confuso', fundo = 'grade-neon', tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const n = Math.min(4, termos.length); const ops = operadores || Array.from({ length: n - 1 }, (_, i) => (i === n - 2 ? '=' : '×'));
  const step = Math.max(6, Math.round((len * 0.3) / n)); const flipAt = Math.round(len * 0.4); const zoomAt = carimbo ? Math.round(len * 0.62) : Infinity;
  const cardW = V ? W - 260 : n >= 4 ? 360 : 460; const cardH = V ? Math.min(230, (H * 0.5) / n - 70) : 240;
  const total = n * cardW + (n - 1) * 120; const left = (W - total) / 2;
  const pos = (i: number) => V ? { x: (W - cardW) / 2, y: H * 0.2 + i * (cardH + 90) } : { x: left + i * (cardW + 120), y: 330 };
  const last = pos(n - 1);
  // Câmera: segue o termo que acabou de entrar (puxa o centro do quadro para ele, com push-in leve) e só depois vai ao carimbo.
  const tempos = Array.from({ length: n }, (_, i) => 4 + i * step);
  const centros = Array.from({ length: n }, (_, i) => ({ x: pos(i).x + cardW / 2, y: pos(i).y + cardH / 2 }));
  const seguir = (eixo: 'x' | 'y') => interpolate(f, tempos.flatMap((t, i) => [t + 6, t + 6 + step * 0.6].map(v => v + i * 0.001)), tempos.flatMap((_, i) => [centros[i][eixo], centros[i][eixo]]), { ...clamp, easing: ease });
  const foco = { x: n > 1 ? seguir('x') : centros[0].x, y: n > 1 ? seguir('y') : centros[0].y };
  const zoom = Number.isFinite(zoomAt) ? interpolate(f, [zoomAt, zoomAt + 8], [1, 1.6], { ...clamp, easing: ease }) : 1;
  return (
    <Camera>
      <Background kind={fundo} tint={tom} />
      <AbsoluteFill style={{ transform: `translate(${((W / 2 - foco.x) * 0.3).toFixed(1)}px, ${((H / 2 - foco.y) * 0.22).toFixed(1)}px) scale(${(1.03 + Math.min(1, f / Math.max(1, len * 0.6)) * 0.05).toFixed(4)})` }}>
      <AbsoluteFill style={{ transform: `scale(${zoom})`, transformOrigin: `${last.x + cardW / 2}px ${last.y + cardH / 2}px` }}>
        {titulo && <div style={{ position: 'absolute', top: V ? H * 0.1 : 70, width: '100%', textAlign: 'center', transform: `scale(${pop(f, 0)})` }}><Punch size={V ? 96 : 110} color={C.yellow}>{titulo}</Punch></div>}
        {termos.slice(0, n).map((term, i) => {
          const at = 4 + i * step; const flipFrame = term.vira ? flipAt + i * 6 : Infinity; const flipped = f >= flipFrame; const p = pos(i);
          const turn = term.vira ? interpolate(f, [flipFrame - 4, flipFrame, flipFrame + 4], [1, 0, 1], clamp) : 1;
          return f >= at && <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: p.x, top: p.y, width: cardW, transform: `scale(${pop(f, at, 9)}) scaleX(${turn}) rotate(${Math.sin((f + i * 20) / 20) * 1.2}deg)` }}>
              <div style={{ background: C.paper, border: `8px solid ${C.ink}`, boxShadow: `12px 12px 0 ${flipped ? C.red : [C.blue, C.yellow, C.red, C.blue][i]}`, padding: '22px 20px', textAlign: 'center' }}>
                <div style={{ fontFamily: ROUND, fontWeight: 900, fontSize: 32, color: '#555' }}>{term.rotulo}</div>
                <div style={{ fontFamily: ANTON, fontSize: Math.min(V ? 110 : 120, (V ? 1100 : 900) / Math.max(4, (flipped ? term.vira! : term.valor).length)), color: flipped ? C.red : C.ink, lineHeight: 1.1 }}>{flipped ? term.vira : term.valor}</div>
              </div>
            </div>
            {i < n - 1 && f >= at + 4 && <div style={{ position: 'absolute', left: V ? W / 2 - 40 : p.x + cardW + 22, top: V ? p.y + cardH + 4 : 410, transform: `scale(${pop(f, at + 4)})` }}><Punch size={V ? 90 : 120} style={{ fontFamily: "Arial, sans-serif", fontWeight: 900 }}>{ops[i]}</Punch></div>}
          </React.Fragment>;
        })}
        {!V && f >= flipAt + 8 && f < zoomAt && <Figura humor={humor} height={340} x={interpolate(f, [flipAt + 8, flipAt + 18], [1950, 1560], { ...clamp, easing: ease })} y={720} tilt={-10 + Math.sin(f / 5) * 4} />}
      </AbsoluteFill>
      </AbsoluteFill>
      {f >= zoomAt && <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', paddingBottom: V ? 300 : 0 }}><div style={{ transform: `rotate(-8deg) scale(${interpolate(f, [zoomAt + 8, zoomAt + 12, zoomAt + 16], [2.6, 0.92, 1], clamp)})`, border: `12px solid ${C.red}`, padding: '0 40px', opacity: f >= zoomAt + 8 ? 1 : 0 }}><TextoBrilho size={Math.min(V ? 150 : 190, (V ? 1700 : 2600) / Math.max(8, carimbo!.length))} luz={C.red} nucleo="cor" brilho={1.1}>{carimbo}</TextoBrilho></div></AbsoluteFill>}
      <LuzCinema de="cima" luz="#FFE9C2" forca={0.8} flashes={[Math.round(len * 0.4), ...(Number.isFinite(zoomAt) ? [zoomAt + 8] : [])]} />
    </Camera>
  );
};

/** Lista como fichas empilhadas em perspectiva, cada uma com ✓; conclusão opcional. */
export const Lista: React.FC<Base & { titulo: string; subtitulo?: string; prefixo?: string; itens: Array<{ titulo: string; texto?: string }>; conclusao?: string; humor?: Mood; fundo?: Bg; tom?: string }> = ({ len, titulo, subtitulo, prefixo = 'ITEM', itens, conclusao, humor = 'determinado', fundo, tom }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const n = Math.min(5, itens.length); const step = Math.max(8, Math.round((len * 0.65) / n)); const endAt = 14 + n * step;
  const gap = V ? Math.min(200, (H * 0.42) / n) : n > 3 ? 165 : 225; const cardW = V ? W - 160 : 1080;
  // Câmera: acompanha o item ativo, descendo e aproximando a cada ficha que entra.
  const ativoK = interpolate(f, [8, ...Array.from({ length: n }, (_, i) => 14 + i * step)], [0, ...Array.from({ length: n }, (_, i) => i + 1)], { ...clamp, easing: ease });
  return (
    <Camera>
      {fundo ? <Background kind={fundo} tint={tom} /> : <Halftone bg="#1b2943" dot="rgba(255,255,255,.09)" />}
      <div style={{ position: 'absolute', left: V ? 60 : 110, right: V ? 60 : undefined, top: V ? H * 0.1 : 130, transform: `translateX(${(1 - slide(f, 0, 10)) * -400}px)` }}><Punch size={V ? 100 : 110} color={C.yellow}>{titulo}</Punch>{subtitulo && <div style={{ fontFamily: ROUND, fontWeight: 900, fontSize: 44, color: '#fff', marginTop: 8 }}>{subtitulo}</div>}</div>
      <div style={{ position: 'absolute', left: V ? 50 : 110, top: V ? H * 0.25 : 320, width: cardW + 80, perspective: 1600, transform: `translate(${(-ativoK * (V ? 10 : 26)).toFixed(1)}px, ${(-ativoK * gap * 0.12).toFixed(1)}px) scale(${(1 + ativoK * 0.012).toFixed(4)})`, transformOrigin: 'top left' }}>
        {itens.slice(0, n).map((item, i) => {
          const at = 14 + i * step; const p = slide(f, at, 10); const active = f >= at && (i === n - 1 || f < at + step);
          const tone = [C.blue, C.yellow, C.red, '#3ddc84', '#b79ae4'][i];
          return (
            <div key={i} style={{ position: 'absolute', left: i * (V ? 16 : 40), top: i * gap, width: cardW, opacity: p, transform: `translateY(${(1 - p) * 300}px) rotateX(${(1 - p) * 60 + 8}deg) scale(${active ? 1.03 : 0.97})`, transformOrigin: 'top' }}>
              <div style={{ display: 'inline-block', background: tone, border: `6px solid ${C.ink}`, borderBottom: 'none', padding: '4px 26px', fontFamily: ANTON, fontSize: 38, color: C.ink, borderRadius: '14px 14px 0 0' }}>{prefixo} {String(i + 1).padStart(2, '0')}</div>
              <div style={{ background: C.paper, border: `6px solid ${C.ink}`, boxShadow: `10px 10px 0 ${C.ink}`, padding: '10px 30px', display: 'flex', alignItems: 'center', gap: 30, filter: active ? undefined : 'brightness(.8)' }}>
                <span style={{ fontFamily: ANTON, fontSize: n > 3 ? 60 : 76, color: C.ink, whiteSpace: V ? 'normal' : 'nowrap', lineHeight: 1.05 }}>{item.titulo}</span>
                {item.texto && !V && <span style={{ fontFamily: ROUND, fontWeight: 800, fontSize: 34, color: '#444' }}>{item.texto}</span>}
                {f >= at + 10 && <span style={{ marginLeft: 'auto', width: 74, height: 74, flexShrink: 0, borderRadius: 40, background: tone, border: `6px solid ${C.ink}`, fontFamily: ANTON, fontSize: 50, lineHeight: '62px', textAlign: 'center', transform: `scale(${pop(f, at + 10)}) rotate(-10deg)` }}>✓</span>}
              </div>
            </div>
          );
        })}
      </div>
      {conclusao && f >= endAt && <div style={{ position: 'absolute', right: V ? 50 : 90, left: V ? 50 : undefined, top: V ? H * 0.25 + n * gap + 60 : 70, textAlign: V ? 'center' : undefined, transform: `scale(${pop(f, endAt)}) rotate(2deg)`, transformOrigin: V ? 'center' : 'right' }}><div style={{ display: 'inline-block', background: C.yellow, border: `6px solid ${C.ink}`, boxShadow: `10px 10px 0 ${C.ink}`, padding: '6px 26px' }}><Punch size={64} color={C.ink} split={2}>{conclusao}</Punch></div></div>}
      {!V && <Figura humor={f >= endAt ? 'feliz' : humor} height={620} x={1340} y={360} squash={itens.slice(0, n).reduce((sum, _, i) => sum + interpolate(f - (14 + i * step), [0, 4, 10], [0, 0.12, 0], clamp), 0)} tilt={Math.sin(f / 14) * 2} />}
      <LuzCinema de="esquerda" luz="#CFE0FF" forca={0.8} flashes={itens.slice(0, n).map((_, i) => 14 + i * step)} />
    </Camera>
  );
};

/** Comparação (lado a lado no 16:9, em cima e embaixo no 9:16), com "VS" e veredito opcional. */
export const Comparacao: React.FC<Base & { esquerda: { titulo: string; midia?: string; inicio?: number; humor?: Mood; tom?: string }; direita: { titulo: string; midia?: string; inicio?: number; humor?: Mood; tom?: string }; veredito?: string }> = ({ len, esquerda, direita, veredito }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const assets = useContext(Assets);
  const side = (s: typeof esquerda, i: number) => {
    const at = i * Math.round(len * 0.18); const tone = color(s.tom, i ? C.red : C.blue);
    const box: React.CSSProperties = V
      ? { left: 0, top: i ? H * 0.42 : H * 0.08, width: W, height: H * 0.36, clipPath: i ? 'polygon(0 6%, 100% 0, 100% 100%, 0 100%)' : 'polygon(0 0, 100% 0, 100% 94%, 0 100%)', transform: `translateX(${(1 - slide(f, at, 9)) * (i ? W : -W)}px)` }
      : { left: i ? 980 : 0, top: 0, width: 940, height: 1080, clipPath: i ? 'polygon(8% 0, 100% 0, 100% 100%, 0 100%)' : 'polygon(0 0, 100% 0, 92% 100%, 0 100%)', transform: `translateX(${(1 - slide(f, at, 9)) * (i ? 900 : -900)}px)` };
    const inner = V ? '50px 60px 130px 60px' : '120px 90px 200px 90px';
    const nh = V ? H * 0.22 : 560;
    return f >= at && <div key={i} style={{ position: 'absolute', background: tone, ...box }}>
      <div style={{ position: 'absolute', inset: inner, border: `8px solid ${C.ink}`, background: C.ink, overflow: 'hidden', transform: `rotate(${i ? 1.5 : -1.5}deg)` }}>{s.midia ? <Media asset={assets[s.midia.replace(/^media:/, '')] || null} len={len} fit={assets[s.midia.replace(/^media:/, '')]?.kind === 'video' ? 'cover' : 'contain'} motion={i ? 'sair' : 'entrar'} inicio={s.inicio} /> : <><Espiral bg={tone} color="rgba(11,11,16,.25)" arms={10} /><Figura humor={s.humor || 'bravo'} height={nh} x={V ? (W - 120 - figW(nh)) / 2 : 230} y={V ? 10 : 60} /></>}</div>
      <div style={{ position: 'absolute', bottom: V ? 26 : 70, width: '100%', textAlign: 'center' }}><Punch size={V ? 80 : 90}>{s.titulo}</Punch></div>
    </div>;
  };
  const vsAt = Math.round(len * 0.36); const verdictAt = Math.round(len * 0.6);
  return (
    <AbsoluteFill style={{ background: C.ink, transform: shake(f, [vsAt], 14) }}>
      {side(esquerda, 0)}{side(direita, 1)}
      {f >= vsAt && <div style={{ position: 'absolute', left: W / 2 - 120, top: (V ? H * 0.42 : H / 2) - 120, transform: `scale(${interpolate(f, [vsAt, vsAt + 4, vsAt + 8], [3, 0.9, 1], clamp)}) rotate(-6deg)`, background: C.yellow, border: `10px solid ${C.ink}`, borderRadius: 140, width: 240, height: 240, display: 'flex', justifyContent: 'center', alignItems: 'center' }}><Punch size={130} color={C.ink} split={3}>VS</Punch></div>}
      <LuzCinema de="cima" forca={0.7} flashes={[vsAt, verdictAt]} />
      {veredito && f >= verdictAt && <div style={{ position: 'absolute', top: V ? H * 0.8 : 40, left: 30, right: 30, textAlign: 'center', transform: `scale(${pop(f, verdictAt)})` }}><span style={{ fontFamily: ANTON, fontSize: 80, background: '#fff', color: C.ink, border: `7px solid ${C.ink}`, padding: '4px 30px', boxShadow: `10px 10px 0 ${C.ink}` }}>{veredito}</span></div>}
    </AbsoluteFill>
  );
};

/**
 * Encerramento: nome do canal letra a letra (opcional), personagem trocando de pose, balão com pergunta e botão.
 * Com `midia` (thumbnail do vídeo completo) e `video` (título dele), vira a chamada para o vídeo completo:
 * a thumbnail num painel com o título embaixo, e o personagem menor no canto com o balão.
 */
export const Cta: React.FC<Base & { titulo?: string; pergunta: string; botao?: string; tom?: string; midia?: string; video?: string }> = ({ len, titulo = '', pergunta, botao, tom, midia, video }) => {
  const f = useCurrentFrame(); const { W, H, V } = useStage();
  const thumb = useAsset(midia);
  const letters = titulo.split('');
  const moods: Mood[] = ['surpreso', 'feliz', 'determinado', 'piscada', 'feliz'];
  const humor = moods[Math.min(moods.length - 1, Math.floor(f / Math.max(10, len / moods.length)))];
  const titleRow = (style: React.CSSProperties, max: number) => (
    <div style={{ position: 'absolute', display: 'flex', ...style }}>
      {letters.map((l, i) => <div key={i} style={{ transform: `translateY(${(1 - slide(f, 6 + i * 2, 8)) * -300}px) rotate(${(random(`l${i}`) - 0.5) * 8}deg)`, opacity: f >= 6 + i * 2 ? 1 : 0 }}><Punch size={Math.min(max, ((V ? W - 100 : 1800)) / Math.max(6, letters.length))} color="#fff" split={5}>{l === ' ' ? ' ' : l}</Punch></div>)}
    </div>
  );
  const bubble = (style: React.CSSProperties, size: number, tail: number, at: number) => pergunta && f >= at && (
    <div style={{ position: 'absolute', ...style, transform: `scale(${pop(f, at) * (1 + Math.sin(f / 8) * 0.015)}) rotate(${-1 + Math.sin(f / 13)}deg)`, transformOrigin: 'left bottom' }}>
      <div style={{ background: '#fff', border: `8px solid ${C.ink}`, borderRadius: 40, padding: '24px 34px', boxShadow: `12px 12px 0 ${C.ink}`, fontFamily: ROUND, fontWeight: 900, fontSize: size, color: C.ink }}>{pergunta}</div>
      <div style={{ width: 0, height: 0, marginLeft: tail, borderLeft: '40px solid transparent', borderRight: '10px solid transparent', borderTop: `60px solid ${C.ink}` }} />
    </div>
  );
  if (thumb) {
    const tw = V ? W - 100 : 1060; const th = tw * 9 / 16;
    const T = V ? { x: 50, y: H * 0.14 } : { x: 800, y: 110 };
    const nh = V ? 560 : 640;
    // No vertical, o personagem fica à esquerda: a coluna de botões do Shorts ocupa a borda direita.
    const fig = V ? { x: 10, y: H * 0.6 } : { x: 90, y: H - nh + 60 };
    const thumbAt = 3; const videoAt = 12; const bubbleAt = Math.min(24, len * 0.3);
    return (
      <AbsoluteFill style={{ transform: shake(f, [thumbAt], 14) }}>
        <Espiral bg={color(tom, C.red)} color="rgba(11,11,16,.35)" />
        {titleRow(V ? { left: 0, right: 0, top: H * 0.06, justifyContent: 'center' } : { left: 90, top: 120 }, V ? 130 : 150)}
        <Panel x={T.x} y={T.y} w={tw} h={th} rotate={-1.5 + Math.sin(f / 30) * 0.5} bg={C.ink} style={{ transform: `rotate(${-1.5 + Math.sin(f / 30) * 0.5}deg) scale(${pop(f, thumbAt, 10) * (1 + Math.min(f, 300) * 0.0003)})` }}>
          <Img src={thumb.src} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </Panel>
        {video && f >= videoAt && <div style={{ position: 'absolute', left: T.x, width: tw, top: T.y + th + 44, transform: `translateY(${(1 - slide(f, videoAt, 8)) * 60}px)`, opacity: slide(f, videoAt, 6) }}>
          <div style={{ background: '#fff', border: `7px solid ${C.ink}`, boxShadow: `10px 10px 0 ${C.ink}`, padding: '14px 26px', fontFamily: ANTON, fontSize: fit(video, tw - 60, V ? 64 : 58, 2), lineHeight: 1.08, color: C.ink, textTransform: 'uppercase' }}>{video}</div>
        </div>}
        <Figura humor={humor} height={nh} x={fig.x} y={interpolate(f, [0, 10], [H + 50, fig.y], { ...clamp, easing: ease })} tilt={Math.sin(f / 10) * 3} />
        {bubble(V ? { left: figW(nh) - 10, top: H * 0.58, width: W - figW(nh) - 170 } : { left: 90 + figW(nh) - 40, top: H - 300, width: 600 }, V ? 50 : 46, 40, bubbleAt)}
        {botao && f >= Math.min(90, len * 0.5) && <div style={{ position: 'absolute', left: 0, right: 0, top: V ? H * 0.78 : H - 120, textAlign: 'center', transform: `scale(${pop(f, Math.min(90, len * 0.5))})` }}><span style={{ fontFamily: ANTON, fontSize: 56, color: C.ink, background: C.yellow, border: `6px solid ${C.ink}`, padding: '6px 28px', boxShadow: `8px 8px 0 ${C.ink}` }}>{botao}</span></div>}
        <LuzCinema de="cima" luz="#FFD9C2" forca={0.8} flashes={[thumbAt, videoAt, bubbleAt, Math.min(90, len * 0.5)].map(Math.round)} />
      </AbsoluteFill>
    );
  }
  const nh = V ? 720 : 760;
  const L = V ? { title: { left: 0, right: 0, top: H * 0.08, justifyContent: 'center' }, fig: { x: (W - figW(nh)) / 2, y: H * 0.42 }, bubble: { left: 60, top: H * 0.2, width: W - 120 }, button: { left: 0, right: 0, top: H * 0.78, textAlign: 'center' as const } }
    : { title: { left: 760, top: 200 }, fig: { x: 110, y: 300 }, bubble: { left: 770, top: 460, width: 1060 }, button: { left: 780, top: 800 } };
  const button = botao ?? 'RESPONDE NOS COMENTÁRIOS ↓';
  return (
    <AbsoluteFill style={{ transform: shake(f, [0], 20) }}>
      <Espiral bg={color(tom, C.red)} color="rgba(11,11,16,.35)" />
      <Figura humor={humor} height={nh} x={L.fig.x} y={interpolate(f, [0, 10], [H + 50, L.fig.y], { ...clamp, easing: ease })} tilt={Math.sin(f / 10) * 3} />
      {titleRow(L.title, 190)}
      {f >= Math.min(40, len * 0.25) && <div style={{ position: 'absolute', ...L.bubble, transform: `scale(${pop(f, Math.min(40, len * 0.25)) * (1 + Math.sin(f / 8) * 0.015)}) rotate(${-1 + Math.sin(f / 13)}deg)`, transformOrigin: V ? 'center bottom' : 'left' }}>
        <div style={{ background: '#fff', border: `8px solid ${C.ink}`, borderRadius: 40, padding: '30px 40px', boxShadow: `12px 12px 0 ${C.ink}`, fontFamily: ROUND, fontWeight: 900, fontSize: V ? 56 : 52, color: C.ink }}>{pergunta}</div>
        <div style={{ width: 0, height: 0, marginLeft: V ? W / 2 - 100 : 80, borderLeft: '40px solid transparent', borderRight: '10px solid transparent', borderTop: `60px solid ${C.ink}` }} />
      </div>}
      {f >= Math.min(90, len * 0.5) && <div style={{ position: 'absolute', ...L.button, transform: `scale(${pop(f, Math.min(90, len * 0.5))})` }}><span style={{ fontFamily: ANTON, fontSize: V ? 56 : 60, color: C.ink, background: C.yellow, border: `6px solid ${C.ink}`, padding: '6px 28px', boxShadow: `8px 8px 0 ${C.ink}` }}>{button}</span></div>}
      <LuzCinema de="cima" luz="#FFD9C2" forca={0.8} flashes={[Math.round(Math.min(40, len * 0.25)), Math.round(Math.min(90, len * 0.5))]} />
    </AbsoluteFill>
  );
};

/** Catálogo das cenas (nome usado no roteiro em beats → componente). */
export const SCENES: Record<string, React.FC<any>> = { livre: Livre, ...NARRATIVE_SCENES, ...SCENES_PROFUNDIDADE, ...SCENES_MOTION_DESIGN, apresentacaoPersonagem: ApresentacaoPersonagem, ...SCENES_PERSONAGENS_PNG, ...SCENES_ELENCO_CINEMA, ...SCENES_TRANSICOES, ...SCENES_CAPAS, ...SCENES_CINEMA, ...SCENES_CONFRONTO, ...SCENES_ONDA, ...SCENES_RANKING, ...SCENES_CAPITULO, ...SCENES_LUZ_SOMBRA, titulo: Titulo, frase: Frase, personagem: PersonagemCena, aparte: Aparte, evidencia: Evidencia, pagina: Pagina, numero: Numero, ficha: Ficha, formula: Formula, lista: Lista, comparacao: Comparacao, cta: Cta };
