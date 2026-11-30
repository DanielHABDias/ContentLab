# Usar o Content Lab

O Content Lab é uma ferramenta audiovisual local. O agente opera o mesmo projeto que a pessoa acompanha na interface. Leia `skills/contentlab-control/SKILL.md` para produzir por MCP/CLI e `skills/contentlab-packages/SKILL.md` para importar ou exportar pacotes. Não edite `project.json` diretamente.

## Fluxo

1. Confira `contentlab_status`; use `contentlab_start` se necessário. Combine modo automático ou revisão antes de criar e abra o projeto com `contentlab_open`.
2. Siga ideia → título/thumbnail → roteiro → mídia → narração → edição → revisão. Use `project_get` para pendências; em revisão, espere `stage_wait_decision` ou aprovação explícita no chat.
3. Escreva o roteiro em capítulos e blocos (`docs/ROTEIRO.md`); para ajustes locais, use `script_get` e `script_edit` com revisão atual e IDs estáveis.
4. Só o texto dos blocos `narration` é falado. Títulos de capítulos/blocos, `scene`, `direction` e fontes ficam fora da voz. A tela de gravação mostra apenas a fala, agrupada por capítulo.
5. Na etapa Narração, escolha a pessoa gravando ou sua voz clonada com consentimento. Voz de IA exige perfil em Minha voz; sem perfil, use a gravação própria. Não existe voz sintética genérica.
6. Monte a narração e acompanhe `job_wait`. A montagem não transcreve: quando o áudio final estiver definido, rode `narration_transcribe` + `job_wait` (Whisper `large-v3` completo, em português, tempos de início/fim de cada palavra). A transcrição pronta do áudio final é obrigatória para aprovar Narração, sincronizar ou concluir a edição. Se faltar dependência ou houver falha, preserve o áudio, corrija e retome com `narration_transcribe`.
7. Leia `narration_transcript` (paginado) antes de posicionar imagens, cortes, beats e legendas. Depois use `motion_kit`, `motion_plan_auto`, `motion_preview`, `motion_plan_set` e `render_start`, conferindo os arquivos reais.
8. Depois de `render_start` confirmar o envio à fila, avise e encerre a resposta, inclusive em modo automático. Não aguarde render, consulte porcentagens repetidamente, crie monitor ou prometa retorno automático. O usuário volta ao chat para retomar; só então consulte `job_status` uma vez e, se concluído, confira o arquivo. Se ainda estiver rodando, informe e encerre novamente.
9. Na retomada, depois de conferir o render, termine com `deliverable_build` e `project_export`. Publicação é manual.

## Fila de processamento

A aba **Fila de processamento** reúne render, transcrição, voz de IA, montagem WAV e importações de todos os projetos em uma fila FIFO: apenas um trabalho executa por vez. Envie pelos controles normais ou MCP. Na Edição/Revisão aparece somente o render atual ou o último, com um botão para abrir a fila. `queue_list` consulta a fila; `queue_cancel` cancela um trabalho, `queue_cancel_all` cancela os ativos e aguardando, e `queue_clear_history` remove só registros encerrados, preservando a fila ativa e os arquivos.

## Conteúdo e verificação

O Content Lab é neutro: marca, regras editoriais e personagens vêm do projeto ou plugin do criador. Importe mídias e trilha com direitos confirmados; personagem entra por `character_import`. Cena no roteiro é planejamento, não clipe/áudio pronto. Confira imagem, som, sincronismo e legibilidade no render antes de declarar a entrega concluída. Em conflito de revisão, releia e recalcule; não sobrescreva mudanças da pessoa.

## Fundos do kit

**Half-Tone** (`halftone`) é o fundo pontilhado anteriormente chamado de papel. Os IDs atuais `papel` e `papel-dobras` são os fundos de papel amassado gerados por código. Preservar essa distinção ao editar a documentação e as prévias.

## Desenvolvimento do app

## Contexto e orquestração (regras comuns)

**Entrada da sessão.** Na primeira tarefa: identificar projeto, entrega observável, permissões/gates e checkpoint vigente. Carregar uma vez esta seção e a entrada do plugin; não recarregar a cada pedido. Na retomada, ler o checkpoint e reler só o que mudou (`git status`, `git diff --stat`).

**Orçamento de contexto.** Uma skill principal por etapa e só a referência da próxima ação. Não reler o que segue válido. Ler trechos (offset/limit, `grep -n`), não arquivos inteiros, salvo arquivo curto ou edição ampla. Filtrar logs e saídas na origem (`| tail -20`, `grep -E 'FAIL|Error'`); nunca colar log inteiro.

**Roteamento pelo grafo.** Rota evidente: ir direto. Dúvida: consultar o grafo do plugin (só a linha pertinente) e abrir a skill e a referência indicadas. O grafo orienta; o arquivo real decide. Grafo ausente ou desatualizado: regenerar ou usar a tabela de entrada.

