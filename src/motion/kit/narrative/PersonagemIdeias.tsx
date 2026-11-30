import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { Background, Media, useAsset, fit } from '../stage';
import { PersonagemPose, useHasPersonagem } from '../Personagem';
import { IconArt } from '../icons';
import { ANTON, C, pop, anticipate } from '../fx';
import { phase, Common, SceneLight, Foreground, drift, clamp01 } from './shared';
type Idea={texto?:string;icone?:string;pose?:string;humor?:string};
const Bubble:React.FC<{idea:Idea;x:number;y:number;w:number;h:number;show:number;burst?:number;rotation?:number}>=({idea,x,y,w,h,show,burst=show,rotation=0})=><div style={{position:'absolute',left:x,top:y,width:w,height:h,opacity:clamp01(show),transform:`rotate(${rotation*(2-clamp01(show))}deg) scale(${.4+.6*burst})`,transformOrigin:'25% 100%'}}>
 <svg width="100%" height="100%" viewBox="0 0 500 340" preserveAspectRatio="none" style={{position:'absolute',inset:0,filter:'drop-shadow(7px 9px 0 #070910)'}}><path d="M38 12 H462 Q488 12 488 42 V258 Q488 284 456 284 H185 L105 330 L118 284 H38 Q12 284 12 258 V42 Q12 12 38 12Z" fill="#f4f2ea" stroke={C.ink} strokeWidth="10"/><path d="M40 27 H454" stroke={C.red} strokeWidth="5"/></svg>
 <div style={{position:'absolute',inset:'10% 8% 22%',display:'flex',alignItems:'center',justifyContent:'center',gap:20,flexDirection:idea.texto&&idea.icone?'column':'row'}}>
  {idea.icone&&<IconArt name={idea.icone} size={Math.min(w*.36,h*.48)}/>}
  {idea.texto&&<div style={{fontFamily:ANTON,fontSize:fit(idea.texto,w*.82,Math.min(76,h*.2),3),textAlign:'center',lineHeight:1.05,color:C.ink,textTransform:'uppercase'}}>{idea.texto}</div>}
 </div>
