# Modo composição

O vídeo é um plano de beats em ordem e contíguos (`contentlab-motion-v1`). Mídia entra como `media:<id>`.

1. Importar cenas da obra com nomes descritivos, trilha (`role: "music"`) e o personagem, se houver, **antes** do plano.
2. Ler os tempos reais em `narration_transcript`.
3. Consulte `motion_components` com `{"busca":"card","detalhes":true}`. Exemplo completo em `motion_kit` com `{"cenas":["livre"]}`. Ordene camadas de trás para frente. Use `motion_plan_get` antes de editar e preserve os demais beats, áudio e opções ao enviar o plano completo com `motion_plan_set` e `baseRevision`. `motion_plan_auto` é opcional e grava no projeto.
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
