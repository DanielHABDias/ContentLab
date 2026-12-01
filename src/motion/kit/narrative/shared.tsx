import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { ANTON, C, Punch, pop, slide, shake, anticipate } from '../fx';
import { Background, Camera, Media, useAsset, color, fit } from '../stage';
import { LuzCinema } from '../fx';
import { atFrame, clamp01, linear } from './choreography';

export { C, Punch, pop, slide, shake, anticipate, Media, useAsset, color, linear, clamp01 };
export type Item = { titulo: string; texto?: string; midia?: string; fonte?: string; tom?: string };
export type Common = { len: number; titulo?: string; fundo?: 'estrelas' | 'solido' | 'meio-tom' | 'espiral'; tom?: string; virada?: number };
export function useBoard() {
  const f = useCurrentFrame(); const { width, height, fps } = useVideoConfig(); const V = height > width;
  const w = V ? 900 : 1600, h = V ? 1050 : 780;
  const scale = Math.min((width*.86)/w, (height*(V ? .55 : .76))/h);
  return { f, fps, V, w, h, scale, x: (width-w*scale)/2, y: V ? height*.14 : (height-h*scale)/2 };
}
export const phase = (f: number, len: number, at: number, span = .12) => slide(f, atFrame(len,at), Math.max(1,Math.round(len*span)));
export const hit = atFrame;
/** Virada com antecipação: recua (-0,12), dispara, passa do ponto (1,08) e assenta. Use em toda mudança de estado. */
export const virar = (f: number, len: number, at: number, span = .12) => anticipate(f, atFrame(len,at), Math.max(2,Math.round(len*span)));
/** Estouro de escala (0 → 1,22 → 0,94 → 1) no tempo relativo da cena. */
export const estouro = (f: number, len: number, at: number, length = 9) => pop(f, atFrame(len,at), length);
/**
 * 2.5D: deslocamento de um plano em função do frame. `z` negativo = fundo (anda devagar e ao contrário),
 * 0 = plano da ação, 1 = frente (anda mais rápido). Movimento lento e contínuo, sem loop perceptível.
 */
export const drift = (f: number, fps: number, z: number) => { const t=f/Math.max(1,fps); return { x: (Math.sin(t*.42)*16+t*4)*z, y: Math.cos(t*.31)*7*z }; };
/** Plano da frente: partículas desfocadas que passam mais rápido que o conteúdo (parallax), com luz quente. */
export const Foreground: React.FC<{ tom?: string; count?: number }> = ({ tom, count = 7 }) => {
  const f=useCurrentFrame(); const { width:W, height:H, fps } = useVideoConfig(); const d=drift(f,fps,1.6);
  return <AbsoluteFill style={{pointerEvents:'none',overflow:'hidden'}}>
    {Array.from({length:count},(_,i)=>{const r=(W*.018)*(1+(i*37%5)*.45),x=((i*0.618+.07)%1)*W+d.x*(1+i%3*.4)+f*(.8+i%4*.35),y=((i*0.377+.13)%1)*H+d.y*(1+i%2);
      return <div key={i} style={{position:'absolute',left:((x%(W+2*r))+W+2*r)%(W+2*r)-r,top:y,width:r*2,height:r*2,borderRadius:'50%',background:i%3?'rgba(255,236,200,.10)':`${color(tom,C.blue)}22`,filter:`blur(${(r*.35).toFixed(1)}px)`}}/>;})}
  </AbsoluteFill>;
};
/** Entrada de card com antecipação (recua, dispara, passa e volta), estica na direção do movimento e desfoca pela velocidade. */
export function cardEntry(frame: number, at: number, fps: number, mode: 'esquerda'|'direita'|'baixo'|'cima'|'profundidade' = 'baixo', distance = 300): React.CSSProperties {
  const age=frame-at, L=Math.max(6,Math.round(fps*.5));
  const p=age<0?0:anticipate(age,0,L), prev=age<1?0:anticipate(age-1,0,L), v=Math.min(.35,Math.abs(p-prev));
  const dx=mode==='esquerda'?-distance:mode==='direita'?distance:0, dy=mode==='baixo'?distance:mode==='cima'?-distance:0;
  const horiz=dx!==0, base=mode==='profundidade'?.35+.65*p:.88+.12*p;
  const sx=base*(1+(horiz?v*.5:-v*.22)), sy=base*(1+(horiz?-v*.22:v*.5));
  return { opacity: clamp01(age/Math.max(1,fps*.06)), transform:`translate3d(${dx*(1-p)}px,${dy*(1-p)}px,0) rotate(${(mode==='esquerda'?-8:mode==='direita'?8:0)*(1-p)}deg) scale(${sx},${sy})`, filter:`blur(${Math.min(8,v*36).toFixed(2)}px)` };
}
export const Caption: React.FC<{ text?: string; x?: number; y?: number; w?: number; size?: number; tone?: string; lines?:number; style?: React.CSSProperties }> = ({ text, x=0, y=0, w=500, size=58, tone=C.white, lines=2, style }) => text ? <div style={{ position:'absolute', left:x, top:y, width:w, color:tone, fontFamily:ANTON, fontSize:fit(text,w,size,lines), lineHeight:1.08, textTransform:'uppercase', overflowWrap:'anywhere', ...style }}>{text}</div> : null;

