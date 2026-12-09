import { expect, test } from 'vitest';
import { thumbnailVariantSchema, thumbnailProps, CINEMA_GRADE, HQ_DEFAULTS } from './thumbnail.js';
import { projectSchema } from './contracts.js';

test('iluminação opcional do recorte é persistida sem mudar a grade do fundo', () => {
  const v = thumbnailVariantSchema.parse({ label: 'B', layout: 'cenografico', subjectLighting: { exposure: 1.08, key: .7, fill: .35, rim: .55, softness: .3 }, grade: { brightness: 1.12 } });
  expect(thumbnailProps(v)).toMatchObject({ subjectLighting: v.subjectLighting, grade: v.grade });
  expect(() => thumbnailVariantSchema.parse({ ...v, subjectLighting: { exposure: 2 } })).toThrow();
});

test('receita rejeita gradiente desalinhado e valores fora do quadro permitido', () => {
  const border = {width:7,radius:24,colors:['#2676E8','#F5C518','#E63946'],stops:[0,52,88]};
  expect(thumbnailVariantSchema.parse({label:'A',text:'O PAI DO',border}).border).toEqual(border);
  expect(() => thumbnailVariantSchema.parse({label:'A',border:{...border,stops:[0,88]}})).toThrow();
  expect(() => thumbnailVariantSchema.parse({label:'A',border:{...border,stops:[0,88,52]}})).toThrow();
  expect(() => thumbnailVariantSchema.parse({label:'A',backgroundEffects:{vignette:2}})).toThrow();
  expect(() => thumbnailVariantSchema.parse({label:'A',baseNeon:{intensity:2}})).toThrow();
  expect(thumbnailProps(thumbnailVariantSchema.parse({label:'A',baseNeon:{color:'#00FF88',intensity:.4,height:.06,curve:.5}})).baseNeon).toEqual({color:'#00FF88',intensity:.4,height:.06,curve:.5});
});

test('receita salva parâmetros suficientes para renderizar sem composição local', () => {
  const recipe=thumbnailVariantSchema.parse({label:'B',text:'VINGANÇA?',layout:'palavra',solidText:true,foregroundImage:{mediaId:'earth',x:520,y:300,width:220,height:220,round:true},background:'quadrinhos',texture:'halftone',mediaId:'peter',subject:{x:-80,y:35,width:1080,height:865},border:{width:7,radius:24,colors:['#2676E8','#E63946']},backgroundEffects:{blur:3,brightness:.7,saturation:.65,vignette:.75},halftone:{spacing:9,radius:.3,opacity:.595,full:true},foregroundText:{text:'AMIGO',x:330,y:500,width:560,size:165}});
  const props=thumbnailProps(recipe);
  expect(props).toMatchObject({midia:'media:peter',fundo:'quadrinhos',textura:'halftone',subject:recipe.subject,border:recipe.border,foregroundText:recipe.foregroundText,solidText:true,foregroundImage:{...recipe.foregroundImage,mediaId:'media:earth'}});
  // O contrato de projeto inclui a mesma receita; zod não descarta os controles na gravação.
  const packaging=projectSchema.shape.creative.unwrap().shape.packaging;
  expect(packaging.parse({titleA:'A',titleB:'B',description:'d',tags:'t',seo:'',thumbnailMediaId:null,thumbnailVariants:[recipe]}).thumbnailVariants).toEqual([recipe]);
});

test('fontes usadas por uma receita são protegidas contra exclusão sem desassociar', async()=>{
 const {mediaUsages}=await import('./agent-service.js');
 const project={creative:{packaging:{thumbnailVariants:[{label:'A',mediaId:'goblin',backgroundMediaId:'pages',foregroundImage:{mediaId:'earth'}}]}},timeline:{tracks:[]}};
 expect(mediaUsages(project,'goblin')).toMatchObject({thumbnail:true,total:1});
 expect(mediaUsages(project,'pages')).toMatchObject({thumbnail:true,total:1});
 expect(mediaUsages(project,'earth')).toMatchObject({thumbnail:true,total:1});
 expect(mediaUsages(project,'other').total).toBe(0);
});

 test('posição opcional do personagem preserva proporções e passa ao render', () => {
  const characterPlacement = { x: .7, y: .5, height: .4 };
  const recipe = thumbnailVariantSchema.parse({ label: 'A', layout: 'palavra', characterPlacement });
  expect(thumbnailProps(recipe).characterPlacement).toEqual(characterPlacement);
  expect(() => thumbnailVariantSchema.parse({ label: 'A', characterPlacement: { ...characterPlacement, height: 0 } })).toThrow();
});

