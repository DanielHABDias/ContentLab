import { expect,test,vi } from 'vitest';
import { incrementalRanges, incrementalKey, renderRanges } from './motion-incremental.js';
const beat=(id,at,duration,props={})=>({id,at,duration,props,scene:'evidencia'});
test('cobre cada frame sem sobreposição e inclui lacuna',()=>{
 expect(incrementalRanges([beat('a',0,2),beat('b',3,2)],30,150)).toEqual([[0,59],[60,89],[90,149]]);
});
test('mudança local invalida intervalo afetado e mudança global invalida todos',()=>{
 const a={plan:{fps:30,duration:9,beats:[beat('a',0,3),beat('b',3,3),beat('c',6,3)]},words:[],assets:{}};
 const b=structuredClone(a);b.plan.beats[1].props.zoom=2;
 expect(incrementalKey(a,[90,179],'kit')).not.toBe(incrementalKey(b,[90,179],'kit'));
 // A vizinhança de cinco frames é conservadora: escolher trecho distante do corte.
 expect(incrementalKey(a,[0,70],'kit')).toBe(incrementalKey(b,[0,70],'kit'));
 b.words=[{start:1,end:2,text:'x'}];
 expect(incrementalKey(a,[0,70],'kit')).not.toBe(incrementalKey(b,[0,70],'kit'));
});
test('falha isolada preserva as demais e não libera montagem; retry reutiliza resultados',async()=>{
 const ranges=[[0,9],[10,19],[20,29]], cache=new Map(), fail=vi.fn(async r=>{if(r[0]===10)throw Error('falha');const file=String(r[0]);cache.set(r[0],file);return file;});
 const resolve=async r=>cache.get(r[0]);
 await expect(renderRanges(ranges,{resolve,render:fail})).rejects.toMatchObject({code:'MOTION_SEGMENTS_FAILED'});
 expect([...cache.keys()]).toEqual([0,20]);
 const retry=vi.fn(async r=>String(r[0]));const result=await renderRanges(ranges,{resolve,render:retry});
 expect(retry).toHaveBeenCalledTimes(1);expect(result.map(r=>r.cached)).toEqual([true,false,true]);
});

 test('limita workers e conserva a ordem mesmo com conclusão fora de ordem',async()=>{
 const ranges=[[0,9],[10,19],[20,29]];let active=0,peak=0;
 const results=await renderRanges(ranges,{workers:2,resolve:async()=>null,render:async range=>{active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,range[0]===0?20:1));active--;return String(range[0]);}});
 expect(peak).toBe(2);expect(results.map(r=>r.file)).toEqual(['0','10','20']);
 });