**Orquestração.** O modelo principal (Sonnet) coordena: decide a rota, divide o trabalho, confere o resultado e responde.
- **Haiku** para execução mecânica e leitura: aplicar edição especificada, renomear, gerar/atualizar índices, rodar validadores, localizar arquivos/símbolos, resumir um arquivo ou comparar dois. Prompt com caminhos exatos, critério de pronto e formato de retorno.
- **Opus** só como analista pontual: decisão difícil, arquitetura, conflito de requisitos, investigação que não converge. Uma pergunta específica, contexto mínimo, retorno curto (recomendação + motivo + risco). Nunca vários Opus em paralelo sem necessidade; não delegar a ele execução mecânica.
- Delegar só quando abrir/explicar/revisar a tarefa custa menos que fazê-la. Ajuste único com caminho conhecido: fazer direto.
- Paralelizar Haikus apenas em partes independentes (uma área cada, só leitura ou arquivos disjuntos). Conferir no arquivo real todo achado antes de agir.

**Retorno curto.** Subagente devolve até ~10 linhas: feito, arquivos, evidência (comando + resultado), pendências. Sem prosa, sem colar código lido.

**Validação enxuta.** Rodar o validador/teste mais estreito que cobre a mudança; o completo só antes de entregar. Reportar comando e resultado; distinguir executado de não executado. Não declarar pronto sem artefato real.

**Checkpoint.** Ao trocar de etapa ou com histórico longo, substituir (não empilhar) por: objetivo, decisões, arquivos/artefatos, evidência, bloqueios, próximo passo.

**Grafo de código.** Em código, orientar-se por índice, não por releitura: `git ls-files | grep <termo>` (caminho), `git grep -n '<símbolo>'` ou a ferramenta Grep do host (definição e chamadores), `git diff --stat` e depois só os hunks pertinentes (diff), `git log --oneline -5 -- <arquivo>` (histórico). Ler a definição, um chamador e um teste; expandir só se faltar evidência. Índice gerado (ex.: Graphify) é opcional e auxiliar: consultar subgrafo pequeno, abrir o arquivo real antes de editar, nunca carregar o grafo inteiro, não instalar sem autorização.

### Grafo de projeto (onde procurar)

| Área | Código | Documento | Teste estreito |
| --- | --- | --- | --- |
| MCP/CLI | `src/adapters/` | `docs/MCP.md`, `docs/MCP-MEDIA.md` | `npx vitest run src/adapters` |
| Motion/kit | `src/motion/` | `docs/MOTION.md`, `docs/MOTION-NARRATIVE.md`, `docs/MOTION-EDITORIAL.md`, `docs/ESTILO_HQ.md` | `npx vitest run src/motion`; `npm run qa:motion` |
| Render/prévia | `src/render/` | `docs/RENDER_E_PREVIEW.md` | `npx vitest run src/render` |
| Narração/voz/áudio | `src/audio/` | `docs/NARRACAO_E_VOZ.md` | `npx vitest run src/audio` |
| Mídia/transcrição | `src/media/` | `docs/MIDIA_E_TRANSCRICAO.md` | `npx vitest run src/media` |
| Timeline | `src/timeline/` | `docs/TIMELINE_E_COMPONENTES.md` | `npx vitest run src/timeline` |
| Roteiro/projeto/fila | `src/core/` | `docs/ROTEIRO.md`, `docs/FORMATO_CONTENTLAB.md` | `npx vitest run src/core` |
| Drive/Sheets | `src/integrations/` | `docs/GOOGLE-DRIVE.md` | `npx vitest run src/integrations` |
| Pacotes | `src/package/` | `docs/FORMATO_CONTENTLAB.md` | `npx vitest run src/package` |
| Troca de rosto | `src/face-swap/` | `docs/TROCA_DE_ROSTO.md` | `npm run qa:face-swap` |
| UI | `src/ui/`, `src/main.jsx` | — | `npm run build` |
| Servidor/setup/update | `src/server/`, `src/setup/`, `src/update/`, `scripts/` | `docs/DISTRIBUICAO.md`, `docs/SEGURANCA_E_PRIVACIDADE.md` | `npx vitest run src/server` |

- Localizar: `git ls-files src | grep <termo>`; símbolo: `git grep -n "export .*<nome>\|function <nome>"`; chamadores: `git grep -n "<nome>("`; mudança: `git diff --stat` e depois `git diff -- <arquivo>`.
- Não abrir `node_modules/`, `dist/`, `output/`, `release/`, `data/projects/` nem mídia em `assets/` por rotina.
- Validar: teste estreito da área; antes de entregar `npm run check` (vitest + build), filtrando a saída (`npm run check 2>&1 | tail -30`).
- Não tocar: `project.json` de projetos, `licenses/`, chaves de release (`scripts/release-keys.mjs`), `data/`.

Catálogo de cenas, fundos e sons do kit para quem produz a partir do Diazverso: `skills/diazverso-motion/references/catalogo-kit.md` no plugin (gerado por `scripts/build_kit_reference.py`); no MCP, `motion_kit` e `kit_docs`.
