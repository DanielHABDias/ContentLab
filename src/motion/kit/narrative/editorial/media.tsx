import React from 'react';
import {AbsoluteFill,Freeze,Sequence,interpolate,useCurrentFrame,useVideoConfig} from 'remotion';
import {Background,Media,useAsset,fit,color} from '../../stage';
import {ANTON,C,pop,slide,anticipate,LuzCinema} from '../../fx';
import {SceneLight,Foreground,drift} from '../shared';
export {ANTON,C,fit,color,pop,slide,anticipate,drift};
/** Ink outline that keeps text readable over footage without a black box behind it. */
export const outline=(n=3,tone=C.ink)=>`${n}px ${n}px 0 ${tone},${-n*.6}px ${-n*.6}px 0 ${tone},${n*.6}px ${-n*.6}px 0 ${tone},${-n*.6}px ${n*.6}px 0 ${tone},0 8px 18px rgba(0,0,0,.55)`;
/** Entrance/turn with anticipation in absolute frames: recoils, fires, overshoots, settles. */
export const kick=(f:number,at:number,fps:number,s=.45)=>anticipate(f,at,Math.max(6,Math.round(fps*s)));
export type Clip={midia:string;titulo?:string;fonte?:string;inicio?:number;foco?:string;zoom?:number;deslocamento?:{x:number;y:number}};
export type Props={len:number;titulo?:string;tom?:string;vinheta?:number;sombraBaixo?:number;fundo?:'estrelas'|'solido'|'meio-tom'|'espiral'|'quadrinhos'|'gradiente'|'grade-neon'};
export const useCanvas=()=>{const f=useCurrentFrame(),{width:W,height:H,fps}=useVideoConfig();return {f,W,H,fps,V:H>W};};
/** 2.5D stage: background drifts slowly behind, directional light, the shot in the middle and fast blurred motes in front. */
/**
 * Palco 2.5D com câmera de cinema: fundo que deriva devagar atrás, a cena no meio dentro de uma câmera virtual que entra
 * de perto (antecipação e estouro), faz um dolly lento para dentro com leve inclinação holandesa, partículas à frente e luz.
 */
export const Stage:React.FC<Props&{children:React.ReactNode}>=p=>{
 const {f,fps}=useCanvas(),back=drift(f,fps,-.45);
 const intro=interpolate(f,[0,8,14],[1.12,.985,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
 const dolly=1.02+.06*Math.min(1,f/Math.max(1,(p.len||fps*5)));
 const giro=Math.sin(f/fps*.4)*.5;
 return <AbsoluteFill style={{overflow:'hidden',background:C.ink}}><AbsoluteFill style={{transform:`translate(${back.x}px,${back.y}px) scale(1.06)`}}><Background kind={p.fundo||'quadrinhos'} tint={p.tom}/></AbsoluteFill><SceneLight tom={p.tom}/><AbsoluteFill data-camera-palco style={{transform:`scale(${(intro*dolly).toFixed(4)}) rotate(${giro.toFixed(3)}deg)`,transformOrigin:'50% 45%'}}>{p.children}</AbsoluteFill><Foreground tom={p.tom} count={5}/><LuzCinema de="direita" forca={.7} vinheta={p.vinheta??.55} baixo={p.sombraBaixo??.5}/></AbsoluteFill>;
};
/** Every source stays muted. Playback starts at its own cue; inactive clips retain a real source frame. */
export const Source:React.FC<{item:Clip;len:number;from?:number;until?:number;frame?:number;fit?:'cover'|'contain';fixa?:boolean}>=({item,len,from=0,until=len,frame,fit:adjust='cover',fixa=false})=>{
 const {f,fps}=useCanvas(),asset=useAsset(item?.midia);
 const content=<Media asset={asset} len={len} inicio={Math.max(0,item?.inicio||0)} foco={item?.foco} zoom={item?.zoom||1} fit={adjust} style={{...(fixa?{transform:`scale(${item?.zoom||1})`}:{}),...(item?.deslocamento?{translate:`${item.deslocamento.x*100}% ${item.deslocamento.y*100}%`}:{})}}/>;
 if(frame!==undefined)return <Freeze frame={Math.max(0,Math.round(frame))}>{content}</Freeze>;
 if(f<from)return <Freeze frame={0}>{content}</Freeze>;
 if(f>=until)return <Freeze frame={Math.max(0,until-from-1)}>{content}</Freeze>;
 return <Sequence from={from} layout="none" premountFor={fps}>{content}</Sequence>;
};
export const Fill:React.FC<{item:Clip;len:number;frame?:number;style?:React.CSSProperties}>=({item,len,frame,style})=><AbsoluteFill style={{overflow:'hidden',...style}}><Source item={item} len={len} frame={frame}/></AbsoluteFill>;
export const Tag:React.FC<{text?:string;sub?:string;top?:boolean;tone?:string;at?:number}>=({text,sub,top,tone=C.yellow,at=0})=>{
 const {f,W,H,V,fps}=useCanvas();if(!text&&!sub)return null;const k=kick(f,at,fps);
 return <div style={{position:'absolute',left:W*.045,right:W*.045,...(top?{top:H*(V?.14:.07)}:{bottom:H*(V?.31:.065)}),pointerEvents:'none',zIndex:40,fontFamily:ANTON,lineHeight:1.1}}>
  {text&&<span style={{display:'inline-block',padding:'8px 0',color:tone,fontSize:fit(text,W*.82,V?66:84,2),textShadow:`${outline(4)},-3px 0 0 ${C.red}`,textTransform:'uppercase',opacity:Math.max(0,Math.min(1,(f-at)/2)),transform:`translateX(${(1-k)*-W*.06}px) skewX(${(1-k)*-10}deg)`,transformOrigin:'left'}}>{text}</span>}
  {text&&<div style={{height:7,width:W*.12,marginTop:4,background:C.red,boxShadow:`3px 3px 0 ${C.ink}`,transform:`scaleX(${Math.max(0,pop(f,at+3,10))})`,transformOrigin:'left'}}/>}
  {sub&&<div style={{marginTop:12,color:'#eee',fontSize:V?24:26,textShadow:outline(2)}}>{sub}</div>}
 </div>;
};
export const Stroke:React.FC<{x:number;y:number;w:number;h:number;tone?:string;show?:number}>=({x,y,w,h,tone=C.yellow,show=1})=><svg style={{position:'absolute',left:x,top:y,width:w,height:h,overflow:'visible',pointerEvents:'none',opacity:show}} viewBox="0 0 100 100" preserveAspectRatio="none"><ellipse cx="50" cy="50" rx="46" ry="44" fill="none" stroke={C.ink} strokeWidth="4"/><ellipse cx="50" cy="50" rx="46" ry="44" fill="none" stroke={tone} strokeWidth="2" pathLength="1" strokeDasharray="1" strokeDashoffset={1-show}/></svg>;

export const Chip:React.FC<{text?:string;width?:number;tone?:string}>=({text,width=500,tone=C.yellow})=>text?<div style={{position:'absolute',left:16,right:16,bottom:18,fontFamily:ANTON,fontSize:fit(text,width-32,38,2),color:tone,lineHeight:1.1,textTransform:'uppercase',textShadow:outline(3)}}>{text}</div>:null;
