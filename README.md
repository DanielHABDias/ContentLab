# Content Lab

[Composição livre por camadas](docs/MOTION.md) · [Cenas autorais 2D/2.5D/3D](docs/CENAS_AUTORAIS.md) · [Memória de edição](docs/MOTION-KNOWLEDGE.md) · [Plugin opcional para Claude Code](docs/MCP.md) · [Protocolo comparativo](docs/COMPARATIVO.md)

**Content Lab — criado por Daniel Dias**

Ferramenta audiovisual local para organizar um vídeo da ideia ao pacote final. A interface e agentes trabalham sobre o mesmo projeto versionado: roteiro, títulos A/B, thumbnails, mídia, narração, timeline, revisão e render.

## Google Drive e planilha

Conexão pessoal por JSON em **Configurações → Google Drive**: pasta com o nome do canal, planilha compatível com o Diazverso, Backgrounds, Thumbnails e Roteiros. Sincronização manual por projeto (automática opcional), numeração VD/SH e acervo pesquisável mesmo sem arquivos locais. [Configuração e limites](docs/GOOGLE-DRIVE.md).

## Requisitos e instalação

**Para usar (Linux x64, sem npm):** baixe `contentlab-<versão>-linux-x64.tar.gz`, extraia e rode `./install.sh`. Atualizar, voltar versão e desinstalar sem perder projetos: [docs/DISTRIBUICAO.md](docs/DISTRIBUICAO.md). Para executar a pasta do projeto, use as instruções abaixo.

- Node.js 22 ou superior
- FFmpeg/FFprobe 6 ou superior e, no Linux, `zenity` (seletores nativos)
- `yt-dlp` opcional. DeepFilterNet e Whisper/Silero preparam a narração manual; OmniVoice GGUF Q8 vem no pacote Linux offline.

```bash
npm install
npm run doctor -- --text
npm run dev
```

Na primeira execução abre o assistente **Prepare seu computador** (também disponível em “Dependências” no menu lateral):

- **Essenciais** (Node, FFmpeg, FFprobe, zenity) são pacotes do sistema: o assistente mostra o comando para a sua distribuição (apt, dnf, pacman, zypper; brew/winget como contrato) e nunca executa `sudo`.
- **Narração** acompanha a preparação básica automática. **URLs, troca de rosto e OmniVoice** são opcionais. O OmniVoice nativo usa commit e pesos da precisão selecionada fixados e verificados, com consentimento. Veja [OMNIVOICE](docs/OMNIVOICE.md).
- Etapas e recursos que dependem de algo ausente ficam bloqueados: Mídia, Narração, Edição e Revisão exigem FFmpeg/FFprobe; URL exige yt-dlp; transcrição exige whisper.cpp e os pesos; voz sintética privada exige OmniVoice instalado e opt-in. O aviso de bloqueio tem um botão que abre Dependências com os itens necessários já marcados, e o servidor recusa a operação com `DEPENDENCY_MISSING`.
- Tudo vai para `.tools/` (ou `CONTENTLAB_TOOLS_DIR`), sem alterar Python/Node globais. Downloads usam arquivo `.partial`, podem ser pausados, retomados (HTTP Range), cancelados ou repetidos, e só são promovidos após conferir o SHA-256. O estado fica em `.tools/setup-state.json`; a segunda inicialização não baixa de novo, e uma mudança de versão/checksum no catálogo pede atualização.
- “Agora não” é lembrado; a interface básica funciona sem voz e transcrição.
- Narração: grave com DeepFilterNet3 local durante a captura, medidor de entrada, WAV float e bruto preservado (permissão explícita do microfone), ou importe takes, corte e reordene sem alterar originais, ouça o preview A/B do tratamento e monte um WAV 48 kHz mono medido. A voz clonada exige perfil com consentimento do titular e gera somente os blocos de narração, reaproveitando o que não mudou. A tela de gravação mostra só a fala por capítulo. Montar os takes não transcreve automaticamente. Depois de definir o áudio final, use Gerar transcrição palavra por palavra (Whisper `large-v3` completo); a edição só segue com esses tempos prontos.

