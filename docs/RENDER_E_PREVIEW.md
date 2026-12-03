# Preview, render e jobs

A timeline é compilada para `contentlab-render-plan-v1`. Preview e render consomem esse mesmo plano: canvas, duração, camadas, fontes, caixas e keyframes têm uma única interpretação. O preview amostra o estado em qualquer frame; o render usa adaptadores locais.

O adaptador FFmpeg produz H.264/AAC, normaliza áudio a -16 LUFS, valida dimensões, streams e duração com ffprobe e reaproveita resultados pelo fingerprint do plano. Camadas TSX são pré-renderizadas pelo adaptador Remotion como sequência PNG com alfa em processo isolado e entram no mesmo grafo FFmpeg, preservando transparência, geometria, duração e cache do `RenderPlan`.

## Fila de processamento

Render, transcrição, criação de voz de IA, montagem de WAV e importações de todos os projetos compartilham uma fila FIFO. Apenas um trabalho executa por vez; enviar quatro vídeos mantém três aguardando enquanto o primeiro processa. Cancelar o trabalho atual aguarda o encerramento efetivo antes de liberar o próximo.

A aba **Fila de processamento** mostra os trabalhos ativos, as posições de espera e o histórico com concluídos, falhos e cancelados. Há cancelamento individual e **Cancelar todos** (inclui os aguardando). **Limpar histórico** remove somente registros encerrados; mantém os ativos, os aguardando, os arquivos gerados e o último resultado de cada projeto. Na Edição/Revisão, o painel exibe só o render atual ou o último, com **Ver fila de processamento**.

O histórico é persistido localmente. Renders interrompidos voltam de `running` para `queued` após reinício. Outros trabalhos interrompidos ficam marcados no histórico para novo envio pelo projeto. Saídas parciais de render são removidas; um render só termina como concluído após inspeção.

O agente envia o render à fila, avisa e encerra a resposta. A pessoa volta ao chat para retomar; não há acompanhamento automático de porcentagens.

A interface oferece presets Full HD e HD calculados a partir da proporção do projeto e recusa preset de outra proporção. Em projetos longos com muitas camadas, o mesmo grafo é processado em segmentos de 60 segundos e concatenado sem recodificação adicional; o resultado completo passa novamente pela inspeção.

## Prévias por cena (motion)

Em Edição, **Prévias por cena** enfileira um job de revisão (ou apenas o beat escolhido). Usa intervalos de frames da composição global, sem recalcular a timeline ou normalizar o áudio por cena. O bundle é compartilhado no job; cenas são processadas sequencialmente para respeitar o orçamento da fila. Cada MP4 concluído é publicado separadamente e aparece no player da cena; falha isolada não impede as demais. O manifesto local de saída separa revisão e estado; após editar, prévias antigas não são marcadas como atuais. Cancelamento usa a fila existente. API POST `/api/v1/production/scene-preview` e MCP `motion_scene_preview`, com `path`, `baseRevision` e `beatIds` opcionais. Ainda não é cache incremental de render final: o vídeo final mantém o fluxo integral até validar a equivalência das fronteiras e do mix.

### Render incremental (ligado por padrão)

`CONTENTLAB_INCREMENTAL_MOTION=0` volta ao render contínuo único. Por padrão, o render: a mesma composição global é renderizada em intervalos contíguos mudos, cacheados por conteúdo, range, props, contexto global e hash do kit/arquivos staged. Trilha, SFX, volume da voz e duração total ficam fora da chave, porque o vídeo do intervalo é mudo; trocar a trilha reaproveita todos os intervalos. A narração e as palavras continuam na chave, porque legenda e ondas leem esses dados; o áudio é gerado uma vez no tempo global, concatenam-se os vídeos e aplica-se o mix e a normalização final. Cache só é publicado após inspeção de frames/dimensões; falha de um intervalo não cancela os demais, mas bloqueia montagem. Repetir tenta somente os intervalos sem cache válido. O cache é conservador: alteração de mídia compartilhada ou configuração global invalida todos; vizinhos podem invalidar juntos. Um job pai mantém processamento sequencial, sem multiplicar workers Remotion. **Não habilitar em produção antes de comparar render integral e incremental no computador alvo**, inclusive cenas 3D, pausas, áudio original, legendas, frames nas fronteiras, cancelamento e tempo/uso de memória. Desligar a variável retorna ao fluxo integral. Cache de disco precisa de política de limpeza antes de uso contínuo. Referências: [renderMedia](https://www.remotion.dev/docs/renderer/render-media) e [exportação de áudio](https://www.remotion.dev/docs/audio/exporting).

## Prévias por cena e cache

- Cada prévia guarda uma chave do conteúdo da cena (cena, legenda, mídias, kit). Mudar uma cena refaz só ela; as iguais são reaproveitadas entre revisões.
- Se a cena já está no cache do render final (mesmo intervalo, tamanho cheio), a prévia sai de uma redução desse vídeo, sem abrir o Chromium. Essas prévias ficam sem áudio. Prévias renderizadas à parte levam narração e trilha.
