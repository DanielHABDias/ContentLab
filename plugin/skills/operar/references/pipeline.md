# Produção encadeada: sincronizar sem estimar

Use `pipeline_start` depois de preparar o projeto, aprovar as primeiras etapas e registrar cena autoral com `scene_register` (opcional). Escolha narrador em `project_flow_set`. Para dez vídeos semanais, crie dez projetos, grave título/tags/thumbnail, roteiro com pequenos blocos de fala, direitos e código de cada um. Registre as cenas autorais, envie um pipeline_start por projeto na sequência desejada e encerre. O app gera os takes um a um; blocos de fala longos são subdivididos em trechos de até cerca de 360 caracteres (frases primeiro), reunidos em WAV e só então transcritos. O idioma do pipeline vale para a síntese e o Whisper daquele projeto, sem trocar a preferência global. Cada cadeia libera o slot após concluir ou parar para revisão; a próxima começa sem IA esperar. Ative desligamento ao terminar a fila apenas se o usuário pedir, pela ferramenta queue_shutdown.

O projeto guarda roteiro; o plano aponta para as palavras faladas. Não é necessário gerar áudio antes de planejar a edição.

- `path`, `baseRevision` atual, `narrationSource` (generate ou assembled), `language` (pt/en), `profileId` escolhido e os campos específicos exigidos pelo motor conforme `voice_options` e o schema vigente, com as confirmações reais aplicáveis. Para voz gravada, monte antes e use assembled.
- `plan` é o mesmo contrato de motion, mas valores de tempo aceitam marcadores:
  - tempo absoluto: `{"$time":{"phrase":"um novo começo","edge":"start"}}`;
  - se repetida, indique `occurrence:2` (segunda ocorrência no roteiro, contando a partir de 1); use frase mais específica quando possível;
  - início/fim do áudio medido: `{"$time":{"audio":"end","offsetSeconds":0.4}}`;
  - tempo relativo ao beat (ex. SFX/entrada de camada): inclua `"relativeToBeat":true` no objeto externo; para campos normalizados 0–1, como de/ate de camadas, use fractionOfBeat:true em vez disso;
  - duração: `{"$duration":{"from":{"phrase":"uma frase"},"to":{"audio":"end","offsetSeconds":0.4}}}`.
- A mesma sintaxe funciona em props, SFX, extras, segmentos de música e em `authoredScenes` para duração/props de cena TSX. Declare cada cena registrada com `alias`, `componentId`, `durationSeconds`, `props`; em qualquer referência do plano use `scene:alias`, convertida para mídia real depois de renderizar a cena.
- `music:null` se não houver áudio autorizado; caso contrário use mídia autorizada já importada. A narração deve cobrir o plano, com beats contíguos do início do áudio até pelo menos seu fim. Não misture pausas de inserção ou substituição da voz com este primeiro fluxo ancorado; use edição em segundos nesses casos.
- Exemplo de um beat (substitua o conteúdo e o texto pelo roteiro real):

```json
{"beats":[{"id":"a","scene":"titulo","props":{"texto":"Começo"},"at":{"$time":{"audio":"start"}},"duration":{"$duration":{"from":{"audio":"start"},"to":{"audio":"end","offsetSeconds":0.4}}}}],"narration":true,"music":null}
```

O texto reconhecido é alinhado literalmente (acentos/pontuação ignorados). Palavra ausente ou número de ocorrências diferente do roteiro: **revisão**, nunca adivinhar. O WAV e a transcrição ficam no projeto. Leia `narration_transcript`, ajuste o plano/roteiro conforme o áudio real, e reenvie com `narrationSource:"assembled"` e revisão atual quando for apropriado (preserve os parâmetros e confirmações válidos da versão). Para continuar após uma revisão de etapa, aprove explicitamente a etapa no app/chat e reenvie com assembled (sem gerar nova voz); pode usar `stopAfter:"alignment"|"edit"` para conferir antes de render. Use `render_start` e `deliverable_build` normalmente se editar manualmente depois.

A fila é do app local: desconectar o MCP não interrompe; fechar/reiniciar o app marca a cadeia interrompida (retome dos artefatos preservados; não reinicia síntese automaticamente). Job pai mantém um slot global ocupado até conclusão, revisão, falha ou cancelamento. Em revisão, a aprovação humana nunca é substituída; em autônomo, só etapas sem pausa configurada e com dependências aprovadas. Direitos pendentes permanecem pendentes; processamento não significa autorização de publicação.

`job_status` mostra etapa, childJobId, checkpoints, erro ou entrega final. O cliente que suporta recursos MCP pode assinar `contentlab://pipeline/jobs` e receber aviso de recurso alterado para releitura. Isso não obriga Claude/GPT a despertar. A cadeia não depende desse aviso para avançar.


## Prancha antes do render final

Em review (ou pausa edit), `job_status.result.nextAction:"review", stage:"edit"` pode trazer `board`. Mostre PNGs reais com `motion_preview_get({path,boardId,page:1})`, demais páginas ou `number:2` para o quadro 2. A pessoa pede mudanças pelo número, e o editor muda fonte/props/mídia/plano, não o PNG. Regere a prancha atual antes de aprovar; nunca use um boardId antigo. Após OK explícito, `motion_preview_approve({path,boardId,userApproved:true})`. Se `checkpoint:"authored-board"`, são ainda quadros locais das fontes TSX, anteriores aos MP4s delas: reenvie o mesmo pipeline com assembled/revisão atual; o motor confere a prancha composta e conserva o OK só no caso estrito de fonte sem sobreposições, enquadramento alterado ou transições, mesmos tempos e equivalência visual verificada; caso contrário, reabre aprovação da composição. Fontes com dependência de outra cena em vídeo exigem sua mídia antes da prancha completa. Para board composto aprovado, use `stage_approve` da edição e `render_start`, depois a entrega usual; não gere a voz de novo. Autonomous sem pausa edit não pede aprovação da prancha.
