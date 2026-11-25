# Troca de rosto — motor próprio do Content Lab

A aba usa um motor Python original do Content Lab: detecção YuNet, seleção de identidade SFace, alinhamento em cinco landmarks, ajuste de cor e composição fotográfica com bordas suaves. **Não instala, importa ou executa FaceFusion.** Não usa HyperSwap, ArcFace, seus checkpoints ou código. FaceFusion 3.9.2 foi consultado somente como referência de parâmetros e comportamento.

Este motor transfere pixels da foto, não sintetiza um rosto neural. Expressões, cabelo, perfil, iluminação e oclusões limitam o resultado. Não foi medida equivalência visual com FaceFusion; os valores equivalentes de configuração não demonstram paridade de imagem. Use foto frontal nítida e vídeo com uma pessoa visível no primeiro quadro.

## Uso e prévias

1. Prepare o runtime e os dois modelos descritos abaixo. A aba mostra os caminhos padrão e permite escolher outro Python e outra pasta de modelos em **Configurar motor**.
2. Escolha foto e vídeo pelos diálogos nativos. A foto e um player do vídeo aparecem na aba; o navegador pode não decodificar todos os codecs aceitos pelo FFmpeg. Cancelar o diálogo preserva a escolha anterior.
3. Escolha a pasta (Downloads do sistema por padrão, respeitando `XDG_DOWNLOAD_DIR`) e opcionalmente um nome `.mp4`. Arquivos existentes são preservados.
4. Envie à fila. Não há checkbox nem campo obrigatório de confirmação na API; permanece o aviso curto de uso de mídias e rostos próprios ou autorizados.
5. Acompanhe preparação, composição, codificação e verificação. Ao concluir, o MP4 é reproduzível na própria aba, com controles e seek. “Mostrar arquivo” abre sua pasta.

Os jobs `face.swap` são independentes dos projetos, identificados na mesma fila FIFO de render/transcrição/voz. Cancelamento encerra o grupo de processos e o namespace PID, com SIGKILL após 2 s se necessário. Falha/cancelamento não publica resultado parcial. A saída é publicada com hard link atômico que recusa EEXIST, inclusive numa corrida. Filesystems sem hard links falham preservando o destino. Limpar histórico preserva os arquivos, mas remove a autorização de streaming daquele job pelo app. Uma queda abrupta pode deixar `.contentlab-face-*` na pasta de destino: confira a fila antes de limpar manualmente. Jobs interrompidos não são repetidos automaticamente.

## Runtime independente e instalação explícita

Requisitos testados: Linux, Python 3.12, NumPy 2.5.5, opencv-python-headless 5.1.0.95, FFmpeg/FFprobe com H.264/AAC, ffconcat e bitstream filter `setts`, e `/usr/bin/bwrap` com namespaces de usuário/rede/PID habilitados. Os pacotes estão fixados em `src/face-swap/requirements.txt`. O padrão segue os runtimes Python do Content Lab: `<tools>/venvs/face-swap/bin/python`; modelos ficam separados em `<tools>/models/face-swap/`. A raiz `<tools>` acompanha a configuração de armazenamento do app.

Preparação manual de desenvolvimento, a partir de wheels previamente obtidos e verificados:

```bash
python3 -m venv .tools/venvs/face-swap
.tools/venvs/face-swap/bin/python -m pip install --no-index --find-links /caminho/para/wheels -r src/face-swap/requirements.txt
```

O app não executa pip, baixa pesos ou abre servidores de terceiros. Escolher um Python permite usar um ambiente já preparado. Na inspeção, verifica executável, modelos, hashes e bubblewrap sem iniciar Python; as dependências de importação são confirmadas na execução. O runtime precisa ter NumPy/OpenCV, não FaceFusion. Outros sistemas operacionais exigem uma implementação equivalente de isolamento antes de habilitar execução.

O processo roda dentro de namespace de rede e PID do bubblewrap, com `python -I` (ignorando PYTHONPATH/user site). O motor não importa ONNX Runtime nem bibliotecas de telemetria, não possui download/HTTP e bloqueia sockets Python. A rede também fica inacessível a dependências nativas e subprocessos. Se o isolamento falhar, não existe fallback com rede. Não se trata de sandbox completo do filesystem: bibliotecas, GPU e os arquivos selecionados precisam estar acessíveis; use runtime/modelos confiáveis.

Na validação desta mudança, o runtime foi preparado **offline**, com wheels já existentes no cache local, em `.tools/venvs/face-swap`. Não foi executada a instalação do FaceFusion nem repetida a abertura anteriormente bloqueada.

## Modelos, procedência e termos verificados

Os únicos pesos aceitos são os dois objetos do OpenCV Zoo abaixo. O app verifica SHA-256 e recusa outro conteúdo, incluindo um ponteiro Git LFS no lugar do binário. Não há pesos no repositório nem download automático. Obtenha os binários e os respectivos termos separadamente pelos fornecedores, mantenha LICENSE/NOTICE aplicáveis junto à instalação e coloque-os na pasta de modelos escolhida.

