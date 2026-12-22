# Modo composição

O vídeo é um plano de beats em ordem e contíguos (`contentlab-motion-v1`). Mídia entra como `media:<id>`.

1. Importar cenas da obra com nomes descritivos, trilha (`role: "music"`) e o personagem, se houver, **antes** do plano.
2. Ler os tempos reais em `narration_transcript`.
3. `motion_plan_auto` é ponto de partida. Ajustar com `motion_plan_set` e a revisão atual.
4. `motion_preview` e abrir os PNG; prévia por cena quando a versão oferecer `motion_scene_preview`.

Sem narração: beats direto em `motion_plan_set` com `narration: false`.

- **Cena no roteiro** é planejamento: não insere mídia, áudio original nem pausa. Montar com `pausas` e conferir.
- **Personagem:** sem `character_import` não há `aparte` nem `personagem`. A pose muda com a intenção da fala; pose especial só quando o assunto pede. `posesFaltando` é inventário, não tarefa.
- **Legenda:** Short, o tempo todo. Longo, só gancho e apartes; nos outros beats, `legenda: false`.
- **Som:** nomes e usos em `motion_kit` com `partes: ["sons"]`. `at` é relativo ao beat e pode ser negativo. Um som principal por evento, no máximo dois juntos, entre 0,3 e 0,5 perto da fala. Cenas narrativas têm eventos em fração do beat: recalcular se a duração mudar.
- **Diálogo:** não inventar fala canônica.
- **Capítulos da descrição:** tempos da narração montada; inserção posterior exige rever.
- **Modo antigo de clips** (`scene_list`, `timeline_auto_assemble`): só em projeto que já o usa.

## Pela linha de comando

`project.inspect`, preparar `contentlab-operation-v1` com `operationId` único e `baseRevision` atual, rodar com `dryRun: true`, revisar o diff e só então aplicar. ID repetido é idempotente. Reinspecionar no fim.