test('campos novos de cor, texto à direita, pergunta e layout hq são validados nas faixas do contrato', () => {
  const ok = thumbnailVariantSchema.parse({ label: 'A', layout: 'hq', text: 'O PAI DO', question: 'QUEM?', textX: .85, grade: { preset: 'cinema', contrast: 2, saturation: 0, brightness: 1.5, curve: 1, warmth: 0, teal: 1, sharpen: 0, vignette: 1 }, hqBoxes: { statement: HQ_DEFAULTS.statement, question: HQ_DEFAULTS.question, dots: 0 } });
  expect(ok.layout).toBe('hq');
  expect(() => thumbnailVariantSchema.parse({ label: 'A', grade: { contrast: 2.1 } })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', grade: { brightness: .4 } })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', grade: { sharpen: -.1 } })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', grade: { preset: 'sepia' } })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', textX: .9 })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', textX: .1 })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', question: 'x'.repeat(61) })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', layout: 'grade' })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', hqBoxes: { dots: 1.2 } })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', hqBoxes: { statement: { ...HQ_DEFAULTS.statement, width: 50 } } })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', hqBoxes: { question: { ...HQ_DEFAULTS.question, x: 1300 } } })).toThrow();
  expect(() => thumbnailVariantSchema.parse({ label: 'A', hqBoxes: { question: { ...HQ_DEFAULTS.question, rotate: 13 } } })).toThrow();
});

test('receitas antigas sem os campos novos continuam parseando iguais', () => {
  const antigas = [
    { label: 'A', text: 'O PAI DO', layout: 'palavra', textY: .5 },
    { label: 'B', text: 'VINGANÇA?', layout: 'lado', side: 'direita', tone: 'amarelo' },
    { label: 'A', layout: 'centro', subject: { x: 0, y: 0, width: 640, height: 720 }, border: { width: 7, colors: ['#2676E8'] } },
  ];
  for (const r of antigas) {
    expect(thumbnailVariantSchema.parse(r)).toEqual(r);
    const props = thumbnailProps(r);
    expect(props.grade).toBeUndefined();
    expect(props.textoX).toBeUndefined();
    expect(props.pergunta).toBeUndefined();
    expect(props.hqBoxes).toBeUndefined();
  }
});

test('renderedMediaId é aceito no schema mas não entra em thumbnailProps; hq sem texto é válido', () => {
  const v = thumbnailVariantSchema.parse({ label: 'A', layout: 'hq', mediaId: 'm1', renderedMediaId: 'r1' });
  expect(v.renderedMediaId).toBe('r1');
  const props = thumbnailProps(v);
  expect(JSON.stringify(props)).not.toContain('r1');
  expect(props.texto).toBe('');
});

test('thumbnailProps mapeia grade, textoX, pergunta e hqBoxes', () => {
  const grade = { preset: 'cinema', contrast: 1.2 };
  const hqBoxes = { statement: HQ_DEFAULTS.statement, dots: .5 };
  const props = thumbnailProps(thumbnailVariantSchema.parse({ label: 'A', text: 'A / B', layout: 'hq', question: 'QUEM?', textX: .3, grade, hqBoxes }));
  expect(props).toMatchObject({ grade, textoX: .3, pergunta: 'QUEM?', hqBoxes, layout: 'hq', texto: 'A\nB' });
  expect(CINEMA_GRADE).toMatchObject({ contrast: 1.06, saturation: 1.05, brightness: 1, curve: .35, warmth: .25, teal: .3, sharpen: .25, vignette: .35 });
  expect(HQ_DEFAULTS.question).toEqual({ x: 70, y: 600, width: 380, size: 46, rotate: 1.5 });
});
