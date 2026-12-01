# Troca de rosto — motor neural local de pesquisa

O Content Lab executa código próprio em Python/ONNX Runtime com **HyperSwap 1a 256 + ArcFace w600k_r50**, detecção YOLO Face e refinamento de landmarks. Não importa, chama, instala ou empacota o aplicativo FaceFusion. O compositor fotográfico anterior foi retirado do caminho de produção e permanece somente em fixtures de comparação, excluídas do pacote.

Este perfil é destinado a **pesquisa não comercial**, conforme a finalidade declarada pelo usuário, que também relata autorização verbal para aproveitar os arquivos locais. Isso registra o escopo desta instalação, não constitui concessão geral de uso ou redistribuição para outros usuários. Os pesos permanecem locais e fora do Git. Os downloads opcionais são autorizados pelo botão **Baixar e instalar** ou pela seleção explícita em **Configurações → Modelos opcionais de troca de rosto**. O modo automático vem desligado. O aviso curto de uso de mídias e rostos próprios/autorizados permanece na aba.

## Usar nesta instalação

O ambiente independente já foi preparado offline em `.tools/venvs/face-swap/bin/python`, usando wheels existentes em cache. Os modelos fornecidos pelo usuário foram copiados do checkout local autorizado para `.tools/models/face-swap-neural/`, com comparação SHA-256 antes/depois de cada cópia. O manifesto local registra origem, versão, hashes e escopo informado; nenhum peso foi versionado. Os caminhos padrão acompanham a raiz de ferramentas configurada no app.

Abra **Troca de rosto**, selecione uma foto frontal nítida e o vídeo pelos diálogos nativos, confira as prévias e envie à fila. O maior rosto do primeiro quadro é a referência de identidade. O resultado aparece como player MP4, com controles e seek. Downloads do sistema é a pasta inicial (incluindo `XDG_DOWNLOAD_DIR`); pode ser alterada e persistida. Arquivos existentes nunca são sobrescritos. Sem nome informado, é gerado um nome único.

Na seção **Motor de troca de rosto**, escolha o perfil do próximo trabalho. O Content Lab usa o runtime e a pasta de modelos da instalação. Configurações locais explícitas de Python, modelos e saída continuam compatíveis; as configurações antigas de FaceFusion e YuNet/SFace são migradas. A escolha de um perfil disponível é persistida, e cada trabalho guarda o perfil que recebeu ao entrar na fila.

| Nível | Modelo | Quando usar |
| --- | --- | --- |
| Médio | HyperSwap 1a | Padrão em 256 px para rostos bem visíveis. |
| Avançado | HyperSwap 1a + XSeg | Usa uma máscara extra para preservar oclusões na imagem original. |
| Alta qualidade | HyperSwap 1a 512 + XSeg | Compõe o rosto em 512 px com quatro inferências de 256 px por face e por quadro. Usa os mesmos pesos do perfil 1a + XSeg. |
| Avançado | HyperSwap 1b + XSeg | Variante de síntese em 256 px para comparação, com a mesma máscara extra. |

A interface permite inspecionar qualquer perfil. Somente perfis com pesos verificados e com inferência sintética bem-sucedida pelo runtime isolado local podem ser enviados à fila. O teste verifica compatibilidade básica, sem estimar o tempo de um vídeo inteiro. Os pesos opcionais `xseg_1.onnx` e `hyperswap_1b_256.onnx` seguem no diretório local de modelos. O app mostra o motivo do bloqueio observado no teste.

## Runtime e isolamento

Requisitos verificados: Linux, Python 3.12, NumPy 2.5.5, opencv-python-headless 5.1.0.95, onnxruntime 1.32.0, FFmpeg/FFprobe com H.264/AAC e `setts`, e `/usr/bin/bwrap` com namespaces de usuário/rede/PID permitidos. Versões estão em `src/face-swap/requirements.txt`. A inspeção estática verifica executável, modelos, hashes e bubblewrap; imports e sessões são confirmados ao processar.

Para outro ambiente, preparação explícita a partir de wheels previamente obtidos e verificados:

```bash
python3 -m venv .tools/venvs/face-swap
.tools/venvs/face-swap/bin/python -m pip install --no-index --find-links /caminho/para/wheels -r src/face-swap/requirements.txt
```

