import { test, expect } from 'vitest';
import { compileScene, compilePlan } from './scene-code.js';
import { layersSchema, queryLayers } from './layers.js';

test('TSX próprio gera árvore de dados sem fonte no render', async () => {
  const codigo = 'import { AbsoluteFill, useCurrentFrame } from "remotion"; export default function Scene(){const f:number=useCurrentFrame(); return <AbsoluteFill style={{left: f*2,width:"100%"}}>Exemplo</AbsoluteFill>}';
  const plan = { beats: [{ scene: 'livre', props: { fundo: '#000000', camadas: [], codigo } }] };
  expect(layersSchema.safeParse(plan.beats[0].props).success).toBe(true);
  const out = await compilePlan(plan);
  expect(out.beats[0].props.program.root.tag).toBe('AbsoluteFill');
  expect(JSON.stringify(out)).not.toContain('function Scene');
  expect(plan.beats[0].props.codigo).toBe(codigo);
  expect((await compileScene(queryLayers({ busca: 'codigo', detalhes: true }).items[0].exemplo)).root.tag).toBe('AbsoluteFill');
});

test('recusa import, execução externa, eventos, CSS remoto, índices e árvores injetadas', async () => {
  for (const source of [
    "import x from 'fs'; export default function Scene(){return <div/>}",
    ...['<script/>', '<Camada index={7}/>', '<div onClick={fetch}/>', '<div {...props}/>',
      '<div style={{backgroundImage:"url(https://example.invalid)"}}/>', '<div>{process.env.SECRET}</div>',
      '<div style={{left:Math.random()}}/>', '<div style={{top:require("fs")}}/>']
      .map(x => 'export default function Scene(){return ' + x + '}'),
    'export default function Scene(){while(true){} return <div/>}',
    'a'.repeat(2001),
  ]) await expect(compileScene(source)).rejects.toThrow();
  await expect(compilePlan({ beats: [{scene:'livre', props:{ program: {} }}] })).rejects.toThrow();
});

test('legenda limitada e sem sobreposição de falas', () => {
  const cue = { inicio: 0, fim: 1, texto: 'Exemplo' };
  const check = falas => layersSchema.safeParse({ fundo: '#000000', camadas: [{
    tipo: 'legenda', x:50, y:70, altura:20, largura:80, tamanho:5, cor:'#FFFFFF', falas,
  }] }).success;
  expect(check([cue])).toBe(true);
  expect(check([cue, cue])).toBe(false);
});
