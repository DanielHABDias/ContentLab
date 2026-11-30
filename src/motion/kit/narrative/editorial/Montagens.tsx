import React from 'react';
import {AbsoluteFill} from 'remotion';
import {Stage,Source,Fill,Tag,Chip,Clip,Props,useCanvas,C,kick,drift,pop} from './media';
import {cueFrame,progress,smooth,segmentState,recallState} from './timing';

export const MontagemEncaixe:React.FC<Props&{cenas:Clip[]}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),items=(p.cenas||[]).slice(0,4),n=items.length,mk=kick(f,cueFrame(p.len,.78),fps,Math.min(.6,p.len*.21/fps)),merge=Math.max(0,Math.min(1,mk));
 return <Stage {...p}>{items.map((item,i)=>{const k=kick(f,cueFrame(p.len,i*.16),fps),enter=Math.max(0,Math.min(1,smooth(progress(f,p.len,i*.16,.06)))),last=i===n-1,z=last?merge:0,d=drift(f,fps,(1-z)*[-.3,.35,-.2,.45][i]);
  const x=V?W*(i%2?.43:.04):W*(.025+i*.235),y=V?H*(.14+i*.115):H*(.2+(i%2)*.1),w=V?W*.53:W*.33,h=V?H*.23:H*.56;
  return <div key={i} style={{position:'absolute',left:x*(1-z)+(1-k)*W*.22+d.x,top:y*(1-z)+d.y,width:w+(W-w)*z,height:h+(H-h)*z,opacity:enter,zIndex:last&&z>0?20:i+1,transform:`rotate(${(1-z)*(i%2?3:-3)*(2-Math.min(1,k))}deg) scale(${last&&mk>1?mk:1})`,filter:z<1?'drop-shadow(10px 14px 14px rgba(0,0,0,.5))':undefined}}>
   <AbsoluteFill style={{overflow:'hidden',clipPath:z===1?'none':'polygon(7% 0,100% 3%,93% 100%,0 97%)',background:C.ink}}><Source item={item} len={p.len} from={cueFrame(p.len,i*.16)}/></AbsoluteFill>
   <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style={{position:'absolute',inset:0,width:'100%',height:'100%',overflow:'visible',opacity:1-z,pointerEvents:'none'}}>
    <polygon points="7,0 100,3 93,100 0,97" fill="none" stroke={C.ink} strokeWidth={12} vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
    <polygon points="7,0 100,3 93,100 0,97" fill="none" stroke={i%2?C.red:C.blue} strokeWidth={5} vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
   </svg>
  </div>;
 })}<Tag text={merge<.5?p.titulo:undefined} top/></Stage>;
};

export const FaixasSequenciais:React.FC<Props&{cenas:Clip[]}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),items=(p.cenas||[]).slice(0,3),n=Math.max(1,items.length),state=segmentState(f,p.len,n),punch=kick(f,state.start(state.index),fps,.35);
 const strengths=items.map((_,i)=>{const prev=Math.max(0,state.index-1),q=smooth(progress(f-state.start(state.index),p.len,0,.055));return (i===prev?1-q:0)+(i===state.index?q:0);});
 const weights=strengths.map(v=>.2+v*.4),sum=weights.reduce((a,b)=>a+b,0)||1;let offset=0;
 return <Stage {...p}>{items.map((item,i)=>{const size=weights[i]/sum,active=i===state.index,x=V?0:offset*W,y=V?H*(.13+offset*.56):0,w=V?W:size*W,h=V?H*.56*size:H;offset+=size;
  return <div key={i} data-editorial-active={active} style={{position:'absolute',left:x,top:y,width:w,height:h,overflow:'hidden',filter:active?'none':'grayscale(.9) brightness(.5)',zIndex:active?2:1,transform:active?`scale(${1+(1-punch)*.05})`:undefined,boxShadow:active?'0 20px 40px rgba(0,0,0,.55)':undefined,borderRight:`3px solid ${C.ink}`,borderBottom:`3px solid ${C.ink}`}}>
   <Source item={item} len={p.len} from={state.start(i)} until={state.end(i)}/><Chip width={w} text={item.titulo} tone={active?C.yellow:'#bfc4d0'}/>
  </div>;
 })}</Stage>;
};

