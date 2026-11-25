# Troca de rosto local

A aba **Troca de rosto** é uma ferramenta independente dos projetos. Selecione uma instalação local do FaceFusion **3.9.2**, uma foto com um rosto e um vídeo. Confirme a autorização de uso das pessoas e das mídias, escolha o destino e envie à fila. O arquivo padrão recebe nome único; você pode informar outro nome `.mp4`. A pasta inicial é Downloads do sistema (incluindo `XDG_DOWNLOAD_DIR` no Linux), alterável e persistida na própria aba. A pasta precisa existir e permitir escrita.

**Fila de processamento** e a própria aba mostram os jobs `face.swap`, progresso da etapa, falha, cancelamento e resultado. Há um único slot FIFO, compartilhado com os demais trabalhos. Jobs de troca de rosto não são associados a um projeto e não exibem “Abrir projeto”. “Mostrar arquivo” abre a pasta de saída, sem reproduzir o vídeo. Limpar histórico preserva os vídeos. Ao fechar o app, jobs ativos são cancelados; após interrupção abrupta, a fila persistida marca o job como interrompido, sem repetir automaticamente uma operação sobre rostos.

## Requisitos e isolamento

- Linux com **bubblewrap** (`/usr/bin/bwrap`) e namespaces de usuário/rede/PID permitidos pelo sistema. A integração falha sem isolamento; não há fallback que execute com rede. Outros sistemas precisam de um adaptador equivalente antes de serem habilitados.
- FaceFusion 3.9.2 instalado separadamente, com Python 3.10+ em `.venv/bin/python`, dependências compatíveis do FaceFusion/ONNX Runtime e FFmpeg/FFprobe no PATH. Não exige Conda pelo adaptador. O Content Lab não instala nem inicia a UI web do FaceFusion.
- Modelos e hashes correspondentes já disponíveis na instalação externa. O app não baixa modelos nem dependências. Preparação e aceitação das licenças são etapas explícitas fora desta integração.
- Espaço para temporários, frames, vídeo final e jobs internos. O temporário privado é criado na pasta de destino para permitir publicação atômica no mesmo sistema de arquivos.

O adaptador invoca apenas o launcher original do Content Lab, que importa o pacote externo e chama `core.cli()` em modo `headless-run`. Não altera código nem configuração do checkout externo; o runtime pode criar caches próprios na instalação. Usa ini vazio por job para não herdar opções locais arbitrárias, preserva as verificações de integridade e conteúdo do FaceFusion e bloqueia suas rotas de download. Desativa a telemetria do ONNX Runtime antes de criar sessões e a análise do Gradio por ambiente. Bubblewrap isola rede e processos; não oferece isolamento completo do filesystem (a instalação precisa acessar bibliotecas, GPU e arquivos locais). Não use uma instalação externa não confiável.

O perfil inicial usa `hyperswap_1a_256`/`256x256`, seleção de um rosto (o maior por quadro), H.264 `libx264`, qualidade 80, preset `veryfast` e 1–4 threads conforme CPUs lógicas. Mantém resolução/FPS e política de áudio do pipeline do FaceFusion. Não inclui upscale ou face enhancer. O runtime escolhe CUDA, CoreML, DirectML ou ROCm quando anunciado; a execução desta versão é habilitada somente no Linux, onde CUDA/ROCm podem estar disponíveis. Sem acelerador anunciado, usa CPU. Se a primeira execução acelerada falhar, tenta CPU uma vez. A disponibilidade anunciada pelo ONNX Runtime não garante que driver e hardware funcionem; o fallback é registrado na fase do job. Não há promessa de velocidade, identidade perfeita ou qualidade universal. Com várias pessoas, o maior rosto pode mudar entre quadros.

O progresso percentual vem das etapas emitidas pelo FaceFusion, podendo reiniciar entre etapas e no fallback; quando não há percentual, a UI mostra a fase sem inventar uma estimativa global. Cancelamento encerra o grupo de processos, com SIGKILL após 2 s se necessário. A saída só é publicada após retorno de sucesso, existência de arquivo regular não vazio e FFprobe confirmar vídeo com duração positiva. O hard link de publicação recusa destinos existentes, inclusive arquivos criados durante a execução. Falha e cancelamento removem o temporário; uma queda abrupta pode deixar uma pasta `.contentlab-face-*` que precisa de limpeza manual após conferir que nenhum trabalho a usa. Filesystems sem hard links falham preservando os arquivos existentes.

## Licenças: aplicativo e modelos são distintos

