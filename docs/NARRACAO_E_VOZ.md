# Narração, voz e áudio

## Gravar, pausar e editar pela onda

Em **Eu gravo**, permita o microfone e use **Gravar**, **Pausar gravação**, **Retomar gravação** e **Parar e salvar**. Pausar mantém o mesmo take e não inclui o intervalo parado. A limpeza DeepFilterNet3 roda DURANTE a captura, em AudioWorklet/WASM a 48 kHz, inteiramente no navegador e sem microfone virtual. Os pesos e o motor vêm no build; não existe download em CDN ao gravar. A limpeza, o eco e o ganho automático do navegador ficam desativados, sem dois supressores em série. O monitor mede os picos de entrada e avisa ao saturar; procure picos entre −18 e −6 dBFS. Ajuste ganho no microfone: saturação na aquisição não pode ser recuperada por software. Pausar/parar silencia a entrada e drena 150 ms para preservar o atraso do filtro (40,67 ms medidos), incluindo o fim da fala. Ao salvar, o editor do take abre; também é possível abri-lo pelo botão **Editar** de qualquer take gravado ou importado. Se o envio falhar, mantenha a aba aberta e use **Tentar salvar gravação**: o áudio capturado continua disponível nela.

No editor, arraste sobre a onda para selecionar um trecho. **Excluir seleção** remove o erro e junta as partes restantes; **Manter seleção** conserva só o trecho escolhido. Amplie com Zoom e use a roda do mouse sobre a onda para navegar para os lados, sem barra de rolagem visível. É possível desfazer/refazer e restaurar o original antes de salvar. A seleção é apenas visual: Salvar guarda os cortes já aplicados, mesmo com outro trecho selecionado, sem exigir limpar a seleção. **Cancelar** descarta os ajustes. Os cortes são intervalos do arquivo original, preservado no disco; o preview, a montagem e a transcrição da narração final usam somente os intervalos mantidos. Alterar um take usado numa montagem marca essa montagem como desatualizada e exige montar/transcrever novamente.

Ao clicar em **Montar narração final** ou **Montar de novo**, o botão mostra **Iniciando montagem…** imediatamente e impede cliques repetidos. Depois, mostra **Montando narração…** e a fase atual junto ao botão, até terminar também a transcrição. Uma falha ao iniciar libera o botão e mostra um aviso para tentar novamente.

Os players de áudio em narração, previews, mídias e Minha voz mostram ondas calculadas a partir do arquivo, com posição, volume e velocidade. As ondas de arquivos longos são calculadas em fluxo no servidor local; uma falha nelas não bloqueia a reprodução.

A captura usa WAV float de 32 bits, sem Opus/AAC. O envio contém dois canais de transporte (bruto e limpo), separados pelo servidor em dois WAVs mono: original bruto float e take limpo float, ambos 48 kHz. A entrada bruta pode ser ouvida pelo interruptor **Bruto** no player. Cortes, análise e passos intermediários trabalham em float; a montagem usa WAV float, sem normalização ou limitador; o ganho só muda se você ajustar o volume manualmente. Importados mantêm seus originais no formato recebido. A gravação tem limite de 45 min por take, abaixo do limite de envio de 2 GB; ao atingir o limite, o gravador para e salva. A captura não reproduz o microfone nas caixas.

O botão Gravar só libera quando o motor inicializa. Falha de modelo, indisponibilidade de AudioWorklet, permissão negada, sobrecarga e desconexão são mostradas; não há fallback silencioso para áudio bruto. Em falha durante um take, salve o trecho recebido; a entrada bruta fica preservada. Navegação/fechamento da aba antes de salvar continua descartando a captura em memória. A validação e os limites da escolha do motor estão em [QA_VOZ_TEMPO_REAL.md](QA_VOZ_TEMPO_REAL.md).

## Instalação básica da narração

