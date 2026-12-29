# Cenas autorais: o Content Lab é motor, não limite criativo

O agente cria a direção visual e escreve código React JSX/TSX normal: SVG, Canvas, CSS, máscaras, animações, loops, funções, hooks, tipografia, interpolação, Three.js, React Three Fiber, `@remotion/three`. A biblioteca de elementos e presets do Content Lab é opcional; não precisa criar um preset do kit para cada cena. A função exportada é montada numa composição Remotion com dimensão, FPS e duração fornecidos pelo projeto.

## Fluxo real no MCP

1. Abra/crie o projeto. Escreva a cena num arquivo `.tsx` ou `.jsx` dentro da pasta do projeto, ou envie o texto diretamente. Use apenas código próprio ou autorizado e arquivos de mídia cujos direitos foram conferidos.
2. `scene_register {path,sourceFile:"motion/cena.tsx",label:"Cena 01",propsSchema:{titulo:"string"}}`. Alternativa: `source:"...TSX completo..."`. Use `export default` ou informe `exportName`. Resultado: `id` imutável, fonte, props e direitos versionados por conteúdo; alterar o código e registrar novamente produz outro ID, sem modificar render antigo.
3. `scene_render {path,componentId:id,props:{titulo:"Exemplo"},durationSeconds:4,scale:0.25}`. O job usa o mesmo scheduler que importa arquivos e renderiza. `job_wait {path,jobId}` devolve `result.mediaRef` somente após renderizar MP4 e importá-lo. Para a entrega use `scale:1` (default). Teste em 0.25/0.5; refaça em escala final depois.
4. Coloque o `mediaRef` numa camada `midia` do beat `livre` (ou como mídia na timeline). O plano continua livre para combinação de imagens, texto, transições, legendas e trilha. Exemplo: `{"tipo":"midia","midia":"media:ID","x":50,"y":50,"largura":100,"altura":100,"ajuste":"contain"}`.
5. Releia a revisão (o job de importação altera a mídia). `motion_plan_set`, `motion_preview` e `render_start` continuam o fluxo habitual. Não confunda a conclusão de `scene_render` com render final de todo vídeo.

No modo timeline sem beats, é possível acrescentar o componente diretamente com `scene_add`. A composição por beats não renderiza a timeline, por isso deve receber a mídia do job quando misturar cenas novas e kit. O antigo `props.codigo` é um subconjunto declarativo e continua disponível para planos existentes; **não é o caminho de autoria geral**.

## Exemplo de composição própria

```tsx
import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig, interpolate} from 'remotion';
import {ThreeCanvas} from '@remotion/three';

export default function Scene({titulo}) {
  const frame=useCurrentFrame();
  const {width,height}=useVideoConfig();
  const x=interpolate(frame,[0,25],[0,120],{extrapolateRight:'clamp'});
  return <AbsoluteFill style={{backgroundColor:'#102437'}}>
    <ThreeCanvas width={width} height={height} camera={{position:[0,0,4]}}>
      <ambientLight intensity={2}/>
      <mesh rotation={[0,frame/25,0]}>
        <boxGeometry args={[1,1,1]}/>
        <meshStandardMaterial color="#00aaff"/>
      </mesh>
    </ThreeCanvas>
    <div style={{position:'absolute',left:80+x,bottom:80,color:'white',fontSize:64}}>{titulo}</div>
  </AbsoluteFill>;
}
```

Dependências de browser do próprio aplicativo: React, Remotion, Three, React Three Fiber, Remotion Three, Remotion Media Utils e Lucide React. Código de sistema Node, módulos remotos e imports relativos não fazem parte do renderizador. Para cenas com múltiplos módulos, o agente pode consolidar seu TSX num arquivo ou renderizar em pipeline próprio e importar o MP4. O render recebe props JSON declaradas; referências `media:<id>` ou `brand:<nome>` são copiadas ao diretório público temporário e resolvidas pelo worker como URL do asset. Por exemplo, `<Img src={imagem}/>` com `imagem:"media:abc"`. Não há downloads de assets externos no renderizador. O código React é compilado e renderizado em processo filho/Chromium, com cancelamento, prazo e limite de heap, **não como isolamento garantido contra código malicioso**: execute somente fonte de confiança, mantenha dados e credenciais fora da cena.

O render autoral suporta áudio do Remotion no MP4, mas o modo composição pode usar o vídeo como camada muda; ajuste música, efeitos ou áudio de origem explicitamente no plano/timeline. Para overlays transparentes compostos diretamente na timeline, `scene_add` preserva o mecanismo de sequência PNG. O job não altera a direção, o plano nem aprova uma etapa em nome da pessoa. Se uma cena falhar, a mídia não é importada; corrija a fonte e registre um novo snapshot.