Pelo terminal: `npm run doctor` (JSON), `npm run doctor -- --text` (legível) e `npm run doctor -- --install whisper-large-v3 --accept` (sem `--accept`, apenas mostra origem, licença e tamanho).

**Abrir com um comando (recomendado):**

```bash
npm run app
```

Compila a interface se algo mudou, sobe a interface e a API (um único processo) em segundo plano, abre a janela nativa e libera o terminal; pode fechá-lo. Para desligar tudo (servidor, renders, importações, voz, downloads), use o botão **Desligar** na barra lateral do app ou `npm run app:stop` (`-- --force` interrompe trabalho em andamento; renders interrompidos continuam ao abrir de novo). `npm run app:status` diz se está aberto. Log em `.contentlab/logs/server.log`.

O MCP não fica rodando: o cliente (Claude) inicia `npm run mcp` sob demanda via stdio e o encerra sozinho.

Abra o endereço local mostrado. O comando inicia a interface e a API local juntas. Para uso sem recarga de desenvolvimento, `npm start` compila e serve o aplicativo em `http://127.0.0.1:4173`.

Os dados padrão ficam em `.contentlab/`: projetos criados sem pasta escolhida ficam em `.contentlab/projects`, mídias deduplicadas em `.contentlab/media` e o registro de recentes em `.contentlab/recent-projects.json`. Defina `CONTENTLAB_DATA_DIR` para usar outra raiz. O registro de recentes guarda caminho, ID e título; um caminho ausente ou inválido continua listado com aviso até ser removido dos Recentes.

**ID de produção.** Todo projeto tem um ID único entre vídeos longos e Shorts, numa sequência só e nunca reutilizada: `VD_0003` (longo) ou `SH_0004` (Short). Ele é atribuído na criação (interface, `project_create`, CLI `project.create`), é imutável e aparece no cartão e no cabeçalho do projeto e em `project_list`/`project_get`/`project.inspect` (`productionId`). O contador fica em `production-counter.json`, ao lado de `recent-projects.json` (escrita atômica e trava entre processos). Projetos criados antes disso são migrados na primeira leitura: se o título começa com um número (`001 — …`) e ele está livre, o projeto assume esse número (também `VD_0015 — …`); os demais recebem os menores números livres em ordem de criação. Títulos, pastas e `project.json` dos projetos existentes não mudam. O mesmo ID é usado na linha da planilha, no Doc de roteiro e nas thumbnails do Google Drive; se a planilha já tiver números à frente, o contador avança e nunca reaproveita (veja `docs/GOOGLE-DRIVE.md`).

**Publicação e agendamento (registro manual).** Para enviar pelo app, veja [publicar e agendar](docs/PUBLICACAO.md). Para o que foi publicado por fora, a pessoa registra no app (ou por `project_publication_set`) o que fez lá. A data pode ser futura: marcado com data depois de hoje (data local) o projeto fica **Agendado**; quando o dia chega, vira **Publicado** sozinho (estado derivado na leitura, nada é regravado). Filtros da lista: Em produção, Agendados, Publicados e Todos; agendado não conta como publicado nem como em produção.

No Linux, os seletores nativos usam `zenity`. Se ele não estiver disponível, instale-o pelo gerenciador do sistema. Cancelar um seletor não altera o projeto.

## Configurações, armazenamento e recuperação

Em **Configurações**: pastas de projetos, cache de mídia, cache de render, ferramentas/modelos e saída padrão de render; limites de disco; uso por categoria; limpeza; backup do registro.

