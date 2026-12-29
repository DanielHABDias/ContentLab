import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CustomSceneOperations } from './custom-scene-operations.js';
import { LocalApplicationService } from './local-application-service.js';

let root, app, project, scene;
beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-custom-'));
  app = new LocalApplicationService({ dataDirectory: path.join(root, 'data'), projectsDirectory: path.join(root, 'projects') });
  project = await app.createProject({ title: 'Cena autoral', type:'long', aspectRatio:'16:9' });
  scene = new CustomSceneOperations(app);
});
afterEach(async () => { app?.google?.stop?.(); await app?.mediaOps?.jobs?.flush?.(); await rm(root, {recursive:true,force:true}); });

test('arquivo local vira snapshot imutável mesmo após edição; rejeita caminhos externos', async () => {
  const sourceFile = 'scene.tsx';
  const original = 'export default function Scene(){return <div>um</div>}';
  await writeFile(path.join(project.path,sourceFile), original);
  const first = await scene.register({path:project.path,sourceFile,label:'Scene'});
  const repeat = await scene.register({path:project.path,sourceFile,label:'Scene'});
  expect(repeat.id).toBe(first.id);
  await writeFile(path.join(project.path,sourceFile), original.replace('um','dois'));
  const edited = await scene.register({path:project.path,sourceFile,label:'Scene'});
  expect(edited.id).not.toBe(first.id);
  expect(await app.components.inspect(first.id)).toMatchObject({hash:first.hash});
  const outside = path.join(root, 'outside.tsx');
  await writeFile(outside, original);
  await expect(scene.register({path:project.path,sourceFile:outside,label:'Scene'})).rejects.toThrow(/dentro do projeto/);
});
test('registra job que importa vídeo renderizado sem mudar beats; falha explícita de props e direito pendente', async () => {
  const source = 'export default function Scene(){return <div/>}';
  const registered = await scene.register({label:'Pronto',source,propsSchema:{name:'string'}});
  vi.spyOn(app,'requireFeature').mockResolvedValue();
  vi.spyOn(app.componentRuntime,'renderScene').mockImplementation(async ({output}) => {
    await writeFile(output, 'mock only'); return {output,width:480,height:270};
  });
  vi.spyOn(app.media,'importFile').mockResolvedValue({hash:'0'.repeat(64),id:'media_test',path:path.join(root,'sample.mp4'),metadata:{kind:'video',durationSeconds:1}});
  const attach = vi.spyOn(app.mediaOps,'attach').mockResolvedValue({status:'imported',mediaId:'media_test',name:'Pronto.mp4'});
  const job = await scene.render({path:project.path,componentId:registered.id,props:{name:'teste'},durationSeconds:1,scale:.25});
  const final = await app.mediaOps.jobs.waitFor(job.id);
  expect(final.state).toBe('completed');
  expect(final.result).toMatchObject({mediaRef:'media:media_test',width:480,height:270});
  expect(attach).toHaveBeenCalledWith(project.path,expect.any(Object),expect.objectContaining({rights:'owned',source:{type:'generated',value:registered.id}}));
  await expect(scene.render({path:project.path,componentId:registered.id,props:{invalid:'oops'},durationSeconds:1})).rejects.toThrow(/Prop não declarada/);
});