/**
 * Scene lighting over the background only (content stays untouched): a warm key from the upper left, a cool fill
 * from the lower right and a vignette that pulls the eye to the centre of the board.
 */
export const SceneLight: React.FC<{ tom?: string }> = ({ tom }) => <AbsoluteFill style={{ pointerEvents:'none', background:`radial-gradient(ellipse 60% 55% at 24% 20%, rgba(255,238,205,.09), transparent 70%), radial-gradient(ellipse 55% 50% at 82% 88%, ${color(tom,C.blue)}1f, transparent 70%), radial-gradient(ellipse 78% 74% at 50% 48%, transparent 52%, rgba(3,4,8,.62) 100%)` }} />;

/** Shared ink/Anton/camera grammar; actor-specific motion remains inside each scene. */
export const Board: React.FC<Common & { children:React.ReactNode; impactos?:number[]; camera?:{x?:number;y?:number;zoom?:number} }> = ({ titulo, len, fundo='estrelas', tom, children, impactos=[], camera={} }) => {
  const b=useBoard(); const L=Math.max(4,Math.min(b.fps*.45,len*.2)); const enter=clamp01(slide(b.f,0,L)); const kick=anticipate(b.f,0,L); const out=linear(b.f,len,.94,.06);
  const back=drift(b.f,b.fps,-.45), mid=drift(b.f,b.fps,.22);
  return <Camera from={1.12} push={.00016}><AbsoluteFill style={{transform:`translate(${back.x}px,${back.y}px) scale(1.06)`}}><Background kind={fundo} tint={tom}/></AbsoluteFill><SceneLight tom={tom}/>
    <AbsoluteFill style={{transform:`translate(${mid.x}px,${mid.y}px) ${shake(b.f,impactos.map(t=>hit(len,t)),9)}`}}>
      <div style={{position:'absolute',left:b.x,top:b.y,width:b.w,height:b.h,transform:`scale(${b.scale})`,transformOrigin:'top left'}}>
        <div style={{position:'absolute',inset:0,transform:`translate(${camera.x||0}px,${(camera.y||0)-out*12}px) scale(${(camera.zoom||1)+out*.025})`,transformOrigin:'50% 48%',opacity:1-out*.2}}>{children}</div>
        {titulo && <div style={{position:'absolute',left:0,top:-10,width:10,height:67,background:color(tom,C.yellow),boxShadow:`4px 4px 0 ${C.ink}`,transform:`scaleY(${pop(b.f,0,L)})`,transformOrigin:'top'}}/>}
        <div data-motion-heading style={{position:'absolute',left:30,top:0,width:b.w-60,height:110,clipPath:`inset(0 ${100-enter*100}% 0 0)`,transform:`translateX(${(1-kick)*-70}px) skewX(${(1-kick)*-8}deg)`}}><Caption text={titulo} w={b.w-60} size={68} lines={1} style={{whiteSpace:'nowrap',textShadow:`4px 4px 0 ${C.ink},0 10px 18px rgba(0,0,0,.45)`}}/></div>
      </div>
    </AbsoluteFill>
    <Foreground tom={tom}/>
    <LuzCinema de="esquerda" forca={.7} vinheta={.45} baixo={.4} flashes={impactos.map(t=>hit(len,t))}/>
  </Camera>;
};

/** Spatial and entrance transforms live on separate elements, so neither can cancel the other. */
export const Card: React.FC<{ item:Item; len:number; x:number;y:number;w:number;h:number;at?:number;rotate?:number;entrada?:'esquerda'|'direita'|'baixo'|'cima'|'profundidade';style?:React.CSSProperties }> = ({ item,len,x,y,w,h,at=0,rotate=0,entrada='baixo',style }) => {
  const b=useBoard(); const asset=useAsset(item.midia); const accent=color(item.tom,C.yellow);
  const entry=cardEntry(b.f,at,b.fps,entrada,Math.max(170,Math.min(600,w*.85)));
  return <div data-motion-card={item.titulo} style={{position:'absolute',left:x,top:y,width:w,height:h,...style}}>
    <div style={{position:'absolute',inset:0,...entry}}>
      <div style={{position:'absolute',inset:0,background:'#171d2b',border:`5px solid ${C.ink}`,outline:`2px solid ${accent}`,boxShadow:`9px 9px 0 ${C.red},-4px -3px 0 ${C.blue},0 24px 46px rgba(0,0,0,.55)`,transform:`rotate(${rotate}deg)`,overflow:'hidden'}}>
        {asset ? <div style={{position:'absolute',inset:0,opacity:.9}}><Media asset={asset} len={len}/><AbsoluteFill style={{background:'linear-gradient(135deg,rgba(255,244,214,.12),transparent 38%),linear-gradient(transparent 18%,#0b0b10 94%)'}}/></div> : <div style={{position:'absolute',inset:0,opacity:.16,backgroundImage:'radial-gradient(#fff 18%,transparent 22%)',backgroundSize:'17px 17px'}}/>}
        <div style={{position:'absolute',left:22,right:22,bottom:18,display:'flex',flexDirection:'column',gap:Math.min(10,h*.035)}}>
          <Caption text={item.titulo} w={w-44} size={Math.min(76,h*(item.texto ? .22 : .36))} tone={accent} style={{position:'relative',width:'100%',textShadow:`3px 3px 0 ${C.ink},0 0 14px rgba(0,0,0,.85)`}}/>
          <Caption text={item.texto} w={w-44} size={Math.min(34,h*.12)} style={{position:'relative',width:'100%'}}/>
          <Caption text={item.fonte} w={w-44} size={Math.min(20,h*.09)} tone="#c2c9dc" style={{position:'relative',width:'100%'}}/>
        </div>
      </div>
    </div>
  </div>;
};