No arranque normal (app, start, dev, servidor CLI), o Content Lab prepara os recursos de narração faltantes: DeepFilterNet nativo para áudios importados, Whisper large-v3 completo com Silero VAD e o motor/perfil de execução de voz selecionado nas configurações. Usa o catálogo fixado e as verificações de integridade existentes; progresso, pausa, retomada e falhas aparecem em Dependências. Itens prontos são reaproveitados, inclusive offline. O motor de gravação já acompanha npm/build/pacote Linux. FFmpeg/FFprobe e requisitos de compilação/Python continuam vindo do sistema, com erro e instrução quando ausentes; o app não executa sudo. Modelos de troca de rosto mantêm sua escolha opcional própria. O ambiente de QA usa CONTENTLAB_SKIP_NARRATION_SETUP=1 para não baixar pesos reais nos testes.

## Ler durante a gravação

Em **Narração → Eu gravo**, clique em **Abrir roteiro em outra aba**, disponível no roteiro e ao lado dos controles de gravação. O atalho fica separado dos controles de captura. Mova a aba para a segunda tela e mantenha a gravação na aba principal; o botão Parar e salvar fica na faixa inferior do gravador. A aba de leitura exibe somente falas, separadas por capítulos com títulos de orientação, com ajuste de tamanho do texto e atalhos de capítulos. Abrir ou fechar essa aba não interrompe o microfone da aba principal. Se editar o roteiro, clique em **Atualizar roteiro** na aba de leitura; o texto não muda automaticamente durante a fala.


Tudo fica em `<projeto>/narration/` (`src/audio/narration-service.js` + `src/server/narration-operations.js`), pela mesma API usada pela interface:

- **Takes**: gravação pelo microfone (só depois do clique em “Permitir microfone”; captura sem cancelamento de eco/ruído do navegador) ou importação de áudio/vídeo. Cada take guarda o original como veio (`takes/<id>/original.*`) e um WAV de trabalho PCM 48 kHz mono (`take.wav`).
- **Montagem não destrutiva**: renomear, cortar (início/fim gravados no manifesto, aplicados com `atrim` só na montagem), reordenar e excluir. `narration.json` tem revisão otimista (`NARRATION_CONFLICT` → HTTP 409).
- **Montagem**: junta os takes salvos na ordem da lista e respeita os cortes manuais, sem limpeza adicional. Quando há um ritmo escolhido, corta as pausas e o silêncio das pontas onde a ausência de fala coincide com silêncio confirmado (−42 dBFS, pelo menos 120 ms). Preserva as margens de fala, mas as emendas são cortes secos, sem fades. **Sem cortes** desativa os cortes automáticos. **100%** mantém o ganho; outros percentuais aplicam somente o volume manual, sem compressão, equalização ou normalização.
- **Preview A/B**: os primeiros 20 s sem e com tratamento, ambos medidos.
- **Medição**: `measureAudio` informa duração, codec, taxa, canais, loudness integrado e pico verdadeiro (`ebur128`) e se o arquivo é WAV 48 kHz mono.
- **Montar narração**: job com progresso e cancelamento; a saída precisa ser WAV 48 kHz mono, fica medida no manifesto e entra no catálogo do projeto como mídia de áudio (direitos: própria). Excluir um take usado marca a montagem como desatualizada.

## Perfil e consentimento

Perfis ficam fora dos projetos, em `<dados>/voices/<id>/` (permissão 0700/0600), e são criados a partir de um take: o assistente pede nome, titular, o texto exato lido e a marcação explícita de consentimento. O servidor recusa sem consentimento (`CONSENT_REQUIRED`), sem texto (`REFERENCE_TEXT_REQUIRED`) ou com amostra fora de 3–60 s ou silenciosa; a data do consentimento é gravada pelo servidor. Recomenda-se amostra limpa de 10–30 s, uma pessoa, sem música/reverberação e fala natural em PT-BR.

**Excluir perfil** primeiro mostra o relatório (projetos dos Recentes afetados, takes gerados, bytes e montagens que os usam) e só apaga com confirmação: remove a amostra, os takes gerados com esse perfil, a montagem que os usava e a mídia correspondente no catálogo. Projetos fora dos Recentes não são varridos.

## Transcrição e gravação por capítulo

Na opção **Eu gravo**, o roteiro de leitura é agrupado por capítulos e contém somente o texto dos blocos de narração. Os títulos são orientação, identificados como não narrados; cenas, direção e fontes não aparecem na leitura. A voz clonada usa exatamente os mesmos blocos narráveis.