- Toda pasta nova passa por teste de escrita antes de ser aceita. Nada é movido automaticamente.
- Mudar a pasta de **projetos** só afeta projetos novos; os existentes continuam onde estão.
- Para cache de mídia, cache de render e ferramentas com conteúdo, escolha **Migrar dados** (cópia verificada por SHA-256, troca da pasta e, opcionalmente, remoção da origem; falha reverte o destino) ou **Começar vazia** (os dados antigos ficam onde estão). O runtime e os pesos distribuídos com o pacote ficam no aplicativo; ferramentas e dados personalizados preservam a migração.
- Mídias são localizadas pelo hash: após migrar o cache, os projetos continuam funcionando sem reescrita.
- **Limpar derivados** remove cortes, downloads temporários, cache de render e código-fonte de compilação. Mídias sem uso só são removidas por seleção explícita e são reconferidas antes (projetos ausentes impedem garantir que algo é órfão).
- Projeto movido aparece como “Pasta não encontrada”; use **Localizar pasta…** no menu do cartão.
- O registro de Recentes guarda uma cópia a cada alteração; se corromper, é recuperado do backup ou reconstruído varrendo a pasta de projetos, preservando o arquivo corrompido.
- Escritas usam a trava `.contentlab.lock` por projeto, válida entre interface, CLI e MCP. Se um processo morrer no meio, a trava obsoleta é recuperada e temporários órfãos são removidos.

## Uso

A tela inicial cria, abre, importa e retoma projetos locais reais. Não são inseridos exemplos. “Abrir projeto” espera uma pasta cujo nome corresponda ao `id` de um `project.json` válido; “Importar pacote” aceita `.contentlab` e ZIP seguro. Ao criar o projeto, você escolhe só como produzir: **tudo automático** (a IA vai da ideia ao render e entrega) ou **etapa por etapa** (ela espera o seu OK a cada etapa). Nos dois casos dá para reabrir qualquer etapa depois, e dá para mudar o modo em **Configurar**. Quem narra é escolhido na etapa **Narração**, com o roteiro na mão. Reabrir uma etapa preserva o histórico e invalida dependências posteriores.

### Documentação

