import { expect, test } from 'vitest';
import { sceneFrameRange, previewRows, scenePreviewName } from './scene-preview.js';
test('intervalos inclusivos seguem o frame global e não reiniciam a composição',()=>{
 expect(sceneFrameRange({at:2,duration:3},30,300)).toEqual([60,149]);
 expect(sceneFrameRange({at:9,duration:2},30,300)).toEqual([270,299]);
 expect(()=>sceneFrameRange({at:10,duration:1},30,300)).toThrow();
});
test('manifesto parcial não promove revisão antiga e detecta interrupção',()=>{
 const beats=[{id:'a'},{id:'b'}];const m={revision:2,scenes:[{id:'a',state:'completed',file:'a.mp4'},{id:'b',state:'running'}]};
 expect(previewRows(beats,m,2,true).map(x=>x.state)).toEqual(['completed','running']);
 expect(previewRows(beats,m,2,false).map(x=>x.state)).toEqual(['completed','failed']);
 expect(previewRows(beats,m,3,false).map(x=>x.state)).toEqual(['pending','pending']);
 expect(previewRows(beats,m,3,false)[0]).toEqual({id:'a',state:'pending',stale:true,file:'a.mp4'});
 expect(previewRows(beats,m,3,false)[1]).toEqual({id:'b',state:'pending'});
 expect(()=>scenePreviewName(1,'../x','a'.repeat(36))).toThrow();
});
