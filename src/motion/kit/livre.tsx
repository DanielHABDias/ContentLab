import React from 'react';
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import type { infer as Infer } from 'zod';
import { layerPose } from './layer-pose';
import type { layersSchema } from '../layers.js';
import { BackgroundLayer, Media, useAsset } from './stage';

type Props = Infer<typeof layersSchema>;
type Layer = Props['camadas'][number];

export const Camada = ({ item, len }: { item: Layer; len: number }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const asset = useAsset(item.tipo === 'midia' ? item.midia : undefined);
  const pose = layerPose(item, frame, len, fps);
  const progress = Math.min(1, (frame + 1) / Math.max(1, Math.min(len, fps * 0.35)));
  const ease = 1 - (1 - progress) ** 3;
  const dy = item.entrada === 'subir' ? 30 * (1 - ease) : 0;
  const scale = item.entrada === 'ampliar' ? 0.7 + 0.3 * ease : 1;
  const effects = { cinza: 'grayscale(1)', sombra: 'drop-shadow(0 4px 8px #0008)', desfoque: 'blur(6px)', contraste: 'contrast(1.3)' };
  const style: React.CSSProperties = {
    filter: item.efeito ? effects[item.efeito] : undefined,
    position: 'absolute', left: pose.x + '%', top: pose.y + '%',
    width: item.largura + '%', height: item.altura + '%', overflow: 'hidden',
    transform: `translate(-50%, ${dy - 50}%) rotate(${pose.giro}deg) scale(${scale * pose.escala})`,
    opacity: (item.opacidade ?? 1) * pose.visibility * (item.entrada ? ease : 1),
  };
  if (item.tipo === 'textura') {
    return <div style={style}><BackgroundLayer kind={item.estilo} tint={item.tom} /></div>;
  }
  if (item.tipo === 'legenda') {
    const cue = item.falas.find(c => c.inicio <= frame / fps && frame / fps < c.fim);
    return cue ? <div style={{ ...style, display: 'grid', placeItems: 'center', textAlign: 'center',
      color: item.cor, fontSize: Math.min(width, height) * item.tamanho / 100 }}>
      <span style={{ backgroundColor: item.caixa, padding: '0.1em 0.3em' }}>{cue.texto}</span>
    </div> : null;
  }
  if (item.tipo === 'forma') {
    return <div style={{ ...style, backgroundColor: item.cor, borderRadius: (item.raio ?? 0) + '%' }} />;
  }
  if (item.tipo === 'midia') {
    return <div style={style}><Media asset={asset} len={len} fit={item.ajuste} motion="fixo" /></div>;
  }
  return <div style={{ ...style, display: 'grid', alignItems: 'center', textAlign: item.alinhamento ?? 'center',
    whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', color: item.cor, fontWeight: item.peso ?? 700,
    fontSize: Math.min(width, height) * item.tamanho / 100, lineHeight: 1.05 }}>{item.texto}</div>;
};

// Data emitted by the server parser. No source strings reach an evaluator.
function CustomScene({ program, layers }: { program: any; layers: React.ReactNode[] }) {
  const frame = useCurrentFrame();
  const values: number[] = [];
  function number(value: any): number {
    if (typeof value === 'number') return value;
    const [op, a, b, c] = value;
    if (op === 'frame') return frame;
    if (op === 'ref') return values[a];
    if (op === 'interpolate') return interpolate(number(a), b, c, { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    const left = number(a), right = number(b);
    return Math.max(-10000, Math.min(10000, op === '+' ? left + right : op === '-' ? left - right : left * right));
  }
  for (const value of program.bindings) values.push(number(value));
  function draw(node: any, key: number): React.ReactNode {
    if (typeof node === 'string') return node;
    const { tag, props } = node;
    if (tag === 'Camada') return <React.Fragment key={key}>{layers[props.index]}</React.Fragment>;
    const children = node.children.map(draw);
    if (tag === 'Sequence') return <Sequence key={key} from={props.from ?? 0} durationInFrames={props.durationInFrames}>{children}</Sequence>;
    const style = Object.fromEntries(Object.entries(props.style ?? {}).map(([k, v]) => [k, Array.isArray(v) ? number(v) : v]));
    if (tag === 'AbsoluteFill') return <AbsoluteFill key={key} style={style}>{children}</AbsoluteFill>;
    return tag === 'span' ? <span key={key} style={style}>{children}</span> : <div key={key} style={style}>{children}</div>;
  }
  return <>{draw(program.root, 0)}</>;
}

export const Livre = ({ fundo, camadas, len, program }: Props & { len: number; program?: unknown }) => {
  const layers = camadas.map((item, index) => {
    const from = Math.floor((item.de ?? 0) * len);
    const duration = Math.ceil((item.ate ?? 1) * len) - from;
    return <Sequence key={index} from={from} durationInFrames={(item.ate ?? 1) === 1 ? undefined : duration} layout="none">
      <Camada item={item} len={duration} />
    </Sequence>;
  });
  return <AbsoluteFill style={{ backgroundColor: fundo, overflow: 'hidden' }}>
    {program ? <CustomScene program={program} layers={layers} /> : layers}
  </AbsoluteFill>;
};
