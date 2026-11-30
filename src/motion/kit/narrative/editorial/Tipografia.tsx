import React from 'react';
import {AbsoluteFill} from 'remotion';
import {Stage,Source,Fill,Clip,Props,useCanvas,ANTON,C,fit,color,kick,drift,pop,outline} from './media';
import {cueFrame,progress,smooth} from './timing';

export const PalavraRecortada:React.FC<Props&{cena:Clip;recorte:string;palavra:string}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),at=cueFrame(p.len,.06),enter=Math.max(0,Math.min(1,smooth(progress(f,p.len,.06,.06)))),k=kick(f,at,fps,.5),cut=kick(f,at+Math.round(fps*.12),fps,.5),size=fit(p.palavra||'',W*.91,H*(V?.2:.38),1);
 // Three planes: dimmed footage far back (slow), the word in the middle, the cut-out in front (fastest).
 const back=drift(f,fps,-.4),mid=drift(f,fps,.2),front=drift(f,fps,.7);
 return <Stage {...p}><Fill item={p.cena} len={p.len} style={{filter:'brightness(.33) saturate(.6)',transform:`translate(${back.x}px,${back.y}px) scale(1.06)`}}/>
  <div style={{position:'absolute',left:W*.025,right:W*.025,top:H*(V?.29:.31),fontFamily:ANTON,fontSize:size,lineHeight:.95,textAlign:'center',color:color(p.tom,C.yellow),textTransform:'uppercase',transform:`translate(${mid.x}px,${mid.y+(1-k)*H*.1}px) scale(${.94+.06*k})`,opacity:enter,textShadow:`7px 7px 0 ${C.ink},-3px 0 0 ${C.red},3px 0 0 ${C.blue}`}}>{p.palavra}</div>
  <div style={{position:'absolute',left:W*(V?.1:.18),top:H*(V?.16:.07),width:W*(V?.8:.64),height:H*(V?.57:1.1),filter:`drop-shadow(0 0 16px ${C.ink}) drop-shadow(20px 26px 18px rgba(0,0,0,.5))`,opacity:Math.max(0,Math.min(1,cut*1.5)),transform:`translate(${front.x}px,${front.y+(1-cut)*H*.14}px) scale(${.9+.1*cut})`}}><Source item={{midia:p.recorte}} len={p.len} fit="contain" fixa/></div>
 </Stage>;
};

export const LegendaVirada:React.FC<Props&{cena:Clip;prefixo?:string;antes:string;depois:string;sufixo?:string;virada?:number}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),at=p.virada??.42,start=cueFrame(p.len,at),changed=f>=start,correction=changed&&f<cueFrame(p.len,at+.18),text=[p.prefixo,correction?p.antes:changed?p.depois:p.antes,p.sufixo].filter(Boolean).join(' '),q=smooth(progress(f,p.len,at,.08));
 return <Stage {...p}><Fill item={p.cena} len={p.len}/><div style={{position:'absolute',left:W*.06,right:W*.06,top:H*(V?.51:.67),textAlign:'center',fontFamily:ANTON,fontSize:fit(text,W*.84,V?66:92,2),lineHeight:1.12,color:C.white,textTransform:'uppercase'}}>
  <span style={{padding:'8px 0',textShadow:outline(4)}}>{p.prefixo} <span style={{position:'relative',display:'inline-block',color:changed?C.yellow:C.white,transform:`scale(${changed?pop(f,cueFrame(p.len,at),9):1})`}}>{correction?p.antes:changed?p.depois:p.antes}{correction&&<span style={{position:'absolute',left:'-4%',top:'48%',width:`${q*108}%`,height:8,background:C.red,transform:'rotate(-5deg)',boxShadow:`0 2px 0 ${C.ink}`}}/>}</span> {p.sufixo}</span>
  {correction&&<div style={{marginTop:24,color:C.yellow,textShadow:outline(4),transform:`translateY(${(1-kick(f,cueFrame(p.len,at)+Math.round(fps*.1),fps,.4))*40}px)`}}>{p.depois}</div>}
 </div></Stage>;
};