Montar os takes não inicia a transcrição. Com o WAV final montado, o botão **Gerar transcrição palavra por palavra** fica liberado e transcreve com Whisper `large-v3` completo em português, mostrando fase, porcentagem, tempo decorrido e estimativa. Quem quiser tratar o áudio fora antes usa **Abrir pasta**, importa e monta a versão nova e só então transcreve. O job só conclui depois de salvar os tempos de início/fim de cada palavra; falha preserva o áudio e bloqueia a passagem à edição até retomar a transcrição. A interface mostra o estado e permite tentar novamente. Pelo MCP, `narration_transcript` fornece as palavras e tempos paginados para orientar cortes, mídia e legendas.

## Geração por cena

O [roteiro em capítulos e blocos](ROTEIRO.md) vira um take por bloco `narration`, na ordem dos capítulos e blocos. Só `text` é enviado à voz: títulos de capítulo/bloco, `scene` (cena/som original), `direction` e fontes nunca são narrados. IDs estáveis preservam o cache ao mover ou renomear. Projetos antigos continuam usando os parágrafos de Abertura, Desenvolvimento e Payoff até a primeira edição em blocos. `voice.generate` exige `voice.synthetic` (OmniVoice BF16/FP32 instalado e opt-in privado), roda uma geração por vez no computador (`VOICE_BUSY`), cena a cena, com fase, estimativa pela velocidade medida e cancelamento. Cada take gerado guarda `sceneId`, `profileId` e uma chave SHA-256 de modelo + perfil + amostra + texto de referência + texto da cena: gerar de novo reaproveita as cenas iguais e só refaz as que mudaram; takes cujo texto mudou aparecem como desatualizados.

## Motor sintético único

[OmniVoice GGUF BF16/FP32 nativo](OMNIVOICE.md) é destinado somente a testes privados não comerciais. Usa referência autorizada com transcrição exata ou preset Portuguese Explainer, sem serviço separado. Reserva inicial de 6 GB livres em BF16 ou 8 GB em FP32, preflight e fila; não impõe teto rígido. O áudio original é preservado.

## “Minha voz”: gravar o perfil (fora dos projetos)

A tela **Minha voz**, na barra lateral, é o único lugar onde a voz da pessoa é gravada. Ela não pertence a nenhum projeto: os perfis são do computador e valem para todos.

Em **Minha voz → Falas reutilizáveis → Nova fala**, escolha **Gravar minha voz** para usar o microfone por até 60 segundos, com a redução de ruído da captura. Em **Parar e revisar**, ouça o original, corte trechos na onda ou ajuste o ritmo das pausas e o volume com os mesmos controles da narração. Salve quando estiver bom ou cancele para não guardar nada. Não precisa de um perfil nem do modelo de IA. Em **Gerar com IA**, escolha um perfil e digite o texto (até 400 caracteres); a geração usa a fila de voz. Ouça, baixe o WAV ou use **Usar em projeto** para adicionar uma cópia à mídia, sem substituir a narração. Excluir da biblioteca não remove cópias já usadas.

1. O app mostra um texto de leitura de cerca de 147 palavras, umas 60 s em ritmo de narração. Ele cobre bem os sons do PT-BR e tem perguntas, exclamações e números, para o modelo aprender entonação e não só timbre.
2. O microfone só é pedido quando a pessoa clica em "Começar a gravar". A gravação para sozinha em 58 s, porque o limite da amostra é de 60 s.
3. A amostra vai para uma área temporária global (`<dados>/voices/.staging/<uuid>/amostra.wav`), convertida em WAV e medida. A pessoa ouve antes de criar o perfil e pode gravar de novo; a área temporária é apagada ao criar o perfil ou ao fechar o diálogo.
4. O texto de referência já vem preenchido com o texto lido e pode ser corrigido se alguma palavra mudou. Amostras com menos de 20 s recebem um aviso, porque soam mais robóticas.
5. Criar o perfil exige o nome do titular e o consentimento marcado.

