# Modo composição

O vídeo é um plano de beats em ordem e contíguos (`contentlab-motion-v1`). Mídia entra como `media:<id>`.

1. Importe só a mídia autorizada exigida pela composição. Texto, forma e código podem ser usados sem personagem, trilha ou mídia.
2. Com voz montada, ler os tempos reais em `narration_transcript`.
3. Consulte `motion_components` com `{"busca":"card","detalhes":true}`. Exemplo completo em `motion_kit` com `{"cenas":["livre"]}`. Ordene camadas de trás para frente. Use `motion_plan_get` antes de editar e preserve os demais beats, áudio e opções ao enviar o plano completo com `motion_plan_set` e `baseRevision`. Use `motion_plan_auto` só para reproduzir o fluxo legado a pedido, pois grava no projeto.
4. Abra os PNG de `motion_preview` com `seconds` nos pontos de entrada, leitura e saída.

Exemplo de beat para um plano novo

```json
{"id":"b1","at":0,"duration":4,"scene":"livre","flash":false,"props":{"fundo":"#102437","camadas":[{"tipo":"forma","x":50,"y":50,"largura":84,"altura":24,"cor":"#98F7C6","raio":6,"entrada":"ampliar"},{"tipo":"texto","x":50,"y":50,"largura":80,"altura":22,"texto":"Ponto de partida","tamanho":8,"cor":"#102437","de":0.12,"entrada":"subir"}]}}
```

Para ajustes pontuais, leia `motion_plan_get` com `beatId` ou `offset` e `limit` (até 24). Use `motion_layer_edit` com path, baseRevision, beatId e index a partir de zero. Ação `insert` ou `replace` requer `layer` completo. `move` usa `to` como índice final. `remove` mantém ao menos uma camada. Nunca reenvie uma página como plano inteiro.

Sem narração: beats direto em `motion_plan_set` com `narration: false`.

- **Cena no roteiro** é planejamento: não insere mídia, áudio original nem pausa. Montar com `pausas` e conferir.
- **Personagem:** sem `character_import` não há `aparte` nem `personagem`. A pose muda com a intenção da fala; pose especial só quando o assunto pede. `posesFaltando` é inventário, não tarefa.
- Ajustar `legenda` por beat conforme o projeto.
- **Som:** nomes e usos em `motion_kit` com `partes: ["sons"]`. `at` é relativo ao beat e pode ser negativo. Um som principal por evento, no máximo dois juntos, entre 0,3 e 0,5 perto da fala. Cenas narrativas têm eventos em fração do beat: recalcular se a duração mudar.
- **Diálogo:** não inventar fala canônica.
- **Capítulos da descrição:** tempos da narração montada; inserção posterior exige rever.
- **Modo antigo de clips** (`scene_list`, `timeline_auto_assemble`): só em projeto que já o usa.

## Pela linha de comando

`project.inspect`, preparar `contentlab-operation-v1` com `operationId` único e `baseRevision` atual, rodar com `dryRun: true`, revisar o diff e só então aplicar. ID repetido é idempotente. Reinspecionar no fim.

## Autoria com Remotion

Para **autoria geral**, use `scene_register` com o código JSX/TSX React/Remotion completo em `source` ou `sourceFile` dentro de `path`. Pode usar SVG, Canvas, CSS, Three.js e R3F, sem presets obrigatórios; exporte um componente React e declare props. Em seguida `scene_render` com o ID, as props, a duração e escala (0.25 para teste, 1 para entrega). `job_wait` devolve `mediaRef`; acrescente como camada `midia` no beat. O app guarda fonte e importa vídeo, não altera o plano sozinho. Leia a revisão novamente antes de salvar os beats. Use fontes e assets próprios/autorizados.

A opção declarativa legada envia código em `props.codigo`, com fundo hexadecimal e `camadas: []` quando dispensar a biblioteca. Consulte `motion_components` com busca `codigo` e detalhes. O subconjunto JSX/TSX admite uma função export default sem argumentos, constantes numéricas, useCurrentFrame, interpolate de dois pontos, AbsoluteFill, Sequence, div, span e Camada por índice. O servidor interpreta apenas a estrutura permitida. Sem scripts externos, HTML bruto ou execução arbitrária. Alterações de índices e código devem ir juntas em motion_plan_set.

```tsx
export default function Scene() {
  const f: number = useCurrentFrame();
  const x = interpolate(f, [0, 25], [10, 140]);
  return <AbsoluteFill><div style={{position:"absolute", left:x, top:120, fontSize:80, color:"#FFDD77"}}>Origem</div></AbsoluteFill>
}
```

Use `<Camada index={0}/>` para inserir o primeiro bloco da biblioteca. Para legendas próprias, escolha `legenda` com falas em segundos relativos à camada. Evite sobrepor legendas automáticas. Busque `transicao`, `animacao` e `efeito` separadamente conforme a necessidade.
