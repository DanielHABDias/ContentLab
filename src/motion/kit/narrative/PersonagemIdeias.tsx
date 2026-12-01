import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { Background, Media, useAsset, fit } from '../stage';
import { PersonagemPose, useHasPersonagem } from '../Personagem';
import { IconArt } from '../icons';
import { ANTON, C, LuzCinema, pop, anticipate } from '../fx';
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
 // Enquadramentos de cinema que trocam a cada balão (corte com soco de zoom): 0 = close do lado escolhido, 1 = plano médio
 // do lado oposto, 2 = super close em contra-plongée com inclinação holandesa. Dentro de cada plano, a câmera empurra devagar.
 const plano=i%3,lado=plano===1?!right:right;
 const nh=plano===2?(V?H*1.55:H*2.15):plano===1?(V?H*.82:H*1.08):(V?H*1.04:H*1.48);
 const bottom=plano===2?(V?H*1.95:H*2.42):plano===1?(V?H*1.04:H*1.14):(V?H*1.45:H*1.56);
 const cx=V?W*.5:plano===2?W*(lado?.66:.34):W*(lado?.72:.28);
 const local=f-i*step,corte=i>0?interpolate(local,[0,7],[1.12,1],{extrapolateLeft:'clamp',extrapolateRight:'clamp',easing:Easing.out(Easing.cubic)}):1;
 const empurra=1+.05*Math.min(1,local/Math.max(1,step)),holandes=plano===2?(lado?4:-4):0;
 const flash=i>0?interpolate(local,[0,1,5],[0,.35,0],{extrapolateLeft:'clamp',extrapolateRight:'clamp'}):0;
 const bubble=V?{x:W*.12,y:plano===2?H*.06:H*.1,w:W*.76,h:H*(plano===2?.22:.28)}:plano===2?{x:W*(lado?.05:.6),y:H*.08,w:W*.33,h:H*.42}:{x:W*(lado?.07:.57),y:H*.2,w:W*.37,h:H*.57};
 return <AbsoluteFill style={{overflow:'hidden'}}><Background kind={p.fundo||'meio-tom'} tint={p.tom||'azul'}/>
  {asset&&<AbsoluteFill style={{filter:'blur(15px) brightness(.33)',transform:`translate(${back.x}px,${back.y}px) scale(1.08)`}}><Media asset={asset} len={p.len} inicio={p.inicio||0}/></AbsoluteFill>}
  <div style={{position:'absolute',inset:0,background:'radial-gradient(ellipse at 30% 75%,#1c448044,transparent 65%)'}}/><SceneLight tom={p.tom||'azul'}/>
  <AbsoluteFill data-enquadramento={plano} style={{transform:`scale(${(corte*empurra).toFixed(4)}) rotate(${holandes}deg)`,transformOrigin:`${(cx/W)*100}% 35%`}}>
   {has&&<div style={{position:'absolute',inset:0,transform:`translate(${mid.x}px,${mid.y+(1-enter)*H*.24}px)`,filter:'drop-shadow(18px 22px 18px rgba(0,0,0,.5))'}}><PersonagemPose pose={p.poses?.length?p.poses[poseStep%p.poses.length]:idea.pose} humor={idea.humor||'determinado'} height={nh} cx={cx} bottom={bottom} seed={`close${poseStep}`}/></div>}
  </AbsoluteFill>
  <div style={{position:'absolute',inset:0,transform:`translate(${front.x}px,${front.y}px)`}}><Bubble idea={idea} {...bubble} show={phase(f-i*step,step,0,.13)} burst={pop(f-i*step,0,Math.max(6,Math.round(step*.16)))} rotation={lado?-3:3}/></div>
  <Foreground tom={p.tom}/>
  <LuzCinema de={lado?'esquerda':'direita'} forca={.75} vinheta={.6} baixo={.5}/>
  {flash>0&&<AbsoluteFill style={{background:'#fff',opacity:flash,pointerEvents:'none'}}/>}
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
