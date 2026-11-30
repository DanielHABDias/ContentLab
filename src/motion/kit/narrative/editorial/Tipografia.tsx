import React from 'react';
import {AbsoluteFill} from 'remotion';
import {Stage,Source,Fill,Clip,Props,useCanvas,ANTON,C,fit,color,kick,drift,pop,outline} from './media';
import {cueFrame,progress,smooth} from './timing';

export const LegendaVirada:React.FC<Props&{cena:Clip;prefixo?:string;antes:string;depois:string;sufixo?:string;virada?:number}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),at=p.virada??.42,start=cueFrame(p.len,at),changed=f>=start,correction=changed&&f<cueFrame(p.len,at+.18),text=[p.prefixo,correction?p.antes:changed?p.depois:p.antes,p.sufixo].filter(Boolean).join(' '),q=smooth(progress(f,p.len,at,.08));
 return <Stage {...p}><Fill item={p.cena} len={p.len}/><div style={{position:'absolute',left:W*.06,right:W*.06,top:H*(V?.51:.67),textAlign:'center',fontFamily:ANTON,fontSize:fit(text,W*.84,V?66:92,2),lineHeight:1.12,color:C.white,textTransform:'uppercase'}}>
  <span style={{padding:'8px 0',textShadow:outline(4)}}>{p.prefixo} <span style={{position:'relative',display:'inline-block',color:changed?C.yellow:C.white,transform:`scale(${changed?pop(f,cueFrame(p.len,at),9):1})`}}>{correction?p.antes:changed?p.depois:p.antes}{correction&&<span style={{position:'absolute',left:'-4%',top:'48%',width:`${q*108}%`,height:8,background:C.red,transform:'rotate(-5deg)',boxShadow:`0 2px 0 ${C.ink}`}}/>}</span> {p.sufixo}</span>
  {correction&&<div style={{marginTop:24,color:C.yellow,textShadow:outline(4),transform:`translateY(${(1-kick(f,cueFrame(p.len,at)+Math.round(fps*.1),fps,.4))*40}px)`}}>{p.depois}</div>}
 </div></Stage>;
};

