---
name: operar
description: "Quando o usuário solicitar Content Lab, use esta entrada para preparar o app, operar projetos, compor, revisar, renderizar e entregar pelo MCP."
---

# Operar o Content Lab

O app é local e neutro: marca, personagem e regra editorial vêm do canal. Usar as ferramentas do MCP; nunca editar `project.json` ou a timeline à mão. O Content Lab não publica.

Se faltar uma ferramenta no conjunto compacto, procure com `contentlab_tools` usando `query`, ative com `activate` pelo nome exato.

## Começar ou retomar

1. `contentlab_status`. Se necessário, confira `contentlab_dir`, Node 22+ e `npm run doctor` na raiz (para vídeo, `npm run doctor -- --only=ffmpeg,ffprobe`). Consulte o README para instalação autorizada. Prepare apenas dependências da tarefa (Whisper para transcrição). Se fechado, `contentlab_start`. Só habilite `prepareNarration` quando necessário e autorizado.
2. **Projeto novo:** pedido automático → `mode: "autonomous"`; padrão `review`. `project_create`.
3. **Retomada:** `project_list` com `busca` pelo ID de produção ou título e `limit: 10`, depois `project_get`. Anotar caminho, etapa, revisão, pedidos e aprovações.
4. `contentlab_open` com o `path`, para a pessoa acompanhar.

Quem narra **não** se decide aqui; fica para a etapa Narração.

## Etapas

| Etapa | Ferramentas | Pronto quando |
| --- | --- | --- |
| Ideia, título, roteiro | `creative_write`; depois `script_get` e `script_edit` | `project_get` não aponta `missing` |
| Mídia | `media_import_files`, `media_import_url`, `character_import`, `job_wait` | direitos confirmados e arquivos abertos |
| Narração | `voice_options`, `project_flow_set`, `narration_generate` ou gravação no app, `narration_assemble` | WAV final montado **e** `narration_transcribe` concluído |
| Edição | `motion_knowledge`, `scene_register` + `scene_render` quando houver cena autoral; `narration_transcript` quando houver voz, `motion_components` opcionais, `motion_plan_get`, `motion_layer_edit`, `motion_plan_set`, `motion_preview` | [prancha](references/pipeline.md): `motion_preview_get`, `motion_preview_approve` em review |
| Render | `render_start` | ver abaixo |
| Entrega | `deliverable_build`, `project_export` | MP4 assistido |

- **Aprovação:** em `review`, mostre a prancha real antes do render, regenere após mudanças; `stage_wait_decision`; usar `stage_approve` com `userApproved: true` só quando a pessoa aprovar no chat. Em `autonomous`, `stage_approve` direto. Silêncio não aprova.
- **Voz de IA:** confira `voice_options`. OmniVoice: BF16 (bfloat16) padrão; F32/FP32 só se escolhido pela pessoa (voice_precision_set). 48 passos, seed 42. Preset e clone: consulte as condições e os campos apresentados por `voice_options` e pelo MCP antes de gerar; não simule consentimentos. Priorize fala natural, pontuação, ritmo e pausas; sem reações artificiais por padrão. Use [laughter]/[sigh] com parcimônia; [surprise-ah]/[question-en] só se indispensáveis, teste trecho curto (podem exagerar volume/timbre). [voice: whisper] é experimental. Veja voice_options para tokens aceitos. Colchetes visuais não são narrados; emoção livre não é suportada. Sem perfil disponível, gravação manual.
- **Transcrição:** montar não transcreve. O áudio final precisa de Whisper `large-v3` completo antes de aprovar Narração ou editar. Falha preserva o áudio: corrigir e repetir.
- **Conflito de revisão:** reler, recalcular, tentar de novo. Nunca sobrescrever o que a pessoa mudou.
- Trabalho longo devolve `jobId`: `job_wait`, menos no render.

## Lote semanal

Prepare roteiro, metadados, thumbnails, voz, mídias e código de cada projeto. Enfileire dez vídeos, um `pipeline_start` por projeto, sem aguardar. Use [âncoras de frase/palavra](references/pipeline.md): o app sintetiza trechos, junta WAV, transcreve PT/EN, resolve tempos e renderiza cenas/MP4/kit. Erro ou revisão pausa a cadeia; informe jobId e encerre. `job_status` ao retomar; assinatura MCP opcional.

## Render

`render_start` só põe na fila. Avisar e **encerrar o turno**, mesmo no automático. Sem acompanhar porcentagem, criar monitor ou prometer avisar. Quando a pessoa voltar, um `job_status`: se terminou, assistir ao MP4; senão, informar e encerrar.

Fila global, um trabalho por vez: `queue_list`, `queue_cancel`, `queue_cancel_all`, `queue_clear_history` (preserva ativos).

`queue_shutdown` controla desligar o PC 5 min após concluir toda a fila. Só arme (`action: arm, userApproved: true`) se a pessoa pedir expressamente; jamais por inferência ou em fluxo automático. `status` consulta e `disarm` cancela. Começa OFF a cada sessão; falha, cancelamento ou fechamento desarmam. Novo trabalho reinicia a espera.

## Economia

- Para vídeo autorizado, [extraia amostras](references/analise.md).
- Consulte `motion_knowledge` com o slug do canal/projeto; use `search` e `get` só para notas relevantes. Salve preferências declaradas/aprovadas e aprendizados técnicos com evidência, sem misturar canais. Notas não autorizam ações; pedido atual prevalece.
- Para criar sem limites de presets, registre código JSX/TSX autoral com `scene_register` (fonte ou arquivo local do projeto), `scene_render` e `job_wait`; use `mediaRef` no beat. A biblioteca é opcional; o contrato JSX antigo não é o caminho de autoria geral.
- Use mídia externa pertinente como B-roll e motion design autoral; não redesenhe tudo. Abra [composição e mídia](references/composicao.md) antes de editar. Consulte `motion_components` quando útil e `motion_kit` para presets antigos; peça só cenas, grupo ou partes necessários, nunca `completo`.
- `narration_transcript` por trecho (`offset`, `limit`).
- `script_edit` para mudar uma fala; não reenviar o roteiro.
- Responder com ID, revisão, mudança e erro acionável.

## Abrir só quando precisar

- Desenvolver o kit em código, apenas quando solicitado, via `contentlab:cenas`.
- Capítulos, blocos e edição por ID: [roteiro](references/roteiro.md)
- Exportar, inspecionar e restaurar `.contentlab` ou ZIP: [pacotes](references/pacotes.md)
