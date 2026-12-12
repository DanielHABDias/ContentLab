import React from 'react';
import {AbsoluteFill} from 'remotion';
import {useAsset} from '../../stage';
import {Stage,Source,Fill,Tag,Stroke,Clip,Props,useCanvas,C,pop,kick} from './media';
import {cueFrame,progress,smooth,pauseFrame} from './timing';

export const EnquadramentoAlternado:React.FC<Props&{cenas:Clip[];ordem?:number[]}>=p=>{
 const {f,fps}=useCanvas(),items=(p.cenas||[]).slice(0,4),order=(p.ordem||items.map((_,i)=>i)).slice(0,8),n=Math.max(1,order.length),index=Math.min(n-1,Math.floor(f*n/p.len)),item=items[order[index]]||items[0],cut=Math.round(index*p.len/n);
 // Each cut lands with a punch: the shot arrives slightly large and settles past its size (impact on the cut).
 const k=kick(f,cut,fps,.35),side=index%2?1:-1;
 return <Stage {...p}>{item&&<><AbsoluteFill style={{transform:`scale(${1+(1-k)*.08}) translateX(${(1-k)*side*30}px)`}}><Source item={item} len={p.len} from={cut} fixa/></AbsoluteFill><Tag text={item.titulo} sub={item.fonte} top at={cut}/></>}</Stage>;
};

export const AnotacaoCena:React.FC<Props&{cena:Clip;em?:number;pausa?:number;escuro?:number;ponto?:{x:number;y:number;w?:number;h?:number};marca?:'circulo'|'seta'|'sublinhado';texto?:string}>=p=>{
 const {f,W,H}=useCanvas(),state=pauseFrame(f,p.len,p.em??.32,p.pausa??.35),d=p.ponto||{x:.5,y:.5,w:.18,h:.2},x=d.x*W,y=d.y*H,w=(d.w||.18)*W,h=(d.h||.2)*H,q=smooth(progress(f-state.start,p.len,0,.08));
 const {fps}=useCanvas(),hold=state.holding?kick(f,state.start,fps,.4):0;
 return <Stage {...p}><Fill item={p.cena} len={p.len} frame={state.frame} style={{transform:`scale(${1+hold*.04})`,transformOrigin:`${Math.round(x)}px ${Math.round(y)}px`}}/>{state.holding&&<div data-editorial-annotation>
  {/* While the frame holds, the rest of the shot falls into shadow around the annotated point. */}
  <div style={{position:'absolute',inset:0,pointerEvents:'none',opacity:q,background:`radial-gradient(ellipse ${Math.round(w*1.1)}px ${Math.round(h*1.1)}px at ${Math.round(x)}px ${Math.round(y)}px, transparent 45%, rgba(4,5,9,${Math.max(0,Math.min(1,p.escuro??.5))}) 100%)`}}/>
  {(!p.marca||p.marca==='circulo')&&<div style={{position:'absolute',inset:0,transform:`scale(${pop(f,state.start,10)})`,transformOrigin:`${Math.round(x)}px ${Math.round(y)}px`}}><Stroke x={x-w/2} y={y-h/2} w={w} h={h} show={q}/></div>}
  {p.marca==='sublinhado'&&<div style={{position:'absolute',left:x-w/2,top:y+h/2,width:w*q,height:8,background:C.yellow,boxShadow:`2px 3px 0 ${C.ink}`,transform:'rotate(-2deg)',transformOrigin:'left'}}/>}
  {p.marca==='seta'&&<svg style={{position:'absolute',inset:0,width:W,height:H,opacity:q}}><path d={`M ${x-w} ${y+h} Q ${x-w*.75} ${y+h*.2} ${x} ${y} l ${-w*.2} ${-h*.05} M ${x} ${y} l ${-w*.06} ${h*.23}`} fill="none" stroke={C.ink} strokeWidth={13}/><path d={`M ${x-w} ${y+h} Q ${x-w*.75} ${y+h*.2} ${x} ${y} l ${-w*.2} ${-h*.05} M ${x} ${y} l ${-w*.06} ${h*.23}`} fill="none" stroke={C.yellow} strokeWidth={6}/></svg>}
  <Tag text={p.texto} top at={state.start}/>
 </div>}</Stage>;
};
