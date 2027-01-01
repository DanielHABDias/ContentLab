# MCP: produzir vídeos com um agente de IA

O MCP do Content Lab permite que um chat (Claude ou outro cliente MCP) **opere o app de verdade**. Ele usa o mesmo núcleo, as mesmas pastas e os mesmos Recentes da interface. Tudo o que o agente faz aparece no app, e o que você aprova no app o agente enxerga.

O Content Lab nunca publica nada sozinho: o envio às redes só sai depois que você aprova o plano ([publicar e agendar](PUBLICACAO.md)).

## Cenas autorais 2D, 2.5D e 3D

`scene_register` registra JSX/TSX React/Remotion completo; `scene_render` gera o MP4 pelo motor e devolve um job para importação. Use `job_wait`, depois `mediaRef` no beat livre; presets são opcionais. [Fluxo e exemplo com Three.js](CENAS_AUTORAIS.md).

## Descoberta e edição pontual

O plugin 1.4 inicia com `CONTENTLAB_MCP_PROFILE=compact`. Os comandos principais e `contentlab_tools` ficam visíveis. Para localizar ferramentas adicionais use `{"query":"transcri","limit":4}`. Para registrar uma delas, envie `{"activate":"media_transcript"}` e atualize `tools/list`. A ativação é por sessão e não executa a ferramenta. Dois grupos ativam de uma vez o que a etapa usa: `{"activate":"narracao"}` (voz e transcrição) e `{"activate":"entrega"}` (`creative_write`, `secondary_audio`, `deliverable_build`). Clientes sem suporte à atualização dinâmica podem iniciar o servidor diretamente sem o perfil compacto. Nesse caso todos os nomes anteriores continuam registrados.