O processo usa `python -I`, ignorando PYTHONPATH/user site. `onnxruntime.disable_telemetry_events()` é chamado antes de descobrir providers ou criar sessões. Sockets Python são bloqueados; o namespace de rede também bloqueia conexões de dependências nativas e subprocessos. Nenhum servidor de terceiros é iniciado. Sem isolamento, o job falha; não há execução alternativa com rede. O filesystem não é totalmente isolado: bibliotecas, GPU e arquivos selecionados precisam estar acessíveis. Use runtimes e pesos confiáveis.

O pacote ONNX Runtime instalado neste desktop usa **CPU**, validada por inferência real. Se outro runtime preparado disponibilizar CUDA, o motor tenta CUDA com CPU disponível; em falha, descarta as sessões, recria em CPU e repete a operação uma vez. O fallback é testado com runtime simulado; CUDA real não foi validada. Threads são limitadas ao menor valor entre 8 e CPUs lógicas. Não há suporte anunciado a ROCm/DirectML/TensorRT nesta implementação nem promessa universal de velocidade/memória.

## Modelos obrigatórios e procedência

Cinco modelos são usados no perfil padrão. O perfil XSeg adiciona a máscara de oclusão, e a variante 1b substitui o peso de síntese 1a. Os classificadores de conteúdo não são carregados, exigidos ou executados. A presença e SHA-256 de todos os pesos do perfil são verificados antes de executar; pesos ausentes, trocados ou ponteiros LFS são recusados. Os arquivos `.hash` da origem foram preservados no cache, mas o contrato do Content Lab fixa SHA-256 próprio em `src/face-swap/models.js`.

| Arquivo | Declaração de licença/inventário | SHA-256 |
| --- | --- | --- |
| `hyperswap_1a_256.onnx` | ResearchRAIL (declared); local non-commercial research profile | `c0e98a8a03a238f461ed3d2570e426b49f46745ee400854a60dceeb70c246add` |
| `arcface_w600k_r50.onnx` | Non-Commercial research | `f1f79dc3b0b79a69f94799af1fffebff09fbd78fd96a275fd8f0cbbea23270d1` |
| `yoloface_8n.onnx` | GPL-3.0 (declared) | `821cdbb1e65fbbabdde7dd0933f754797a343e56fd962729c61ffcefcd135929` |
| `2dfan4.onnx` | MIT (declared) | `678c6fa539d52335a31c980feefdf4a6e02d781d83dce00af8a894f114557285` |
| `fan_68_5.onnx` | OpenRAIL-M (declared) | `ea05f7d9d014ae1d9cdc6e9c72643d8f00d198b5db3fdd384148ddff499a613e` |

