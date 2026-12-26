import React from 'react';
import { AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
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
  const style: React.CSSProperties = {
    position: 'absolute', left: pose.x + '%', top: pose.y + '%',
    width: item.largura + '%', height: item.altura + '%', overflow: 'hidden',
    transform: `translate(-50%, ${dy - 50}%) rotate(${pose.giro}deg) scale(${scale * pose.escala})`,
    opacity: (item.opacidade ?? 1) * pose.visibility * (item.entrada ? ease : 1),
  };
  if (item.tipo === 'textura') {
    return <div style={style}><BackgroundLayer kind={item.estilo} tint={item.tom} /></div>;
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

export const Livre = ({ fundo, camadas, len }: Props & { len: number }) => (
  <AbsoluteFill style={{ backgroundColor: fundo, overflow: 'hidden' }}>
    {camadas.map((item, index) => {
      const from = Math.floor((item.de ?? 0) * len);
      const duration = Math.ceil((item.ate ?? 1) * len) - from;
      return <Sequence key={index} from={from} durationInFrames={(item.ate ?? 1) === 1 ? undefined : duration} layout="none">
        <Camada item={item} len={duration} />
      </Sequence>;
    })}
  </AbsoluteFill>
);