</div>;
export const PersonagemClose:React.FC<Common & {ideias:Idea[];midia?:string;inicio?:number;poses?:string[];lado?:'esquerda'|'direita'}>=p=>{
 const f=useCurrentFrame(),{width:W,height:H,fps}=useVideoConfig(),V=H>W,has=useHasPersonagem(),asset=useAsset(p.midia);
 const poseStep=Math.floor(f/Math.max(1,Math.round(fps*.8)));
 const ideas=(p.ideias||[]).slice(0,6),step=p.len/Math.max(1,ideas.length),i=Math.min(ideas.length-1,Math.floor(f/step)),idea=ideas[i]||{},right=p.lado==='direita',enter=anticipate(f,0,Math.max(6,Math.round(fps*.55)));
 // 2.5D: blurred source far back (slow), actor in the middle, bubble in front (faster).
 const back=drift(f,fps,-.5),mid=drift(f,fps,.25),front=drift(f,fps,.8);
 // Enlarge the complete supplied PNG and crop only at the canvas edge; never redraw the actor.
 const nh=V?H*1.04:H*1.48,bottom=V?H*1.45:H*1.56,cx=V?W*.5:W*(right?.72:.28);
 return <AbsoluteFill style={{overflow:'hidden'}}><Background kind={p.fundo||'meio-tom'} tint={p.tom||'azul'}/>
  {asset&&<AbsoluteFill style={{filter:'blur(15px) brightness(.33)',transform:`translate(${back.x}px,${back.y}px) scale(1.08)`}}><Media asset={asset} len={p.len} inicio={p.inicio||0}/></AbsoluteFill>}
  <div style={{position:'absolute',inset:0,background:'radial-gradient(ellipse at 30% 75%,#1c448044,transparent 65%)'}}/><SceneLight tom={p.tom||'azul'}/>
  {has&&<div style={{position:'absolute',inset:0,transform:`translate(${mid.x}px,${mid.y+(1-enter)*H*.24}px)`,filter:'drop-shadow(18px 22px 18px rgba(0,0,0,.5))'}}><PersonagemPose pose={p.poses?.length?p.poses[poseStep%p.poses.length]:idea.pose} humor={idea.humor||'determinado'} height={nh} cx={cx} bottom={bottom} seed={`close${poseStep}`}/></div>}
  <div style={{position:'absolute',inset:0,transform:`translate(${front.x}px,${front.y}px)`}}><Bubble idea={idea} x={V?W*.12:W*(right?.07:.57)} y={V?H*.1:H*.2} w={V?W*.76:W*.37} h={V?H*.28:H*.57} show={phase(f-i*step,step,0,.13)} burst={pop(f-i*step,0,Math.max(6,Math.round(step*.16)))} rotation={right?-3:3}/></div>
  <Foreground tom={p.tom}/>
 </AbsoluteFill>;
};
export const PensamentoVivo:React.FC<Common & {ideias:Idea[];poses?:string[];conclusao?:string}>=p=>{
 const f=useCurrentFrame(),{width:W,height:H}=useVideoConfig(),V=H>W,has=useHasPersonagem(),ideas=(p.ideias||[]).slice(0,3);
 const nh=V?H*.76:H*1.17,bottom=V?H*1.12:H*1.45;
 const fps=useVideoConfig().fps,k=Math.floor(f/Math.max(1,Math.round(fps*.8))),poses=p.poses||[],rise=anticipate(f,0,Math.max(6,Math.round(fps*.55))),back=drift(f,fps,-.45),front=drift(f,fps,.7);
 const slots=V?[{x:W*.06,y:H*.12,w:W*.51,h:H*.22},{x:W*.49,y:H*.28,w:W*.46,h:H*.22},{x:W*.03,y:H*.44,w:W*.34,h:H*.21}]:[{x:W*.055,y:H*.19,w:W*.28,h:H*.42},{x:W*.67,y:H*.18,w:W*.27,h:H*.42},{x:W*.38,y:H*.03,w:W*.25,h:H*.34}];
 return <AbsoluteFill style={{overflow:'hidden'}}><AbsoluteFill style={{transform:`translate(${back.x}px,${back.y}px) scale(1.06)`}}><Background kind={p.fundo||'estrelas'} tint={p.tom}/></AbsoluteFill>
  <AbsoluteFill style={{background:'radial-gradient(ellipse at 50% 80%,#2363ad55,transparent 65%)'}}/><SceneLight tom={p.tom}/>
  {has&&<div style={{position:'absolute',inset:0,transform:`translateY(${(1-rise)*H*.2}px)`,filter:'drop-shadow(18px 22px 18px rgba(0,0,0,.5))'}}><PersonagemPose pose={poses.length?poses[k%poses.length]:undefined} humor="confuso" height={nh} cx={V?W*.55:W*.5} bottom={bottom} seed={`pensamento${k}`}/></div>}
  <div style={{position:'absolute',inset:0,transform:`translate(${front.x}px,${front.y}px)`}}>{ideas.map((idea,i)=>{const slot=slots[i],at=Math.round(p.len*(.08+i*.19)),show=phase(f,p.len,.08+i*.19,.09);return <Bubble key={i} idea={idea} {...slot} show={show} burst={pop(f,at,Math.max(6,Math.round(p.len*.09)))} rotation={(i%2?4:-4)+Math.sin(f/38+i)*1.2}/>;})}</div>
  {p.conclusao&&<div style={{position:'absolute',left:W*.07,right:W*.07,bottom:V?H*.25:H*.08,opacity:clamp01(phase(f,p.len,.76)),transform:`scale(${pop(f,Math.round(p.len*.76),10)})`,fontFamily:ANTON,fontSize:V?52:74,color:C.yellow,textAlign:'center',textShadow:'4px 4px 0 #080910'}}>{p.conclusao}</div>}
  <Foreground tom={p.tom}/>
 </AbsoluteFill>;
};