Fontes dos artefatos e declarações: [FaceFusion models 3.3.0](https://huggingface.co/facefusion/models-3.3.0/tree/main), [models 3.0.0](https://huggingface.co/facefusion/models-3.0.0/tree/main), [HyperSwap](https://github.com/facefusion/facefusion-labs/tree/master/hyperswap), [política InsightFace](https://github.com/deepinsight/insightface#license). Os hashes locais de HyperSwap e ArcFace coincidem com os SHA-256 publicados nas páginas oficiais dos respectivos binários.

Os rótulos não substituem termos completos: o LICENSE oficial HyperSwap consultado contém somente ResearchRAIL-MS e copyright; o código 3.9.2 declara ResearchRAIL. InsightFace distingue código MIT dos pesos destinados a pesquisa não comercial. O usuário declarou essa finalidade e autorização verbal; este perfil não anuncia permissão comercial nem direitos gerais de redistribuição. A licença do código do Content Lab não relicencia os pesos. Preserve os termos/avisos dos fornecedores na instalação. A aprovação local não deve ser interpretada como autorização para distribuir modelos junto ao app.

O cache também contém modelos opcionais da referência para completude do material fornecido. FairFace não é executado: os filtros demográficos estão desligados no perfil padrão e não alimentam o swapper. Os perfis avançados usam XSeg; a máscara box do perfil padrão é aplicada apenas com a geometria de borda. BiSeNet e Kim Vocal ficam fora do pipeline. Os pesos permanecem fora do pacote.

## Correspondência com o FaceFusion 3.9.2

Referência confirmada no checkout local `../FaceFusion`, commit `decc6c9d8f8e014878624452c6e8fe208726b4ec`, sem executá-lo. O ini estava sem overrides relevantes. A documentação web de outras versões não foi usada para escolher defaults. O código é próprio, implementando os contratos de tensores, coordenadas e operações matemáticas dos modelos locais.

| Etapa | Default local 3.9.2 | Content Lab |
| --- | --- | --- |
| Síntese | HyperSwap 1a, crop 256×256, pixel boost 256×256, weight 0.5 | Mesmo checkpoint e dimensões; weight neutro sem mistura de identidade do destino. A saída opcional `mask` do checkpoint não substitui a máscara box, como no caminho padrão de referência |
| Identidade | ArcFace w600k_r50, alinhamento arcface_112_v2/112px, embedding L2 de 512 valores | Mesmo checkpoint, normalização e sistema de coordenadas. Não usa SFace nem converte embeddings sem validação |
| Entrada/saída | RGB NCHW, faixa [-1,1] no swapper; saída normalizada para BGR | Mesmos contratos float32 de entrada/saída, confirmados pela inspeção ONNX; pesos internos podem conter operações fp16 |
| Detecção | YOLO Face 640×640, score 0.5, NMS 0.4, ângulo 0, margem zero | Mesmo modelo, BGR [0,1], redução sem upscaling, padding superior/esquerdo e limiares |
| Landmarks | FAN 68/5 para estimativa/ângulo e 2DFAN4 com score >0.5 para refinar cinco pontos | Mesmos modelos, escala e derivação olhos/nariz/cantos da boca; os cinco pontos refinados alimentam identidade e síntese |
| Crop | arcface_128, transformação parcial afim robusta, INTER_AREA e borda replicada | Mesmo template e operações; nenhum anchor arbitrário do compositor antigo |
| Seleção | reference, posição 0/quadro 0, large-small, meia distância cosseno <0.3 | Mesmo critério sobre embeddings ArcFace. Frames sem correspondência ficam intactos; ausência de rosto inicial falha com orientação |
| Máscara/mescla | box, blur 0.3, padding zero, projeção inversa e mistura alfa | Mesma geometria/escala de blur e mesclagem; projeção em quadro inteiro em vez da otimização por ROI. Não há ajuste de cor fotográfico adicional |
| Temporal | tracker score 0.0 (desligado) | Sem smoother inventado; detector/refinamento/embedding por quadro. O modelo e os landmarks determinam a estabilidade |
| Vídeo | Qualidade 80, veryfast, escala 1.0, FPS sem override | libx264 CRF 10, veryfast, escala 1; PTS originais, inclusive VFR; sem B frames para duração final explícita |
| Áudio | Encoder selecionado por disponibilidade; qualidade 80, volume 100 | Pacotes AAC copiados; demais codecs convertidos para AAC q=1.6 para compatibilidade MP4/player; offset mantido. Divergência explícita do seletor de encoder da referência |
| Memória | strict pode liberar modelos/sessões entre frames | Sessões próprias reutilizadas dentro de um job; maior RAM e menos custo de recarga. Um job por vez na fila existente |
| Conteúdo | Classificadores semânticos próprios da referência | Removidos por solicitação explícita do usuário; apenas aviso de uso autorizado. Não há análise, pontuação ou bloqueio semântico de foto/vídeo |

Usar os mesmos modelos e parâmetros reduz divergências, mas não comprova paridade visual. Versão do runtime, backend numérico, interpolação/ROI e casos difíceis ainda podem diferir. A pesquisa anterior de licenças/contratos permanece registrada no checkpoint local, não como permissão geral de distribuição.

## Fila, progresso, saída e streaming

Os jobs `face.swap` compartilham o slot FIFO existente e são visualmente separados dos projetos. Preparação/verificação são indeterminadas; processamento mostra quadros realmente concluídos sobre o total do FFprobe; codificação usa `frame=` do FFmpeg. Não se estima uma porcentagem global artificial. O resultado do job registra frames, faces processadas, FPS, provider, tratamento do áudio e fases observadas, inclusive codificação que pode ser rápida demais para um ciclo de polling da UI.

Cancelamento encerra o grupo de processos e o namespace PID, com SIGKILL após 2 s se necessário. A saída só é publicada após sucesso e FFprobe confirmar vídeo/duração. O hard link atômico recusa EEXIST, inclusive em corrida. Falha/cancelamento limpa temporários e não publica vídeo parcial. Filesystems sem hard links falham preservando arquivos existentes. Queda abrupta pode deixar `.contentlab-face-*`; confira a fila antes de limpar manualmente. Limpar histórico mantém arquivos, mas remove a autorização de streaming do job.

A foto e o vídeo entram somente pelo diálogo nativo: `POST /face-swap/select` retorna token opaco e URL. `GET /face-swap/media?selection=<token>` verifica arquivo, inode, tamanho e mtime; `?job=<id>` serve somente saída de job concluído. Não aceita caminho arbitrário de leitura. O streaming existente fornece Range/206/416, seek e no-store, com as proteções de origem/host do app. Tokens voláteis cobrem até 64 escolhas recentes; jobs enfileirados preservam sua seleção mesmo quando o token de prévia expira. Não é enviada mídia a serviços externos.

`POST /face-swap/start` recebe `sourceId`, `targetId`, nome/destino opcionais; não exige checkbox/campo de consentimento. `GET /face-swap` informa prontidão; `/configure` permite Python/modelos/saída; `/reveal` abre a pasta concluída. Consulta, cancelamento e limpeza usam `/queue` existente. O payload de entrada não é persistido pelo JobQueue; resultados/caminhos ficam no histórico local.

## Validação executada e limites

- UI automatizada parte de `App`, abre a aba, seleciona entradas pelo contrato do diálogo, confere imagem/players, envio sem confirmação, barras reais por etapa e player de saída. Backend cobre tokens, caminhos recusados, arquivos alterados, Range, migração, FIFO, cancelamento e proteção de saída.
- Contratos neurais com runtime **simulado** verificam 512 valores, normalização, uso da saída neural, fallback CPU e telemetria desligada antes das sessões.
- Inferência **real**, com os modelos locais, passou pelo servidor HTTP/seleção/fila/adapter/bubblewrap, sem rede e sem executar FaceFusion. As cinco fixtures são ilustrações faciais procedurais originais: frontal, boca aberta, perfil aproximado, oclusão parcial e deslocamento. Todas foram detectadas e corresponderam à referência. O teste confirmou áudio AAC byte a byte, timestamps, contagem/duração de cinco frames e Range no resultado.
- Foi gerado comparativo visual entrada/compositor anterior/neural. A inspeção mostrou que o neural acompanha a boca aberta sem o retângulo de fotografia do baseline; a oclusão parcial ainda produz artefatos e a máscara padrão não garante preservar a mão. As ilustrações têm identidades semelhantes: o cosseno ArcFace não melhorou no neural e não é um indicador suficiente de qualidade aqui. Não foi declarada vitória por métrica nem equivalência fotorealista.
- O muxer comum também passou com CFR 30000/1001 e VFR em mídia sintética. O provider real testado foi CPU. CUDA/fallback real em GPU, rostos fotorealistas, perfil de cabeça 3D real, oclusões complexas e paridade contra um vídeo efetivamente renderizado pelo FaceFusion **não foram validados**. Não foi lida mídia pessoal nem repetida a abertura bloqueada do aplicativo FaceFusion.

Artefatos ficam em `.contentlab/qa-neural-*/`: `verification.json`, `metrics.json`, `comparison.jpg`, `input.mp4`, `baseline.mp4`, `neural.mp4`. Nada disso é versionado. A comparação não é uma análise de vídeos pessoais de Daniel.

Limites de formatos: MP4 H.264 4:2:0 exige dimensões pares; o motor pede ajuste em vez de redimensionar silenciosamente. BGR24/8-bit não preserva HDR/10-bit. PNGs temporários podem consumir muito disco. O navegador pode não decodificar todos os formatos de entrada aceitos por FFmpeg. Cenas sem rosto no primeiro quadro, cortes ou múltiplas pessoas podem exigir outro vídeo de pesquisa; não há garantia de identidade correta em todos os casos.

Para repetir: `npm test -- src/face-swap src/ui/FaceSwapScreen.test.jsx src/ui/App.test.jsx src/server/http-server.test.js src/server/native-dialog.test.js src/ui/QueueScreen.test.jsx`; `npm run build`. O teste explícito com pesos é `npm run qa:face-swap`: usa apenas fixtures procedurais próprias e não baixa modelos. Pode receber `CONTENTLAB_FACE_TEST_PYTHON` e `CONTENTLAB_FACE_TEST_MODELS`. Os testes Python de contratos/pixels comuns precisam do runtime local e ficam marcados como skipped se ele não existir. Fixtures estão em `src/face-swap/test/`, excluído do pacote pelo filtro de testes existente.


## Aviso sem análise automática de conteúdo

Por solicitação explícita do usuário, o motor não inclui classificadores semânticos de conteúdo: não examina nudez/conteúdo sexual, não calcula taxa de amostras nem bloqueia arquivos por essa classificação. A etapa de análise e seus modelos foram retirados do código e do contrato de dependências. Permanece somente o aviso curto de usar mídias e rostos próprios ou autorizados, sem checkbox obrigatório.

Detecção de rostos, limiares de correspondência de identidade, alinhamento, máscara de mesclagem, validação de arquivos/saída e isolamento local continuam sendo requisitos técnicos do processamento. Não são filtros semânticos de conteúdo. A ausência de rosto ou um erro de codec/caminho continua podendo falhar com mensagem técnica.

A regressão de pipeline usa fixtures que falham se qualquer interface antiga de classificação for chamada; o processamento passa sem chamá-las. O QA neural explícito também pode ser executado com uma pasta contendo apenas os cinco modelos ativos, sem nenhum classificador. Os arquivos antigos de classificação no cache não são executados. Jobs encerrados antes da mudança preservam suas mensagens históricas. A escolha de uso e permissões das mídias continua sendo do usuário.


## Instalação opcional dos modelos

O catálogo versionado em `src/face-swap/models.js`, integrado a `src/setup`, fixa
URLs por commit do repositório oficial, tamanhos, SHA-256 e licenças declaradas.
HyperSwap 1b tem 402.742.682 bytes. Nenhum peso entra no Git ou no contêiner leve.
O destino padrão é `.tools/models/face-swap-neural/`; a raiz de ferramentas e a
pasta personalizada da tela Troca de rosto são respeitadas.

Na tela Troca de rosto, selecione um perfil indisponível e use **Baixar e instalar**.
O botão autoriza os pesos necessários do perfil. O progresso, erro e **Tentar
novamente** aparecem ali e na tela Dependências. Arquivos existentes passam por
SHA-256 e são reaproveitados. A versão anterior permanece no destino até a
verificação do novo arquivo e a publicação atômica. Downloads interrompidos
podem ser retomados; checksum inválido descarta somente o parcial.

Em Configurações, selecione os pesos e habilite a instalação/atualização automática.
A preferência fica no estado do setup, dentro da raiz de ferramentas. Ao iniciar
o app e a cada minuto, ele reconcilia a seleção com o catálogo da versão instalada,
sem buscar versões arbitrárias na internet. Desligar a opção impede novos ciclos;
instalações já iniciadas podem ser pausadas/canceladas em Dependências.

A instalação aguarda a fila ficar livre: tanto a preparação quanto a publicação
recusam alterar modelos quando há trabalhos ativos/aguardando. O automático
retenta no próximo ciclo livre; sob demanda exibe o motivo e permite retentar.
Novas trocas de rosto aguardam os downloads/verificações em andamento.
A pasta não pode ser alterada durante uma instalação de modelos.

Após a instalação, os perfis completos que usam aquele peso passam pelo `--check`
local isolado (inferência real, incluindo XSeg). O cartão e o envio à fila só são
liberados com sucesso; runtime ausente, isolamento, memória e outros erros continuam
visíveis. Uma instalação limpa também lista todos os pesos ausentes, além de
Python/NumPy/OpenCV/ONNX Runtime, FFmpeg/FFprobe e bubblewrap. Esses pacotes não são
instalados automaticamente por este fluxo de pesos; veja a preparação acima.

Validação isolada: `npx vitest run src/setup/optional-models.test.js` cobre os
endpoints HTTP reais em portas temporárias. `node scripts/qa-optional-face-models.mjs`
baixa o peso oficial para um diretório novo em `.contentlab`, reaproveita os
pesos auxiliares locais somente para leitura e executa inferência isolada em CPU,
sem conectar ao servidor/fila em uso. Requer a preparação local documentada.
