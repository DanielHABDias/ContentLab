import React from 'react';
import { Board,Caption,Media,Wire,Impact,useAsset,Common,useBoard,phase,hit,C,slide,virar,pop,clamp01,drift } from './shared';
import { containFocus } from './choreography';
/** Same source and exact contain geometry in the panel and lens. */
export const LupaEvidencia:React.FC<Common & {midia:string;foco?:{x:number;y:number};ampliacao?:number;detalhe?:string;fonte?:string}> = p => {
  const b=useBoard(),asset=useAsset(p.midia),t=virar(b.f,p.len,.15,.3),x=Math.max(0,Math.min(1,p.foco?.x??.5)),y=Math.max(0,Math.min(1,p.foco?.y??.5)),z=Math.max(1.2,Math.min(4,p.ampliacao??2));
  const bh=b.h-320,bw=b.w-100,d=b.V?370:460,focus=containFocus(asset?.w,asset?.h,bw,bh,x,y);
  const start={x:50+focus.x,y:135+focus.y},end={x:b.V?b.w*.57:b.w*.74,y:b.V?b.h*.53:b.h*.48};
  const hover=drift(b.f,b.fps,.4),cx=start.x+(end.x-start.x)*t+hover.x*clamp01(t),cy=start.y+(end.y-start.y)*t-Math.sin(clamp01(t)*Math.PI)*85+hover.y*clamp01(t);
  const magnify=1+(z-1)*phase(b.f,p.len,.2,.34),entry=clamp01(slide(b.f,0,b.fps*.32)),label=virar(b.f,p.len,.48);
  return <Board {...p} impactos={[.48]}>
    <div style={{position:'absolute',left:50,top:135,width:bw,height:bh,overflow:'hidden',border:`5px solid ${C.blue}`,clipPath:`inset(0 ${100-entry*100}% 0 0)`}}><Media asset={asset} len={p.len} fit="contain" style={{transform:'none'}}/><div style={{position:'absolute',inset:0,pointerEvents:'none',opacity:t,background:`radial-gradient(circle ${d*.75}px at ${focus.x}px ${focus.y}px, transparent 40%, rgba(5,6,10,.5) 100%)`}}/></div>
    <Wire x1={start.x} y1={start.y} x2={cx} y2={cy} progress={t} tone={C.yellow}/>
    <div style={{position:'absolute',left:start.x-32,top:start.y-32,width:64,height:64,border:`4px solid ${C.yellow}`,opacity:clamp01(t),transform:`rotate(${(1-t)*45}deg) scale(${pop(b.f,hit(p.len,.15),10)})`}}/>
    <div style={{position:'absolute',left:cx-d/2,top:cy-d/2,width:d,height:d,borderRadius:'50%',border:`10px solid ${C.yellow}`,boxShadow:`10px 10px 0 ${C.ink},0 0 30px #f5c51855,0 30px 60px rgba(0,0,0,.6)`,overflow:'hidden',transform:`scale(${Math.max(0,t)}) rotate(${(1-t)*-15}deg)`,background:'#141b30'}}>
      <div style={{position:'absolute',width:focus.w*magnify,height:focus.h*magnify,left:d/2-x*focus.w*magnify,top:d/2-y*focus.h*magnify}}><Media asset={asset} len={p.len} fit="contain" style={{transform:'none'}}/></div>
    </div>
    <Impact at={hit(p.len,.48)} x={cx} y={cy} size={d+150}/>
    <Caption text={p.detalhe} x={70} y={b.h-150} w={b.w-140} size={60} tone={C.yellow} style={{opacity:clamp01(label*1.4),transform:`translateY(${(1-label)*45}px)`,textShadow:`4px 4px 0 ${C.ink}`}}/>
    <Caption text={p.fonte} x={70} y={b.h-45} w={b.w-140} size={25} style={{opacity:entry}}/>
  </Board>;
};
