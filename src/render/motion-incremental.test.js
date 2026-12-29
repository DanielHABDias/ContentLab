import { expect,test,vi } from 'vitest';
import { incrementalRanges, incrementalKey, scenePreviewKey, renderRanges } from './motion-incremental.js';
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
test('trilha, volume da voz e duração total não invalidam o vídeo mudo',()=>{
 const a={plan:{fps:30,duration:9,musicVolume:.3,duck:.5,beats:[beat('a',0,3),beat('b',3,3)]},words:[],assets:{}};
 const b=structuredClone(a);b.plan.musicVolume=.6;b.plan.musicParts=[{at:0}];b.plan.voiceVolume=1.2;b.plan.duration=12;
 expect(incrementalKey(a,[0,60],'kit')).toBe(incrementalKey(b,[0,60],'kit'));
});
test('chave inclui a cena anterior somente enquanto sua transição está montada',()=>{
 const a={plan:{fps:30,beats:[beat('a',0,4),{...beat('b',4,4),transicao:'fluida',duracaoTransicao:2},beat('c',8,4)]},words:[],assets:{}};
 const b=structuredClone(a);b.plan.beats[0].props.zoom=2;
 const key=(p,range)=>incrementalKey(p,range,'kit');
 expect(key(a,[120,239])).not.toBe(key(b,[120,239]));
 expect(key(a,[179,179])).not.toBe(key(b,[179,179]));
 expect(key(a,[180,180])).toBe(key(b,[180,180]));
 expect(key(a,[240,359])).toBe(key(b,[240,359]));
 const cut=structuredClone(a);cut.plan.beats[1].transicao='corte';
 const cutChanged=structuredClone(cut);cutChanged.plan.beats[0].props.zoom=2;
 expect(key(cut,[120,239])).toBe(key(cutChanged,[120,239]));
});
test('cauda considera contiguidade de um quadro, sem estender cenas separadas',()=>{
 for (const delta of [-1,0,1,2]) {
  const a={plan:{fps:30,beats:[beat('a',0,4),{...beat('b',(120+delta)/30,4),transicao:'fluida',duracaoTransicao:2}]},words:[],assets:{}};
  const b=structuredClone(a);b.plan.beats[0].props.zoom=2;
  const same=incrementalKey(a,[150,150],'kit')===incrementalKey(b,[150,150],'kit');
  expect(same).toBe(delta===2);
 }
});
test('janela após lacuna depende apenas do texto e tipo anterior durante a entrada',()=>{
 const a={plan:{fps:30,beats:[{...beat('a',0,2,{texto:'Primeiro'}),scene:'titulo'},{...beat('b',4,4),transicao:'janela',duracaoTransicao:2}]},words:[],assets:{}};
 const changed=structuredClone(a);changed.plan.beats[0].props.texto='Segundo';
 const irrelevant=structuredClone(a);irrelevant.plan.beats[0].props.zoom=2;
 const otherScene=structuredClone(a);otherScene.plan.beats[0].scene='evidencia';
 const fallback=structuredClone(a);fallback.plan.beats[0].props.texto='';
 const key=(p,r)=>incrementalKey(p,r,'kit');
 expect(key(a,[120,120])).not.toBe(key(changed,[120,120]));
 expect(key(a,[120,120])).toBe(key(irrelevant,[120,120]));
 expect(key(a,[120,120])).not.toBe(key(otherScene,[120,120]));
 expect(key(a,[180,180])).not.toBe(key(fallback,[180,180]));
 expect(key(a,[181,181])).toBe(key(fallback,[181,181]));
 expect(key(a,[180,180])).toBe(key(changed,[180,180]));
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


test('prévia com áudio invalida ganho, ducking e fonte sem invalidar o cache de vídeo mudo',()=>{
 const a={plan:{fps:30,duration:9,voiceVolume:.75,musicVolume:.282,duck:.55,beats:[beat('a',0,3)]},words:[],assets:{},narration:'original.wav',music:'trilha.wav'};
 for(const [field,value] of [['voiceVolume',1.1],['duck',.3],['musicVolume',.1],['musicRamp',2],['duration',12]]) {
  const b=structuredClone(a);b.plan[field]=value;
  expect(scenePreviewKey(a,[0,60],'kit')).not.toBe(scenePreviewKey(b,[0,60],'kit'));
 }
 for(const field of ['narration','music']){const b=structuredClone(a);b[field]='outra.wav';expect(scenePreviewKey(a,[0,60],'kit')).not.toBe(scenePreviewKey(b,[0,60],'kit'));}
 expect(scenePreviewKey(a,[0,60],'kit')).toBe(scenePreviewKey(structuredClone(a),[0,60],'kit'));
});

test('retoma somente intervalos falhos dentro da fila e nao contabiliza falhas como progresso',async()=>{
 const ranges=[[0,9],[10,19],[20,29]], calls=[], progress=[], retries=[];
 const result=await renderRanges(ranges,{retryFailed:true,onRetry:item=>retries.push(item),resolve:async()=>null,render:async range=>{calls.push(range[0]);if(range[0]===10&&calls.filter(x=>x===10).length===1)throw Error('temporario');return String(range[0]);},onProgress:(done,total)=>progress.push([done,total])});
 expect(retries).toEqual([{range:[10,19],error:'temporario'}]);expect(calls).toEqual([0,10,20,10]);expect(progress).toEqual([[1,3],[1,3],[2,3],[3,3]]);expect(result.map(r=>r.file)).toEqual(['0','10','20']);
 const failed=vi.fn(async ()=>{throw Error('persistente')});await expect(renderRanges(ranges.slice(0,1),{retryFailed:true,resolve:async()=>null,render:failed})).rejects.toMatchObject({code:'MOTION_SEGMENTS_FAILED',details:[{range:ranges[0],error:'persistente',firstError:'persistente'}]});expect(failed).toHaveBeenCalledTimes(2);
});