export const FotogramasMudanca:React.FC<Props&{cenas:Clip[]}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),items=(p.cenas||[]).slice(0,3),qk=kick(f,cueFrame(p.len,.79),fps,Math.min(.6,p.len*.2/fps)),q=Math.max(0,Math.min(1,qk));
 return <Stage {...p}>{items.map((item,i)=>{const k=kick(f,cueFrame(p.len,i*.2),fps),enter=Math.max(0,Math.min(1,smooth(progress(f,p.len,i*.2,.06)))),last=i===items.length-1,z=last?q:0,d=drift(f,fps,(1-z)*(i-1)*.4),x=W*(V?.08+i*.13:.08+i*.25),y=H*(V?.15+i*.12:.19+i*.04),w=W*(V?.67:.37),h=H*(V?.3:.62);
  return <div key={i} style={{position:'absolute',left:x*(1-z)+(1-k)*W*.1+d.x,top:y*(1-z)+d.y,width:w+(W-w)*z,height:h+(H-h)*z,opacity:enter,transform:`rotate(${(i-1)*5*(1-z)+(1-k)*8}deg) scale(${last&&qk>1?qk:.9+.1*Math.min(1.1,k)})`,overflow:'hidden',boxShadow:`9px 9px 0 ${C.ink}`,border:z>.99?'none':`4px solid ${i===1?C.red:C.blue}`,zIndex:last&&z>0?20:i}}><Source item={item} len={p.len} frame={0}/>{z<.5&&<Chip width={w} text={item.titulo}/>}</div>;
 })}<Tag text={q<.5?p.titulo:undefined} top/></Stage>;
};

export const RetornoImagem:React.FC<Props&{atual:Clip;lembranca:Clip;em?:number;duracao?:number}>=p=>{
 const {f,fps}=useCanvas(),state=recallState(f,p.len,p.em??.35,p.duracao??.2),open=kick(f,state.start,fps,.35);
 return <Stage {...p}><Fill item={p.atual} len={p.len} frame={state.frame}/>{state.recalling&&<AbsoluteFill data-editorial-recall style={{transform:`scale(${1+(1-open)*.1})`}}><Source item={p.lembranca} len={p.len} from={state.start} until={state.end}/><Tag text={p.lembranca.titulo||'ANTES'} top tone={C.white} at={state.start}/><AbsoluteFill style={{boxShadow:`inset 0 0 0 7px ${C.blue}`}}/></AbsoluteFill>}</Stage>;
};

export const DivisaoResolvida:React.FC<Props&{cenas:Clip[];escolhida?:number;virada?:number}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),qk=kick(f,cueFrame(p.len,p.virada??.33),fps,Math.min(1.2,p.len*.45/fps)),q=Math.max(0,Math.min(1,qk)),chosen=p.escolhida===0?0:1,s0=chosen===0?.5+.5*qk:.5-.5*qk,split=Math.max(0,Math.min(1,s0));
 return <Stage {...p}>{(p.cenas||[]).slice(0,2).map((item,i)=><AbsoluteFill key={i} style={{clipPath:V?(i===0?`inset(0 0 ${(1-split)*100}% 0)`:`inset(${split*100}% 0 0 0)`):(i===0?`inset(0 ${(1-split)*100}% 0 0)`:`inset(0 0 0 ${split*100}%)`)}}><Source item={item} len={p.len}/>{q<.8&&<div style={{position:'absolute',left:W*.045,top:H*(V?(i?.46:.16):.11),width:W*(V?.85:.4),height:100,transform:!V&&i?'translateX(115%)':undefined}}><Chip width={W*(V?.85:.4)} text={item.titulo}/></div>}</AbsoluteFill>)}
  {q<1&&<div style={{position:'absolute',left:V?0:W*split,top:V?H*split:0,width:V?W:6,height:V?6:H,background:C.yellow,boxShadow:`0 0 0 3px ${C.ink},0 0 30px rgba(245,197,24,.6)`}}/>}
 </Stage>;
};

