import React from 'react';
import {AbsoluteFill,interpolate} from 'remotion';
import {PersonagemPose,useHasPersonagem} from '../../Personagem';
import {Stage,Source,Fill,Tag,Clip,Props,useCanvas,C,ANTON,fit,kick,drift,pop,outline} from './media';
import {cueFrame,reactionState} from './timing';
type ActorProps=Props&{cena:Clip;poses?:string[];humor?:string;texto?:string};
export const PersonagemPrimeiroPlano:React.FC<ActorProps>=p=>{
 const {f,W,H,V,fps}=useCanvas(),has=useHasPersonagem(),k=Math.floor(f/Math.max(1,Math.round(fps*.8))),poses=p.poses||[],rise=kick(f,0,fps,.55),back=drift(f,fps,-.35),front=drift(f,fps,.5);
 return <Stage {...p}><AbsoluteFill style={{transform:`translate(${back.x}px,${back.y}px) scale(1.04)`,clipPath:V?'polygon(0 12%,100% 12%,100% 46%,0 51%)':'polygon(48% 0,100% 0,100% 100%,39% 100%)'}}><Source item={p.cena} len={p.len}/></AbsoluteFill>
  <svg style={{position:'absolute',inset:0,width:W,height:H}}><path d={V?`M 0 ${H*.51} L ${W} ${H*.46}`:`M ${W*.48} 0 L ${W*.39} ${H}`} stroke={C.ink} strokeWidth={14}/><path d={V?`M 0 ${H*.51} L ${W} ${H*.46}`:`M ${W*.48} 0 L ${W*.39} ${H}`} stroke={C.blue} strokeWidth={4}/></svg>
  {has&&<div style={{position:'absolute',inset:0,transform:`translate(${front.x}px,${front.y+(1-rise)*H*.22}px)`,filter:'drop-shadow(18px 22px 18px rgba(0,0,0,.5))'}}><PersonagemPose pose={poses.length?poses[k%poses.length]:undefined} humor={p.humor||'determinado'} height={V?H*.62:H*1.18} cx={W*(V?.27:.22)} bottom={V?H*.94:H*1.34} seed={`primeiro${k}`}/></div>}
  <Tag text={p.texto} top/>
 </Stage>;
};

export const PersonagemReacao:React.FC<ActorProps&{em?:number;ate?:number}>=p=>{
 const {f,W,H,V,fps}=useCanvas(),has=useHasPersonagem(),state=reactionState(f,p.len,p.em??.28,p.ate??.83),poses=p.poses||[],pk=kick(f,state.start,fps,.4),swap=f>=state.swap?pop(f,state.swap,8):1;
 // Reação com câmera: quando o personagem entra, a cena da obra leva um soco de zoom e escurece (ele vira o foco); na troca de pose, outro soco.
 const em=state.visible?1:0,soco=state.visible?interpolate(f-state.start,[0,5,12],[0,.1,.07],{extrapolateLeft:'clamp',extrapolateRight:'clamp'})+(f>=state.swap?interpolate(f-state.swap,[0,4,10],[0,.04,0],{extrapolateLeft:'clamp',extrapolateRight:'clamp'}):0):0;
 return <Stage {...p}><Fill item={p.cena} len={p.len} style={{transform:`scale(${(1+soco).toFixed(4)})`,filter:em?'brightness(.62) saturate(.85)':undefined}}/>{has&&state.visible&&<div data-editorial-reaction>
  <div style={{position:'absolute',inset:0,background:`radial-gradient(ellipse 45% 70% at ${V?72:78}% 70%, rgba(255,233,194,.28), transparent 70%)`}}/>
  <div style={{position:'absolute',inset:0,transform:`translateY(${(1-pk)*H*.35}px) scale(${swap}) rotate(${((1-Math.min(1,pk))*-6).toFixed(2)}deg)`,transformOrigin:`${Math.round(W*(V?.72:.78))}px ${H}px`,filter:'drop-shadow(16px 20px 16px rgba(0,0,0,.5))'}}><PersonagemPose pose={poses[state.index%Math.max(1,poses.length)]} humor={p.humor||'surpreso'} height={H*(V?.62:.98)} cx={W*(V?.72:.78)} bottom={H*(V?.98:1.24)} seed={`reacao${state.index}`}/></div>
  {p.texto&&<Tag text={p.texto} top at={state.start}/>}
 </div>}</Stage>;
};

export const PersonagemAlternado:React.FC<ActorProps>=p=>{
 const {f,W,H,V,fps}=useCanvas(),has=useHasPersonagem(),start=cueFrame(p.len,.25),end=cueFrame(p.len,.62),evidence=f>=start&&f<end,right=f>=end,k=Math.floor(f/Math.max(1,Math.round(fps*.8))),poses=p.poses||[],enter=kick(f,right?end:0,fps,.5),cut=kick(f,start,fps,.35),mid=drift(f,fps,.3);
 return <Stage {...p}>{evidence?<AbsoluteFill style={{transform:`scale(${1+(1-cut)*.08})`}}><Source item={p.cena} len={p.len} from={start} until={end}/></AbsoluteFill>:<>
  {has&&<div style={{position:'absolute',inset:0,transform:`translate(${mid.x+(1-enter)*(right?1:-1)*W*.2}px,${mid.y}px)`,filter:'drop-shadow(18px 22px 18px rgba(0,0,0,.5))'}}><PersonagemPose pose={poses.length?poses[k%poses.length]:undefined} humor={p.humor||'determinado'} height={V?H*.9:H*1.32} cx={W*(V?.5:right?.72:.28)} bottom={V?H*1.1:H*1.42} seed={`alternado${k}`}/></div>}
  <div style={{position:'absolute',left:W*(V?.08:right?.06:.57),top:H*(V?.14:.26),width:W*(V?.84:.36),fontFamily:ANTON,fontSize:fit(p.texto||'',W*(V?.84:.36),V?56:90,3),lineHeight:1.08,color:C.yellow,textTransform:'uppercase',textShadow:outline(4),transform:`scale(${pop(f,right?end+3:3,10)})`,transformOrigin:'left top'}}>{p.texto}</div>
 </>}</Stage>;
};