A aba **Documentação**, na barra lateral, mostra o que todo projeto traz do kit de motion do Content Lab. Nela as cenas de exemplo tocam ao vivo no navegador (16:9 ou 9:16), os fundos (estrelas, meio-tom, espiral, halftone, a cor sólida `solido` e o papel amassado em dois modos: papel e papel-dobras) aparecem com seletor de cor, cada SFX toca com um clique e há as regras de legenda e de som. Os dados vêm de `GET /api/v1/brand/docs` e os arquivos de `GET /api/v1/brand/file?kind=sfx|font&name=…`, que só servem nomes do kit. Pelo MCP, use `kit_docs`. As transições entre beats (`fluida`, `corte`, `empurrar`, `glitch` e `janela`) também tocam ali, como `transicao:<variante>`; a duração de cada uma muda com `duracaoTransicao` (0,15–3 s) no beat; detalhes em [docs/MOTION.md](docs/MOTION.md#transições-movimento-e-textura).

### Minha voz




O único motor de voz IA é **OmniVoice GGUF BF16 (FP32 opcional) nativo**, sem VoiceStudio separado. Voz Portuguese Explainer ou clonagem autorizada, PT/EN, em modo experimental. [Instalação e notas do modelo](docs/OMNIVOICE.md).

### Personagem do projeto

Um projeto pode ter um personagem (mascote, apresentador desenhado): em **Mídias → Importar personagem**, escolha a pasta com os PNGs das poses e o `catalogo.json` e confirme os direitos. Pelo MCP é `character_import`; pela CLI, `character.inspect` e `character.import`. Com personagem, o modo composição ganha apartes e a cena `personagem`; sem ele, o vídeo sai sem os dois. Formato do pacote em [docs/MOTION.md](docs/MOTION.md#personagem-do-projeto).

### Gerenciar projetos

O menu “⋯” de cada cartão oferece abrir, revelar pasta, renomear, duplicar, exportar (`.contentlab` ou ZIP, escolhendo incluir renders e caches), remover de Recentes e excluir. A importação sempre mostra uma prévia de conteúdo, tamanho e destino; conflitos são bloqueados e nada é sobrescrito. Cada cartão mostra tamanho, última modificação e última abertura.

- **Remover de Recentes** altera só o registro; a pasta fica intacta.
- **Renomear** muda o título sem alterar ID e pasta. Mudar pasta/ID é opção avançada separada: valida o novo ID, recusa conflitos e desfaz o rename se a gravação falhar.
- **Duplicar** cria novo ID, revisão 1 e histórico com a origem; mídias continuam referenciadas pelo hash, sem copiar objetos.
- **Excluir** mostra nome, ID e caminho exatos, exige digitar o ID e move a pasta para a lixeira do sistema (`gio trash`), com “Desfazer”. Sem lixeira, oferece backup e exige digitar `EXCLUIR <id>` antes da exclusão permanente. Exclusão e mudança de ID ficam bloqueadas durante escrita, exportação ou render; o render pode ser cancelado no próprio diálogo.

O [editor de roteiro](docs/ROTEIRO.md) organiza capítulos livres com blocos adicionáveis e reordenáveis de narração, cena/som original e direção visual. Só a fala dos blocos de narração é lida pela voz; títulos e fontes ficam fora. É possível mover blocos entre capítulos e desfazer alterações. Packaging mantém títulos A/B, descrição, tags e thumbnails. A timeline usa camadas genéricas, keyframes, undo/redo e layouts próprios para 16:9 e 9:16. SRT pode ser importado no editor; componentes TSX/Remotion permitidos aparecem como camadas configuráveis e são renderizados em processo isolado. Preview e render compartilham o mesmo plano. A aba **Fila de processamento** reúne render, transcrição, voz de IA e montagem de áudio de todos os projetos: um trabalho por vez, na ordem de envio. Ela mostra o histórico e permite cancelar individualmente, cancelar todos ou limpar só os registros encerrados, preservando a fila ativa e os arquivos. Edição/Revisão mostra somente o render atual ou o último, com um botão para abrir a fila. Os presets respeitam a proporção do projeto.

## CLI e MCP

**Produzir com um agente de IA:** o MCP deixa o Claude operar o app real — escrever, narrar (gravação própria ou voz clonada), montar, gerar thumbnails A/B, renderizar e entregar, esperando sua aprovação a cada etapa ou em modo autônomo. Configuração e ferramentas: [docs/MCP.md](docs/MCP.md).

```bash
CONTENTLAB_DATA_DIR=/caminho/projetos npm run contentlab -- project.inspect project_id
CONTENTLAB_DATA_DIR=/caminho/projetos npm run contentlab -- project.run operacao.json
npm run mcp
```

Operações aceitam `dryRun`, `operationId` idempotente e revisão-base. O MCP usa `stdio`; configure o cliente para executar `node /caminho/ContentLab/src/adapters/mcp-server.js` e, se necessário, `CONTENTLAB_DATA_DIR`.

O modo autônomo usa a mesma operação `workflow.run` pela interface, CLI e MCP. Cada execução persiste um job compacto com etapa, entradas, saídas, revisão-base e log. Ele nunca aprova nem publica sozinho: para quando faltam artefatos e sempre exige decisão humana para direitos de mídia, consentimento de voz, custo de render e aprovação. Conflitos retornam `REVISION_CONFLICT` com as revisões para recarregar e comparar sem sobrescrever trabalho externo.

## Posts (carrossel, divulgação, quiz e enquete)

Posts não são vídeos nem dependem de um projeto de vídeo: têm a própria aba **Posts**, na barra lateral ao lado de Projetos. Ali você cria um post (carrossel, divulgação de vídeo, quiz ou enquete), preenche cards, pergunta e respostas, legenda e hashtags, importa as imagens (do computador, pelo navegador ou de um projeto), usa **Gerar post** e confere as prévias 1080×1080; dá para abrir a pasta e copiar a legenda. Cada post fica em `<dados>/posts/<id>/` (`post.json`, `midias/`, `output/`). O MCP tem `post_list`, `post_media_import` e `post_generate` (com `path` opcional para vincular um projeto de vídeo, só para a thumbnail da divulgação e o personagem). Só gera arquivos; a publicação é manual. Detalhes e exemplos em `docs/POSTS.md`; os cards aparecem na aba Documentação.

## Pacotes

`.contentlab` é um ZIP versionado com manifesto, deduplicação SHA-256 e verificação de integridade. ZIP padrão é a alternativa interoperável. Veja [formato e extração segura](docs/FORMATO_CONTENTLAB.md).

```bash
npm run contentlab -- package.export pedido-exportacao.json
npm run contentlab -- package.inspect projeto.contentlab
npm run contentlab -- package.restore pedido-restauracao.json
```

## Segurança e privacidade

Modelo de ameaças, retenção e licenças: [docs/SEGURANCA_E_PRIVACIDADE.md](docs/SEGURANCA_E_PRIVACIDADE.md).

Tudo funciona localmente. A aplicação só publica em redes sociais com aprovação explícita e não exige hospedagem ou API paga. URLs e mídias dependem dos direitos do usuário. Clonagem de voz exige consentimento registrado. Componentes TSX passam por validação e devem renderizar em processo isolado.

## Documentação de uso

- [Produção com IA pelo MCP](docs/MCP.md)
- [Roteiro em capítulos e blocos](docs/ROTEIRO.md)
- [Mídia e transcrição](docs/MIDIA_E_TRANSCRICAO.md)
- [Narração e voz](docs/NARRACAO_E_VOZ.md)
- [Troca de rosto com motor próprio local](docs/TROCA_DE_ROSTO.md)
- [Motion e composição](docs/MOTION.md)
- [Posts 1:1: carrossel, divulgação, quiz e enquete](docs/POSTS.md)
- [Timeline e componentes](docs/TIMELINE_E_COMPONENTES.md)
- [Preview e render](docs/RENDER_E_PREVIEW.md)

## Solução de problemas

- `FFmpeg não disponível`: instale FFmpeg/FFprobe e execute `npm run doctor`.
- Transcrição/voz indisponível: abra “Dependências” ou rode `npm run doctor -- --text`; edição e render continuam funcionando.
- Download falhou: “Tentar novamente” retoma do ponto salvo; checksum incorreto descarta o arquivo e recomeça. Pouco espaço é avisado antes de baixar.
- Compilação do whisper.cpp falhou: instale `git`, `cmake` e um compilador C++ (o assistente mostra o comando) e tente de novo.
- Conflito de revisão: reinspecione o projeto e refaça o dry-run sobre a revisão atual.
- “Projeto em uso por outro processo”: outra janela, a CLI ou o MCP está gravando; aguarde. Se o processo já terminou, a trava é recuperada automaticamente.
- Pacote recusado: não force extração; confira manifesto, hash, caminho e se o destino já contém arquivos.
- Render interrompido: reinicie a fila; jobs que estavam executando voltam para `queued`.
- `Servidor local indisponível`: inicie com `npm run dev` (desenvolvimento) ou `npm start` (compilado), em vez de abrir o HTML diretamente.
- Seletor não abre: confirme que a sessão é gráfica e que `zenity` está instalado.
- Projeto não aparece em Recentes: abra novamente a pasta. Cartão com “Pasta não encontrada”: a pasta foi movida ou apagada; abra-a no novo local e remova a entrada antiga.
- “Restaurar” falhou: o item já saiu da lixeira ou existe outra pasta no local original; mova-a e tente de novo.

### Janela desktop e operação sem interface

No checkout atual, `npm run app` abre uma WebView nativa no endereço de loopback do servidor. O Windows usa WebView2. No Linux x64, o binário da janela requer glibc 2.39 ou posterior, WebKitGTK 4.1 e sessão gráfica. Use `npm run app -- --no-browser` para operar só pelo MCP ou pela API. Fechar a janela permite que a fila continue. O botão Desligar encerra o servidor. A composição Remotion continua usando seu próprio Chromium headless.