Referência consultada: checkout local `../FaceFusion`, versão declarada 3.9.2. `LICENSE.md` contém apenas a declaração **OpenRAIL-AS**, copyright 2026 Henry Ruhs; não contém o texto completo dos termos. `facefusion/metadata.py` repete a licença. Essa declaração não comprova permissão irrestrita ou compatibilidade para redistribuir componentes. Por isso, esta integração é um adaptador de instalação local externa, sem copiar código, pesos, assets ou textos do FaceFusion para o Content Lab. Consulte os termos completos do fornecedor antes de distribuir ou usar a instalação.

Os metadados dos modelos em `facefusion/*.py` e `facefusion/processors/modules/face_swapper/core.py` declaram licenças próprias. No perfil atual:

- **HyperSwap 1a 256**: ResearchRAIL.
- **Reconhecimento facial**: há modelo declarado Non-Commercial; ele participa do pipeline mesmo quando o modelo de troca tem outros termos.
- Detector, landmarker, classificador, máscaras e analisador de conteúdo possuem outros termos (incluindo MIT, Apache-2.0, GPL-3.0, CC-BY-4.0 e restrições conforme o modelo).

É necessário conferir os modelos efetivamente carregados e suas fontes, termos de uso e eventual atribuição. A licença do aplicativo não substitui a licença dos pesos. Esta integração não concede autorização para uso comercial dos modelos e não desativa verificações de conteúdo. Links de referência: [FaceFusion](https://github.com/facefusion/facefusion), [licença declarada](https://github.com/facefusion/facefusion/blob/3.9.2/LICENSE.md).

## Contrato local

A UI usa a API existente, protegida contra origens externas:

- `GET /api/v1/face-swap`: configuração, localização estática da instalação e problemas detectados, sem iniciar Python.
- `POST /api/v1/face-swap/configure`: `installation` e/ou `outputDirectory`; valida antes de persistir em `<data>/face-swap/settings.json`.
- `POST /api/v1/face-swap/start`: `source`, `target`, `authorized: true`, `filename` opcional e `outputDirectory` opcional; retorna job da fila existente.
- `POST /api/v1/face-swap/reveal`: `jobId` concluído desta ferramenta.
- Consulta/cancelamento/limpeza pelos endpoints existentes `/queue`, `/queue/cancel`, `/queue/cancel-all` e `/queue/clear`.

Caminhos devem ser absolutos e locais; URLs, compartilhamentos `//`, nomes de saída com travessia e caracteres de controle são recusados. A mídia não é enviada ao navegador nem a um serviço externo para processar. Os resultados e caminhos de saída persistem no histórico local da fila; o payload com caminhos de entrada não é persistido pelo JobQueue.

## Validação e limite conhecido

Testes de UI partem de `App`, abrem a aba na sidebar, passam pelo contrato do diálogo nativo, confirmam autorização e enviam à fila. Testes HTTP usam o servidor real com adaptador/probe simulados; testes do processo usam um subprocesso Node fixture; testes do launcher Python usam módulos fictícios, incluindo falha de GPU, tentativa CPU, bloqueio de download e telemetria desativada. Cobrem FIFO, cancelamento, erros, saída, corrida de sobrescrita e limpeza. Nenhum desses testes importa ONNX Runtime ou FaceFusion reais, usa pesos, abre mídia pessoal ou contata serviços externos.

A abertura real anterior da instalação foi bloqueada por uma conexão externa inesperada reportada como telemetria Microsoft, sem processo ou payload confirmados. Essa operação **não foi repetida**. A execução real do FaceFusion, disponibilidade real dos aceleradores, comportamento do isolamento neste desktop, preservação de áudio e qualidade/sincronismo visual **não estão validados**.

Um teste real posterior precisa de autorização específica: usar somente foto/vídeo de teste autorizados, modelos previamente preparados e licenciados, confirmar bubblewrap sem rede, executar um job curto pelo botão da aba, testar cancelamento e fallback CPU, verificar áudio, duração, rosto e sincronismo no resultado e registrar qualquer tentativa de conexão. Não remover o isolamento para contornar uma falha e não habilitar downloads ou telemetria.

Para repetir a validação simulada: `npm test -- src/face-swap src/ui/FaceSwapScreen.test.jsx src/ui/QueueScreen.test.jsx src/server/http-server.test.js src/server/work-scheduler.test.js src/server/native-dialog.test.js src/ui/App.test.jsx`. Compile a UI com `npm run build`.