**Ouvir como ficou:** cada perfil tem o botão "Ouvir como ficou", que gera uma frase curta com a própria voz clonada (`voice.check`, `<dados>/voices/<id>/check.wav`) e a mostra logo abaixo da amostra gravada. É a forma de conferir o resultado antes de usar o perfil num vídeo. Em CPU a geração leva minutos; o job mostra a estimativa e pode ser cancelado. Uma geração de voz por vez no computador, seja de cena ou de conferência (`VOICE_BUSY`).

**Vários perfis:** dá para ter quantos perfis quiser (voz calma, voz animada, outra pessoa com autorização por escrito) e escolher qual usar em cada projeto, na etapa Narração.

## Quem narra é escolhido na etapa Narração

`narrationBy` começa `null` ao criar o projeto. Na etapa Narração a pessoa escolhe:

- **Voz de IA (teste experimental)**: com OmniVoice selecionado, o preset Portuguese Explainer está disponível sem gravação. Para clonar, crie um perfil autorizado em Minha voz com trecho de 3–20 s e transcrição exata. No modo manual os recursos de voz sintética ficam indisponíveis.
- **Eu gravo**: a pessoa grava ou importa os takes na própria etapa e a seção de voz clonada some da tela.

O OmniVoice permite voz clonada com consentimento e preset Portuguese Explainer, exclusivamente para testes privados não comerciais.

## Liberar memória para a voz clonada

O painel aparece **somente depois de uma tentativa de geração que encontra falta de memória**, tanto em Narração quanto em Minha voz. Não aparece ao abrir a página nem por causa de tarefas antigas que falharam. A conferência é feita antes de iniciar a geração; uma falta de memória durante o job também abre o painel.

**Tentar de novo** remove o painel imediatamente, confere os recursos atuais e repete a mesma solicitação (perfil e cenas). O painel só volta se a memória continuar insuficiente. Outros erros usam o aviso correspondente. Não há troca automática de modo.

O painel mostra quanto falta e os programas do usuário que mais usam RAM (`src/system/apps.js`, via `ps`, Linux e macOS). Cada programa tem **Fechar** com confirmação: primeiro `SIGTERM`, com espera de até 5 s; se não responder, oferece **Forçar fechamento** (`SIGKILL`, perde o que não foi salvo). Navegadores mostram a alternativa de fechar abas pelo gerenciador de tarefas deles (Shift+Esc). O filtro bloqueia os nomes de processos centrais da sessão gráfica, terminais, Content Lab e Claude Code; nomes internos desconhecidos ainda podem aparecer, pois o agrupamento é pelo nome do processo. API: `/api/v1/system/apps`, `/api/v1/system/close-app`; CLI: `system.apps`, `system.close-app`. O MCP não fecha programas.

## Modos de voz

Gravação manual é o padrão e perfis/takes antigos permanecem. Em Configurações, habilite OmniVoice com confirmação de finalidade privada, escolha idioma e Auto/CPU. O painel de memória permite liberar RAM e tentar novamente, sem trocar pesos.

### Limpeza automática e ruído do ambiente

Em **Minha voz**, a calibração de ambiente grava dez segundos sem fala, separadamente da referência da voz de IA. Regrave a calibração se mudar de microfone, ganho físico ou ruído constante do quarto. O computador não lê o ajuste do botão físico. O perfil é local, não é enviado a serviços externos, e pode ser ouvido ou apagado.

A captura preserva o original. O resultado parte do canal bruto, aplica o perfil compatível quando houver e roda DeepFilterNet3 uma vez. Referências novas preservam o áudio original e selecionam trecho transcrito de 3–20 s; perfis cadastrados não são alterados. Na montagem, os ajustes manuais são ritmo de pausas e volume geral. Uma voz gerada não recebe nova supressão de ruído.

Para migrar um perfil já validado no laboratório local, com o app parado e sem calibração concorrente: `node scripts/import-audio-lab-noise.mjs <pasta .noise-profiles do lab> <raiz de dados do app> <id do perfil>`. O comando verifica o WAV antes de copiar, não apaga a origem e não edita as referências de voz.

A estimativa em andamento pondera o tamanho efetivo dos blocos e o tempo medido de sínteses concluídas; takes reutilizados contam como trabalho concluído sem treinar a taxa. Modelo, semente, etapas, processamento e limites de recursos da narração permanecem independentes da estimativa.