export const Wire: React.FC<{x1:number;y1:number;x2:number;y2:number;progress:number;tone?:string;dashed?:boolean;bend?:number}> = ({x1,y1,x2,y2,progress,tone=C.yellow,dashed,bend=0}) => {
  const f=useCurrentFrame(); const p=clamp01(progress); const cx=(x1+x2)/2+bend,cy=(y1+y2)/2;
  const path=`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
  const travel=progress<1?p:((f/50)%1); const tx=(1-travel)**2*x1+2*(1-travel)*travel*cx+travel**2*x2,ty=(1-travel)**2*y1+2*(1-travel)*travel*cy+travel**2*y2;
  return <svg style={{position:'absolute',inset:0,width:'100%',height:'100%',overflow:'visible',pointerEvents:'none',opacity:p}}>
    <path d={path} pathLength={1} stroke={C.ink} strokeWidth={12} strokeDasharray="1" strokeDashoffset={1-p} fill="none"/>
    <path d={path} pathLength={1} stroke={tone} strokeWidth={5} fill="none" strokeDasharray={dashed?'.025 .025':1} strokeDashoffset={dashed?-f*.001:1-p}/>
    <circle cx={tx} cy={ty} r={8} fill={tone}/><circle cx={x2} cy={y2} r={6} fill={tone} opacity={p>.97?1:0}/>
  </svg>;
};

/**
 * Localized impact, rather than a flash that hides the evidence: four corner brackets snap onto the point,
 * like a camera locking focus. Replaces the radial starburst, a stock motion-template cliché.
 */
export const Impact:React.FC<{at:number;x:number;y:number;size?:number;tone?:string}> = ({at,x,y,size=260,tone=C.yellow}) => {
  const f=useCurrentFrame()-at; const {fps}=useVideoConfig(); const life=fps*.5;
  if(f<0||f>=life)return null;
  const snap=1.4-.4*anticipate(f,0,9); const fade=interpolate(f,[life*.55,life],[1,0],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
  const r=size*.36*snap, arm=size*.12;
  return <svg style={{position:'absolute',left:x-size/2,top:y-size/2,width:size,height:size,pointerEvents:'none',overflow:'visible',opacity:fade}} viewBox={`${-size/2} ${-size/2} ${size} ${size}`}>
    {[[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx,sy],i)=><path key={i} d={`M ${sx*r} ${sy*(r-arm)} L ${sx*r} ${sy*r} L ${sx*(r-arm)} ${sy*r}`} fill="none" stroke={tone} strokeWidth={6} strokeLinecap="square"/>)}
  </svg>;
};
export const Seal:React.FC<{text?:string;len:number;at?:number;y:number;w:number;tone?:string}> = ({text,len,at=.76,y,w,tone=C.yellow}) => {
  const b=useBoard(); const age=b.f-hit(len,at); if(!text||age<0)return null;
  // Stamp: lifts (anticipation), slams past its size (squash) and settles; the shadow shrinks as it lands.
  const k=anticipate(age,0,14), s=1.3-.3*k, lift=Math.max(0,1-k);
  // No black box behind the text: a colour stamp with ink outline and a cast shadow from the key light.
  const ink=tone===C.yellow?C.ink:C.white;
  return <div style={{position:'absolute',top:y,left:30,width:w-60,textAlign:'center',transform:`scale(${s}) rotate(${-1-lift*3}deg)`,background:tone,padding:'12px 20px',boxSizing:'border-box',border:`5px solid ${C.ink}`,boxShadow:`${7+lift*10}px ${9+lift*14}px 0 ${tone===C.red?C.blue:C.red}, 0 ${18+lift*30}px ${30+lift*30}px rgba(0,0,0,.45)`,opacity:Math.min(1,age/2)}}><Punch size={fit(text,w-120,78,2)} color={ink} split={3}>{text}</Punch></div>;
};