No perfil compacto, `motion_plan_set` valida o plano integral com o mesmo contrato e devolve um resumo. Para ler o resultado, peça o beat desejado. Consulte [JSX e TSX](MOTION.md#autoria-em-jsx-e-tsx).

### Análise local

`video_analyze` combina informações de ffprobe, frames JPEG, folha de contato e, sob pedido, WAV mono de 16 kHz e transcrição com Whisper local. [Guia de uso](../plugin/skills/operar/references/analise.md). A API local recebe o mesmo corpo em POST `/api/v1/media/analyze`. A entrada é um vídeo importado no acervo local, com direitos confirmados, hash válido e contêiner MP4, MOV, M4V, MKV ou WebM. Limites de 2 GiB, 4096×2160 pixels, 120 s e 24 frames por chamada. Cada página contém até 12 quadros e 12 segmentos. Tempo em segundos da fonte. A pasta `video-analysis` nos dados do app guarda o manifesto e os artefatos por versão, hash e opções. O índice da folha segue a ordem do manifesto. Uma janela pode não conter keyframes. O modo `sample` amostra intervalos, sem inferir cortes.



- `contentlab_start` inicia o app sem preparar modelos de narração por padrão. Use `prepareNarration: true` apenas no início de uma sessão que precise deles, com autorização. Se já estiver aberto, use o assistente de Dependências.
- `npm run doctor -- --only=ffmpeg,ffprobe` informa somente as dependências pedidas. O código 0 indica que a seleção está pronta, 1 indica pendências e 2 indica ID inválido. Para diagnóstico completo, omita o filtro.
- `project_list` aceita `busca` por título, ID ou productionId, `offset` e `limit` até 50. Use a revisão retornada e confira o caminho antes de mudar um projeto.
- Para localizar um beat, consulte `motion_plan_get` com `limit` até 24 ou `beatId`. Sem filtros o retorno continua integral. Para uma camada use `motion_layer_edit` e confira a revisão devolvida. [Contrato e exemplo](MOTION.md).

### Memória de edição

Use `motion_knowledge` com o escopo do canal/projeto antes de editar (preferências e técnicas, sem obrigar presets). A busca retorna resumos limitados; consulte `get` só nos IDs relevantes. O vault Markdown tem links e é editável no Obsidian, sem depender de instalação. [Contrato da memória](MOTION-KNOWLEDGE.md).

## Andamento, plataformas e outro idioma

- `project_status` responde "como está?" em uma chamada: etapa e o que falta, trabalhos com fase e tempo restante, takes prontos, vídeo, áudio secundário, entrega e o próximo passo.
- Embalagem por plataforma: `packaging.description` e `tags` são do YouTube; `packaging.meta` (Instagram e Facebook) e `packaging.tiktok` têm `description` e `tags` próprias. A entrega grava `descricao-youtube.txt`, `descricao-meta.txt` e `descricao-tiktok.txt`.
- Um vídeo principal, com a narração principal. Outro idioma é só um arquivo de áudio: `secondary_audio` recebe as falas traduzidas com o tempo no vídeo (`at`, `until` opcional), gera a voz, encaixa (acelerando no máximo 12%), mistura a mesma trilha e os mesmos efeitos e grava `output/audio-secundario/audio-en.wav` na duração exata. Se uma fala não couber, o job volta `status: "shorten_text"` com os trechos a encurtar; as falas já geradas ficam em cache. `voiceFile` aceita uma fala pronta. Exige o plano de motion; gere depois do render.
- `narration_assemble` aceita `speed` (0,85 a 1,2), `gapMs` e `questionGapMs` para o ritmo e o respiro entre falas.

## Conectar

Claude Code:

```bash
claude mcp add content-lab -- node /caminho/ContentLab/src/adapters/mcp-server.js
```

Ou instale o plugin, que já registra o servidor e traz as skills `operar` e `cenas`:

```bash
claude plugin marketplace add DanielHABDias/ContentLab
claude plugin install contentlab@contentlab --config contentlab_dir=/caminho/ContentLab
```

Use um dos dois caminhos, não ambos: o servidor apareceria duplicado.

No app instalado (F23), use o Node embutido e informe o modo instalado:

```text
~/.local/share/contentlab/app/current/runtime/node ~/.local/share/contentlab/app/current/app/src/adapters/mcp-server.js
env: CONTENTLAB_INSTALLED=1
```

O agente não precisa que o app esteja aberto: `contentlab_start` o abre em segundo plano.

Para você acompanhar, logo depois de criar ou retomar um projeto o agente chama `contentlab_open`, que abre o projeto no seu navegador padrão (`http://127.0.0.1:<porta>/?project=<pasta>`). A tela se atualiza sozinha a cada 2 s com o que o agente muda.

## Combinar o fluxo

Antes de criar o projeto, o agente pergunta como você quer trabalhar e grava a resposta no projeto:

São dois caminhos, só isso:

- **Tudo automático:** `mode: "autonomous"`. O agente vai da ideia ao render sozinho e entrega o projeto pronto. Você revisa no fim e pode reabrir qualquer etapa. Ele ainda para por direitos de mídia, consentimento de voz e custo de render, e nunca publica.
- **Etapa por etapa:** `mode: "review"`. Ao fim de cada etapa ele chama `stage_wait_decision` e espera. Você clica em **Aprovar e seguir** no app, ou responde no chat, e ele continua.

**Quem narra não se decide aqui.** `narrationBy` começa `null`. Na etapa Narração o agente chama `voice_options` e combina com você:

- **Voz de IA:** [OmniVoice nativo](OMNIVOICE.md) oferece clonagem autorizada e preset Portuguese Explainer; apenas testes privados não comerciais, com `privateTest: true` na geração. As reações nativas e o estilo sussurrado experimental são informados por `voice_options` e inseridos no texto de cada bloco, mas prefira fala natural sem reações artificiais por padrão. Use risada/suspiro com parcimônia, interjeições fortes só quando indispensáveis e teste breve: podem modificar o timbre. O preset Portuguese Explainer não exige gravação. Para clonar, em **Minha voz**, selecione uma referência autorizada de 3–20 s (ideal 3–10 s) e transcrição exata. O agente confirma com `project_flow_set narrationBy: "ai"` antes de `narration_generate`; se nenhum perfil disponível no motor selecionado, o app orienta gravação manual.
- **Você grava:** `narrationBy: "creator"`. O agente não gera voz (`narration_generate` recusa). Você grava e monta a narração no app (Narração → Gravar → Montar narração), e ele continua com `narration_transcribe`.

Para mudar no meio do caminho, o agente usa `project_flow_set`.

## Como o agente "espera do lado de fora"

Narração, montagem, transcrição e importação devolvem um `jobId` **na hora** e podem usar `job_wait`: cada chamada espera até `timeoutSeconds`; `waiting: true` permite continuar aguardando esses trabalhos.

**Render:** `render_start` apenas envia o vídeo à fila persistente. O agente confirma o envio, avisa "Já coloquei o vídeo na fila de renderização do Content Lab" e encerra a resposta, inclusive em modo automático. O app continua renderizando em segundo plano. A IA não espera, consulta porcentagens repetidamente, cria monitor nem promete retorno automático. Você volta ao chat quando quiser retomar; nessa nova interação, o agente consulta `job_status` uma vez. Se ainda estiver renderizando, informa e encerra novamente; se concluído, confere o arquivo e segue para a entrega.

Para aprovações vale o mesmo: `stage_wait_decision` fica esperando você **aprovar ou pedir mudança no app**. Enquanto o agente espera, a barra da etapa mostra "A IA está esperando você revisar esta etapa". O botão **Aprovar e seguir** (ou **Pedir mudanças**) é o sinal: ela responde, e o agente continua dali. Se você pediu mudança, ele também recebe o motivo. O botão não trava o agente: se você aprovar pelo chat, ele usa `stage_approve` com `userApproved=true` e segue.

Um servidor MCP não inicia mensagens no chat por conta própria. Depois de enviar um render à fila, o agente só retoma quando você voltar ao chat.

## Ferramentas

| Ferramenta | O que faz |
| --- | --- |
| `contentlab_status`, `contentlab_start`, `contentlab_open`, `contentlab_stop` | Mostram se o app está aberto e quais dependências estão prontas; abrem o app em segundo plano; abrem o projeto no navegador da pessoa; desligam o app (sem `force`, recusam se houver trabalho em andamento) |
| `project_list`, `project_create`, `project_get` | Projetos reais dos Recentes. O `mode` do projeto pode ser `review` (espera a sua aprovação) ou `autonomous` (o agente aprova). `project_get` mostra a etapa atual e o que falta nela |
| `creative_write` | Ideia (brief), roteiro (`script.chapters`: capítulos com blocos `narration`, `scene`, `direction`; só `narration.text` é falado) e embalagem (títulos A/B no vídeo longo; no Short, um título só; descrição, tags, SEO) |
| `script_get`, `script_edit` | Leitura só do roteiro e edição pontual por IDs, com revisão obrigatória, lote atômico e `dryRun`. [Contrato e exemplo](ROTEIRO.md) |
| `stage_wait_decision`, `stage_approve`, `stage_request_changes` | Aprovação humana ou do agente. Ver as regras abaixo |
| `media_import_files`, `media_import_url`, `media_generate_slides` | Mídias próprias ou licenciadas, ou um slide por cena do roteiro quando não há filmagem |
| `voice_options`, `narration_generate`, `narration_assemble` | Perfis de voz, precisão selecionada (BF16 padrão/FP32 opcional por voice_precision_set), motor local e geração/montagem; OmniVoice BF16/FP32 experimental exige finalidade privada não comercial. Tempo variável por hardware, texto e dispositivo |
| `motion_components`, `motion_kit`, `motion_plan_get`, `motion_plan_set`, `motion_preview` | [Camadas livres](MOTION.md), presets e prancha numerada sem MP4. `motion_plan_auto` opcional grava um plano. |
| `motion_preview_get`, `motion_preview_approve` | Retorna PNG nativo MCP por página/quadro (ou metadados); aprovação explícita e vinculada ao conteúdo atual. |
| `motion_knowledge` | Busca, leitura, grafo e persistência local de conhecimento editorial; preferências por escopo. |
| `motion_kit` (filtros) | Sem parâmetros: índice com nome e uso de cada cena. `cenas: ["evidencia"]`: props, exemplo, som e variantes. `grupo`: compara cenas de uma função. `partes`: regras, sons, fundos, poses, extras, transicoes, thumbnail, posts. `completo: true`: catálogo inteiro, só para manutenção |
| `character_import` | Importa o personagem do projeto: pasta com PNGs de poses e `catalogo.json` (pose, gesto, tons), com direitos confirmados. Vira mídia com papel `character`. Sem personagem, o plano não tem aparte nem a cena `personagem`. `dryRun` confere sem gravar |
| `narration_transcribe` | Transcreve a narração montada (Whisper local) para legenda palavra a palavra |
| `scene_list`, `scene_add` | Cenas HQ do Content Lab, com plano sugerido (um beat visual por frase, cada um com imagem do assunto); adicionar uma cena num intervalo |
| `audio_library` | Efeitos sonoros **originais** (whoosh, ding, boom, riser) e uma trilha sintetizada que é só rascunho |
| `timeline_auto_assemble` | Coloca a narração no áudio, distribui as mídias pela duração e cria legendas sincronizadas por cena. Opcionalmente: cenas HQ (`scenes: "auto"` ou lista), trilha com ducking (`music`), SFX nas trocas (`sfx`). Em 9:16 aplica as áreas seguras de Shorts |
| `chapters_get` | Capítulos a partir dos tempos reais da narração |
| `thumbnails_generate` | Gera A/B (só A no Short) pelo kit; fundo quadrinhos, meio-tom, vinheta, borda e texto frontal parametrizados; salva receitas e prévias de 320px. Consulte docs/MOTION.md |
| `project_status` | Andamento completo em uma chamada, com o próximo passo |
| `secondary_audio` | Áudio de outro idioma, só o arquivo, na duração do vídeo principal |
| `render_start` | Envia o render à fila persistente; o agente avisa e encerra a resposta |
| `queue_list` | Fila global de processamento, posições e histórico; um trabalho por vez entre todos os projetos |
| `queue_shutdown` | `action: status\|arm\|disarm`; consulta, arma ou desarma o desligamento normal do PC 5 min após concluir toda a fila. Para `arm`, exija pedido explícito da pessoa e `userApproved: true`; nunca arme automaticamente, inclusive em modo autônomo. Falha/cancelamento/fechamento desarmam; trabalho novo reinicia a espera. |
| `queue_cancel`, `queue_cancel_all` | Cancela um trabalho ou todos os ativos e aguardando |
| `queue_clear_history` | Limpa só os registros encerrados, preservando fila ativa e arquivos |
| `job_status` | Consulta única do estado; render é consultado na retomada pelo usuário |
| `job_wait` | Espera narração, montagem, transcrição ou importação |
| `deliverable_build`, `project_export` | Monta `output/entrega/` (roteiro.md, embalagem.md com capítulos, thumbnail-A/B no longo ou thumbnail-A no Short, video.mp4, verificacao.md) e exporta ZIP ou `.contentlab` |
| `project_run` | Avançado: aplica qualquer ação validada do núcleo, como editar a timeline |

## Regras de aprovação e direitos

- **Modo `review`:** o agente produz a etapa e chama `stage_wait_decision`. Ele só pode aprovar sozinho se você disser no chat que aprovou (`userApproved=true`), e o histórico registra "usuário (aprovado no chat, MCP)".
- **Modo `autonomous`:** você escolheu não aprovar. O agente aprova cada etapa, e o histórico registra "agente (modo autônomo, MCP)".
- **Direitos de mídia:** valem nos dois modos. Mídia com direitos pendentes bloqueia a etapa, e importar por URL exige a sua confirmação.
- **Voz IA:** preset Portuguese Explainer dispensa gravação; clone exige perfil com consentimento e referência válida em Minha voz. Modo manual permanece disponível.

## Fluxo de exemplo

1. `contentlab_start`
2. `project_create` (`type: long`, `mode: review`) → `contentlab_open`
3. `creative_write` (brief) → `stage_wait_decision`
4. `creative_write` (packaging: títulos; thumbnail e descrição podem vir depois) → espera a decisão. Título e thumbnail vêm antes do roteiro: o roteiro cumpre o que eles prometem.
5. `creative_write` (script) → `stage_wait_decision`. Se você pedir mudança, o agente reescreve e espera de novo.
6. `media_generate_slides` ou `media_import_files` → espera a decisão
7. `narration_generate` → `job_wait`
8. `narration_assemble` → `job_wait`
9. `timeline_auto_assemble` → espera a decisão da narração e depois a da edição
10. `thumbnails_generate`
11. `render_start` → confirmar envio à fila, avisar e encerrar a resposta
12. Quando você voltar ao chat: `job_status` uma vez → conferir o render se concluído → retomar a revisão e a entrega
13. `deliverable_build` e `project_export` (ZIP)

**Jeito principal (modo composição, [MOTION.md](MOTION.md)):** depois do passo 8, rode `narration_transcribe` + `job_wait`, `motion_components`, `motion_plan_set`, `motion_preview`, `motion_preview_get` (mostre a página/quadro real); no modo revisão use `motion_preview_approve` após OK explícito, antes de aprovar a edição e seguir para o passo 10; o passo 9 não é usado.

Modo antigo, de clips na timeline ([ESTILO_HQ.md](ESTILO_HQ.md)): no passo 6 importe imagens do assunto com direitos (`media_import_files`), uma faixa licenciada com papel música e chame `audio_library` para os SFX; depois do passo 8 rode `narration_transcribe` + `job_wait`; no passo 9 use `scene_list` e `timeline_auto_assemble` com `scenes: "auto"` (ou a sua lista), `music: true` e `sfx: true`; renderize Shorts em `full-hd` para sair em 1080×1920.

Para 5 Shorts: repetir o fluxo com `type: short`, `mode: autonomous` e `stage_approve` no lugar das esperas.


## Tempo de geração
As estimativas são aprendidas por precisão e configuração de síntese. CPU pode ser mais lenta; tempo total depende de hardware, texto, inicialização, cache e pós-processamento. O painel de fila informa progresso e estimativas da execução real.

## Tempos da narração para a edição

`narration_assemble` monta o áudio e não transcreve. Quando o áudio final estiver definido, rode `narration_transcribe` + `job_wait` (Whisper `large-v3` completo, em português): só conclui depois de salvar início/fim de cada palavra do WAV montado. O áudio montado já pode ser aprovado na etapa Narração sem a transcrição; a edição só pode ser concluída com esses tempos; o plano automático não estima a fala quando há narração montada sem transcrição.

Use `narration_transcript({ path, offset: 0, limit: 500 })`. A resposta contém `mediaId`, `model`, `language`, `total`, `nextOffset` e `words: [{ text, start, end }]`, em segundos. Continue com `offset: nextOffset` até `null`. Leia antes de colocar imagens, cortes e legendas; use os tempos reais, não a duração estimada do roteiro.

Se o Whisper falhar ou faltar dependência, a montagem de áudio permanece salva. Resolva a dependência e use `narration_transcribe` + `job_wait` para retomar, sem gerar ou gravar tudo novamente. Títulos, cenas e direção não são narrados; a tela de gravação apresenta só as falas organizadas por capítulo.


## Google Drive

`google_status`, `google_inspect`, `google_prepare`, `google_sync` e `google_archive` operam a integração configurada na interface, sem expor credenciais. Veja [Google Drive e planilha](GOOGLE-DRIVE.md).

## Produção ancorada e assíncrona

`pipeline_start` recebe o projeto/revisão, perfil de voz ou narração já montada, idioma PT/EN, plano motion com tempos ancorados em frases/palavras e cenas TSX registradas (opcionais). Veja [referência do plugin](../plugin/skills/operar/references/pipeline.md) para os marcadores `$time`/`$duration`, como alinhar SFX e música, e retomar em revisão. O trabalho pai ocupa a fila global durante toda a cadeia (geração, montagem, Whisper com tempos reais, resolução de âncoras, cenas autorais, render, kit de entrega). Ausência/ambiguidade de palavras interrompe com erro acionável; não estima sincronização. A entrega é local, nunca publicação.

`job_status` informa os checkpoints persistidos e o resultado final. Clientes MCP conectados que suportam `resources/subscribe` podem assinar `contentlab://pipeline/jobs` e receber `notifications/resources/updated` (releitura do recurso); não há garantia de iniciar uma nova conversa automaticamente. O app executa a cadeia independentemente do cliente MCP.

### Tempos da fila

`queue_list` e `job_status` retornam `estimatedSeconds`, `remainingSeconds`, `estimateSource` (hardware, heuristica, historico ou progresso), `createdAt`, `startedAt`, `finishedAt`, `elapsedSeconds` e `durationSeconds` real. São segundos; timestamps ISO 8601. Valores desconhecidos são null. A estimativa é aproximada, não um prazo; a duração real exclui espera na fila e mede a tentativa efetivamente executada. Depois de interrupção sem término observado, não inventa duração.


### Prancha de revisão antes do render

`motion_preview({path})` devolve `boardId`, `revision`, `visualFingerprint`, `frames` (number, frame, seconds, beatId, scene, arquivo PNG) e `pages`. A amostra cobre início, fim e transições selecionadas (até 24 quadros, oito por página). `motion_preview_get({path,boardId,page:1})` devolve PNG nativo MCP mais metadados; use `number:2` para o quadro 2, ou `metadataOnly:true` para listar. O cliente pode abrir os PNGs locais se não exibir o bloco de imagem; não confunda o caminho com uma imagem entregue no chat. Mostre os quadros ao usuário e aguarde mudanças/OK quando o projeto estiver em review. Corrija fonte, mídia ou plano, gere nova prancha e mostre a nova versão; o servidor rejeita acesso/aprovação de uma prancha desatualizada. A revisão global meramente administrativa não invalida a identidade visual. Para zoom em tempos específicos, `seconds` produz inspeção pontual, não aprovação da amostra representativa.

`motion_preview_approve({path,boardId,userApproved:true})` só após decisão humana; no modo review (ou pausa explícita na edição) o render direto e enfileirado são bloqueados sem prancha atual aprovada. No automático, não existe pausa por prancha; ela é opcional para revisão interna. A edição continua sendo alterada pela fonte, nunca pintando o PNG.

No pipeline de cenas TSX independentes, `checkpoint:"authored-board"` apresenta PNGs das fontes antes de gerar os MP4s autorais. Os tempos são locais; o board tem `kind:"authored"` e não é a composição final. Após OK, reenvie o mesmo pipeline com `narrationSource:"assembled"` e revisão atual. O motor compõe então uma prancha real de revisão; apenas no caso estrito de fonte em tela cheia sem sobreposições/transformações e tempos idênticos, se os quadros correspondentes tiverem similaridade visual SSIM ≥ 0,985, conserva o OK anterior; caso contrário, exige a revisão das diferenças antes do render final. Se fontes autorais dependem de outras cenas como mídia, a prévia antecipada não substitui a mídia necessária; a prancha da composição real ainda precede o render final. O modo automático não cria estas pausas.