| Arquivo | Função | Licença declarada upstream | SHA-256 |
| --- | --- | --- | --- |
| `face_detection_yunet_2023mar.onnx` | Detecção e cinco landmarks | MIT | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` |
| `face_recognition_sface_2021dec.onnx` | Embedding de referência | Apache-2.0 | `0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79` |

Fontes verificadas em 2026-11-25: [YuNet: modelo e termos](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet), [licença MIT](https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE), [identidade LFS YuNet](https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx); [SFace: modelo](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface), [licença Apache-2.0](https://github.com/opencv/opencv_zoo/blob/main/models/face_recognition_sface/LICENSE), [identidade LFS SFace](https://raw.githubusercontent.com/opencv/opencv_zoo/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx). Esses termos permitem usos comerciais nas condições das respectivas licenças; não substituem direitos sobre pessoas e mídias. Nenhum peso foi redistribuído.

FaceFusion declara OpenRAIL-AS no `LICENSE.md` local (apenas a declaração, sem termos completos). Seu HyperSwap declara ResearchRAIL; o reconhecimento ArcFace do checkout declara Non-Commercial. Não foram escolhidos para este motor. NumPy/OpenCV são dependências externas; preserve seus avisos ao distribuir o runtime. Esta mudança não copia código, modelos, imagens nem assets do FaceFusion.

## Defaults reais da referência e correspondência

Fonte: checkout local FaceFusion **3.9.2**, lido sem executar: `facefusion.ini`, `facefusion/config.py`, `facefusion/program.py`, `facefusion/choices.py`, `facefusion/types.py`, `facefusion/face_selector.py`, `facefusion/ffmpeg.py`, `facefusion/ffmpeg_builder.py`, `facefusion/processors/modules/face_swapper/{core,choices}.py`. O ini encontrado tem valores em branco: `get_*_value` aplica os fallbacks do código. Encoders/providers dependem do runtime disponível; isso não pode ser fixado universalmente a partir do ini.

| Parâmetro | Default efetivo da referência sem overrides | Motor Content Lab |
| --- | --- | --- |
| Processor | `face_swapper` | Composição fotográfica original; sem rede de síntese |
| Swapper / pixel boost / weight | `hyperswap_1a_256`, primeiro tamanho `256x256`, `0.5` | Alinhamento 256 px; sem HyperSwap ou interpolação de embeddings (weight não equivalente) |
| Detector | `yolo_face`, último tamanho permitido `640x640`, score `0.5`, ângulo `0`, margem zero | YuNet em canvas 640×640 com letterbox, score 0.5; modelo/NMS distintos |
| Landmarker | `2dfan4`, score `0.5` | Cinco landmarks do detector, sem refinamento 68 pontos |
| Seleção | `reference`, `large-small`; posição 0, quadro 0; distância `0.3`; filtros de idade/gênero/raça vazios | Maior rosto da foto e do quadro 0; SFace para comparar faces por meia distância cosseno `<0.3`; embeddings/calibração diferentes e sem referências adicionais geradas pelo swapper |
| Máscara | `box`, blur `0.3`, padding `0 0 0 0` | Box suavizado, sem padding; blur 0.3, cálculo e alinhamento próprios. Não usa parser/occluder |
| Vídeo | Qualidade `80`, preset `veryfast`, escala `1.0`; FPS sem override | H.264 `libx264`, CRF 10 (equivalente à conversão de qualidade 80), `veryfast`, escala 1; preserva PTS e duração de cada frame, inclusive VFR |
| Encoder default | Primeiro disponível na ordem dos tipos; normalmente `libx264`. A consulta **somente ao FFmpeg local**, sem FaceFusion, confirmou libx264 | libx264; sem B frames para manter controle explícito da duração do último pacote, diferença de compressão |
| Áudio | Primeiro encoder disponível; ordem começa em `flac`, depois `aac`; qualidade 80 e volume 100. FFmpeg local tem FLAC e AAC, portanto o seletor da referência privilegia FLAC antes de adaptações do container | Copia pacotes AAC sem recodificar; outros codecs viram AAC q=1.6 (equivalente ao parâmetro de qualidade 80), volume inalterado. Divergência para compatibilidade MP4/browser |
| Threads/device | `8`, device `0`, primeiro execution provider disponível; disponibilidade depende de ONNX Runtime/hardware | Até 8 threads limitadas às CPUs lógicas. OpenCV DNN CUDA se build/driver suportarem, senão CPU; falha em detecção/embedding CUDA recria sessões CPU e repete a operação. Sem ROCm/DirectML/TensorRT |
| Workflow/memória | `auto`, `memory`, `strict`; distribuição de 2 frames; temporário PNG/BGR24 | Frame a frame, BGR24; PNGs temporários para preservar timestamps VFR. Maior uso de disco; não replica o scheduler de GPU do FaceFusion |
| Classificação e análise de conteúdo | Módulos próprios do FaceFusion | Não são incorporados. Permanecem aviso de uso autorizado, modelos verificados, arquivos escolhidos explicitamente, isolamento e proteção de saída; não há classificador semântico de conteúdo neste motor |

O primeiro commit tinha escolhido `one`, até 4 threads e libx264 explicitamente. Era um perfil do adaptador, **não uma reprodução dos defaults**. Agora foi removido. Configurações legadas `installation` são ignoradas; a UI/API não solicitam um checkout do FaceFusion.

## FPS, áudio, progresso e limites

O FFprobe lê os timestamps reais dos frames. O FFmpeg decodifica sem reamostragem; os PNGs são codificados com os mesmos PTS (timebase de saída de 1 µs) e duração final explícita. Orientação de exibição e sample aspect ratio são considerados. O áudio mantém seu offset relativo ao início do vídeo. A saída H.264 4:2:0 exige dimensões pares; em vez de redimensionar silenciosamente, o job explica o ajuste necessário. HDR/10-bit passa por BGR24/8-bit e pode perder gama/cor; não há promessa de preservar HDR. Grandes arquivos exigem espaço para PNGs e MP4.

Preparação/verificação usam indicador indeterminado. Processamento mostra frames realmente compostos sobre o total contado pelo FFprobe; codificação usa o contador `frame=` do próprio FFmpeg. As barras são por etapa, sem simular uma porcentagem global. Falta de rosto na foto ou no primeiro quadro falha com instrução; frames sem correspondência posterior ficam intactos. Erros de codec, disco, runtime ou modelos aparecem no job. O motor não garante identidade correta em cenas com múltiplas pessoas, expressão extrema, cortes ou oclusões.

## Streaming local e contrato

- `GET /api/v1/face-swap`: caminhos de Python/modelos/saída, prontidão estática e problema detectado.
- `POST /api/v1/face-swap/configure`: `python`, `modelsDirectory` e/ou `outputDirectory`; configurações locais, sem instalação ou downloads.
- `POST /api/v1/face-swap/select`: `kind: photo|video|python`. Abre o diálogo nativo no servidor; foto/vídeo retornam `id`, caminho e URL opaca. Não aceita um caminho de mídia enviado pelo cliente para autorizar leitura.
- `POST /api/v1/face-swap/start`: `sourceId`, `targetId`, nome opcional e destino opcional. IDs devem corresponder a escolhas nativas da sessão; não há campo de consentimento obrigatório.
- `GET /api/v1/face-swap/media?selection=<token>`: somente escolhas nativas registradas, validando inode/tamanho/mtime. `?job=<id>` serve somente MP4 de um job `face.swap` concluído. Sem parâmetro de leitura de caminho arbitrário. Usa o streaming existente com Range/206/416 e no-store.
- Fila/cancelamento/limpeza pelos endpoints atuais `/queue`; `POST /face-swap/reveal` abre a pasta de um job concluído.

Tokens de entrada são voláteis (até 64 escolhas recentes); reabrir o servidor exige selecionar entradas novamente. Jobs já enfileirados guardam sua seleção no closure, mesmo se o token de prévia expirar. O payload de entrada não é persistido pelo JobQueue. Caminhos/resultados permanecem no histórico local. As proteções existentes de origem, host e cliente se aplicam às rotas novas.

## Validação e pendências para uso

Validado offline: testes de UI abrem a aba pelo `App`, selecionam entradas pelo contrato do diálogo, verificam imagem/players, enviam sem checkbox, conferem fases, barras de frames e resultado; testes HTTP cobrem tokens, recusa de caminhos arbitrários, arquivos alterados, seek/Range, saída por job, migração, FIFO, cancelamento, limpeza e colisões. O subprocesso simulado valida argv isolado e eventos estruturados.

O teste Python de integração executa **composição real de pixels e FFmpeg**, com mídia inteiramente sintética e detecções/identidades de fixture. Compara contagem/timestamps/duração CFR (30000/1001) e VFR, pixels alterados e pacotes AAC idênticos. Também testa a transição de falha CUDA para CPU com objeto simulado. O mesmo pipeline passou dentro do **bubblewrap real com namespace de rede/PID**, usando o runtime independente instalado offline. Não importa FaceFusion, ONNX Runtime ou pesos reais.

**Não validado:** inferência YuNet/SFace com pesos, detecção/seleção reais, CUDA real, qualidade visual em rostos, cenas complexas, HDR e amplo conjunto de codecs/offsets. Os dois modelos não estão presentes nesta instalação e não foram baixados. Para usar, falta obter esses dois binários licenciados/verificados, colocá-los na pasta configurada e testar um clipe curto e foto autorizados. Não há necessidade de instalar FaceFusion. A abertura anterior reportada como conexão Microsoft não foi repetida.

Comandos: `npm test -- src/face-swap src/ui/FaceSwapScreen.test.jsx src/ui/App.test.jsx src/server/http-server.test.js src/server/native-dialog.test.js src/ui/QueueScreen.test.jsx`; `npm run build`. O teste de pixels requer o runtime em `.tools/venvs/face-swap/bin/python` ou `CONTENTLAB_FACE_TEST_PYTHON`; sem ele, fica explicitamente marcado como skipped. A fixture fica em `src/face-swap/test/`, excluída do pacote de distribuição pelo filtro de testes existente.
