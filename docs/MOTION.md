# Modo composição: o vídeo como motion design

Esta é a forma principal de montar vídeos no Content Lab. O vídeo inteiro é **uma composição Remotion** do kit de motion do próprio Content Lab (`src/motion/kit/`), descrita por um **roteiro em beats**. Ele não é montado com clips colados numa timeline.

## Autoria em JSX e TSX

`scene: "livre"` recebe `props.codigo` pelo mesmo motion_plan_set com revisão, prévia e render de projetos normais. [Exemplo de função](../plugin/skills/operar/references/composicao.md#autoria-com-remotion). O código-fonte permanece editável no plano e no pacote exportado. Os presets anteriores continuam disponíveis para compatibilidade.

O parser TypeScript converte JSX/TSX em dados no servidor antes da gravação e novamente antes do render. O Chromium recebe apenas a árvore permitida. Cada fonte admite até 2.000 caracteres, 180 nós/expressões e profundidade 12, com 64.000 caracteres por plano. Pode importar pelo nome AbsoluteFill, Sequence, useCurrentFrame e interpolate de `remotion`. Não são carregados módulos indicados pelo projeto. Só constantes numéricas, operações +, - e *, interpolação limitada a dois pontos e expressões de estilo permitidas. Posições e dimensões aceitam números e percentuais inteiros, cores usam #RRGGBB. Sequence recebe from e durationInFrames inteiros. Os índices de Camada são únicos e começam em zero. Sem acesso a rede, sistema de arquivos, handlers ou URLs pelo código da cena.

`motion_components` informa os schemas por tipo. As legendas podem ser escritas por trecho com início e fim relativos à camada, sem sobreposição. Os efeitos de camada coexistem com as transições entre beats. Confira o enquadramento com motion_preview antes do render.

## Camadas livres

No Claude Code, use `contentlab:operar` quando escolher Content Lab. Consulte `motion_components` com `busca` por tipo ou uso, `offset`, `limit` (1–3) e `detalhes` para os schemas. O exemplo está na Documentação e em `motion_kit` com `{"cenas":["livre"]}`.

Cada beat `livre` recebe `props.fundo` hexadecimal e de 1 a 24 camadas. A última fica na frente. Centro e dimensões em porcentagem do quadro, tamanho da letra em porcentagem do lado menor, giro em graus. Use `de` e `ate` como frações do beat. A entrada pode subir, aparecer ou ampliar. Para imagem ou vídeo, use `midia` com ID importado, por exemplo `media:img_123`. Vídeo da camada é mudo. A mixagem permanece no plano.

Para um fundo ou detalhe, adicione uma camada `textura` com `estilo` da lista de `motion_kit` em `partes: ["fundos"]`. O campo `tom` afeta os estilos que aceitam cor. Qualquer camada pode usar `opacidade` de 0 a 1. Em texto, escolha `alinhamento` (left, center, right) e `peso` (normal, bold).

Use `destino` para animar centro, escala e giro até o fim do intervalo, com curva suave ou linear. O campo `saida` aceita `sumir` ou `encolher`. Exemplo para substituir a segunda camada do beat livre, com a revisão e o caminho do projeto atualizados antes da chamada a `motion_layer_edit`:

```json
{
  "path": "/projetos/exemplo", "baseRevision": 3, "beatId": "b1",
  "action": "replace", "index": 1,
  "layer": {
    "tipo": "texto", "texto": "Movimento", "cor": "#102437",
    "x": 45, "y": 50, "largura": 75, "altura": 22, "tamanho": 7,
    "destino": { "x": 55, "y": 50, "escala": 1.1, "curva": "suave" },
    "saida": "sumir"
  }
}
```

Para a API local use POST em `/api/v1/production/motion-layer-edit` com o mesmo corpo. Índices começam em zero. Pode inserir (`insert`), mover (`move` com `to`) ou remover (`remove`) sem desmontar o plano. Uma revisão antiga exige nova leitura. Teste integrado em ambiente descartável com `node scripts/qa-livre.mjs`.

Misture beats livres e presets no mesmo plano v1. Leia o plano e a revisão antes de substituir o conjunto via `motion_plan_set`. Confira `motion_preview` com `seconds` nos cortes. Use uma versão com suporte a livre para reabrir esses planos. Clientes antigos continuam atendendo projetos sem o novo tipo.

Posts estáticos 1:1 (carrossel, divulgação de vídeo, quiz e enquete) usam a composição `KitPost` do mesmo kit: veja [POSTS.md](POSTS.md).

## Exemplo opcional com plano automático pelo MCP

1. `project_create`, depois `creative_write` (ideia, roteiro, embalagem), aprovando cada etapa.
2. `media_import_files`:
   - **cenas das obras** citadas, com direitos confirmados. Nomes de arquivo descritivos (`batman-1940.jpg`) fazem a imagem entrar quando a fala a cita;
   - a **trilha licenciada**, com `role: "music"`.
   - opcional: o **personagem** com `character_import` (veja abaixo).
3. `narration_generate` e `narration_assemble`, cada um com `job_wait`.
4. `narration_transcribe` com `job_wait`: tempos de cada palavra, para os beats e a legenda.
5. `motion_plan_auto`: gera os beats e grava no projeto. Devolve um resumo (beats, média, cenas, mídias) e avisos.
6. `motion_preview`: prancha numerada de PNGs da composição real, em `output/previas/boards/<boardId>/`, sem vídeo final. Amostra até 24 beats distribuídos do começo ao fim; `motion_preview_get` devolve cada página ou quadro como imagem MCP, número, beat e tempo. No modo review, mostre a prancha representativa (sem `seconds`), receba o OK e use `motion_preview_approve` com o `boardId` mostrado. Depois `stage_approve` da edição e `render_start`. Alterações ao plano, câmera, mídias, proporção ou tempos invalidam a aprovação: edite a fonte da cena indicada e apresente nova prancha. Quadros não certificam fluidez, som ou sincronização dinâmica: use clipes de prévia quando necessário e confira o vídeo final.
7. `motion_kit` e `motion_plan_set`: o agente ajusta os beats, por exemplo:
   - mais cenas da obra onde a fala cita algo;
   - uma `formula` no princípio;
   - uma `lista` na aplicação;
   - uma `comparacao` no contraponto.
8. `render_start` envia à fila: confirme, avise a pessoa e encerre o turno. O render roda em segundo plano; não acompanhar porcentagens nem esperar com `job_wait`. O render reconhece o modo composição sozinho e normaliza o áudio para cerca de −14 LUFS, com limitador de pico.
9. Quando a pessoa voltar ao chat, `job_status` consulta o estado uma vez. Se ainda estiver rodando, informe e encerre; se concluído, confira o arquivo antes de `deliverable_build`.

**Vídeo sem narração** (só texto, som e música): escreva os beats direto em `motion_plan_set` com `narration: false`. Os tempos seguem a música, com tempos de 0,5 s a 120 BPM.

Para voltar à timeline de clips, use `motion_plan_set` com `plan: null`. Na interface, use Produção assistida → *Montar em motion (composição)*.

## Como o plano monta o vídeo

- **A cena da obra é a base.** Metade das evidências entra sozinha, em tela cheia (`cheia: true`); a outra metade ganha painel, rótulo e fundo.
- **Variação:** fundos e cores nunca se repetem de um beat para o outro.
- **O personagem em opinião e humor (`aparte`), só com personagem no projeto:**
  - a cena desfoca e o personagem aparece inteiro, subindo pela borda de baixo, com as pernas fora do quadro;
  - cada fala (`falas: [{ pose, humor, icone, texto }]`) troca a pose de uma vez, em stop motion, com balão de ícone ou texto;
  - cada pose é um PNG pronto do pacote do personagem (gesto e expressão já desenhados); `<pose>-b`, `-c`… são variantes sorteadas. O kit não desenha expressões: `humor` escolhe a pose pelo tom;
  - enquanto o personagem fala, a pose troca a cada ~0,85 s (até 5 por beat): a primeira no tom da frase (pergunta, piada, erro…), as seguintes em tons vizinhos, sem repetir em seguida; o balão fica até a próxima fala com ícone ou texto;
  - frases de emoção (piada, erro, tristeza, vitória, discordância, surpresa, opinião) chamam o aparte por cima da cena;
  - as poses seguem o contexto, sem obrigação de completar o catálogo. `posesFaltando` é inventário informativo. Poses especiais (`especial: true`, com `gatilhos`) só entram automaticamente quando o contexto textual corresponde; seleção por humor não sorteia poses especiais.
- **Extras por cima da cena** (`extras` no beat):
  - **caixinhas HQ** que não precisam ser faladas: inscrição perto de 20%, like perto de 55% e "minha opinião, tá?" nas frases opinativas;
  - **recortes PNG:** uma mídia com `recorte` no nome (ex.: `recorte-moeda.png`) entra por cima do beat em que é citada, em vez de virar cena.
- **Sem personagem:** o plano não gera `aparte` nem a cena `personagem`, e nenhum beat leva `humor`.
- **Shorts 9:16:** todas as cenas têm layout próprio. O teste real é `npm run qa:motion -- --only=c`.

## Personagem do projeto

Um projeto pode ter **um personagem** (mascote, apresentador desenhado). Ele entra como mídia do projeto, com direitos confirmados, pela mesma operação na interface (Mídias → *Importar personagem*), no MCP (`character_import`) e na CLI (`character.inspect <pasta>` para validar; `character.import <pedido.json>` com o app aberto).

O pacote é uma pasta com os PNGs das poses e um `catalogo.json` (na pasta ou em `poses/`):

```json
{ "nome": "Meu personagem",
  "tons": { "pergunta": "pergunta, dúvida", "piada": "ironia" },
  "poses": {
    "pensando": { "arquivos": ["pensando.png", "pensando-b.png"], "gesto": "Mão no queixo", "tons": ["pergunta"] },
    "rindo": { "arquivos": ["rindo.png"], "gesto": "Rindo", "tons": ["piada"] } } }
```

- Cada pose vira mídia com papel `character`; o catálogo fica em `project.character` (contrato `contentlab-character-v1`). `dryRun: true` só valida.
- Importar de novo troca o personagem; as poses antigas saem do projeto. Remover a mídia de uma pose tira o arquivo do catálogo.
- O plano automático lê os tons das poses: troca a pose a cada ~0,85 s de fala, escolhe dentro do contexto e liga frase de emoção ao aparte.
- Tons que o plano reconhece: `abertura`, `base`, `explicacao`, `enfase`, `opiniao`, `piada`, `pergunta`, `surpresa`, `discordancia`, `ressalva`, `bastidor`, `erro`, `tristeza`, `descoberta`, `aprovacao` e `vitoria`.

## Cena 3D

`paineis3d`: a câmera voa por 2 a 4 painéis com imagens da obra no espaço, com rótulo e conclusão. Quando o plano tem essa cena, o render liga o WebGL por software (`gl: "swangle"`), que funciona sem placa de vídeo e leva cerca de 4 s de render por segundo de cena. Use no máximo uma a cada ~30 s.

## Thumbnail

`thumbnails_generate` usa o mesmo kit (composição `KitThumb`,1920×1080; 1080×1920 no Short, com o layout `palavra` diagramado na vertical). Por padrão, a thumbnail é limpa: fundo preto ou branco e o personagem grande; um PNG com fundo transparente aparece como recorte. Cada variante A/B tem:

- `mediaId`: a obra, assunto dominante;
- `text`: até 4 palavras, com a palavra-chave entre `*asteriscos*`;
- `humor`: o personagem do projeto na pose desse humor, opcional;
- opcionais: `background` (`preto`, `branco` ou `cena`), `side` (lado do texto), `tone` (cor de destaque), `badge` (selo) e `mediaIdB` (layout VS).

O Short não tem teste A/B: um título e uma thumbnail, a A (pedir a B num Short é recusado). Sem variantes, reutiliza a receita salva; sem receita, as palavras de impacto dos títulos viram o texto. Versões de 320 px ficam em `output/previas/` para conferir no tamanho do celular. A thumbnail antiga, com o título sobre um frame, continua disponível com `style: "simple"`.

## Roteiro em beats (`contentlab-motion-v1`)

```json
{ "narration": true, "captions": true, "music": { "volume": 0.5, "duck": 0.25 },
  "beats": [
    { "id": "b001", "scene": "titulo", "at": 0, "duration": 2.4, "props": { "palavras": ["IMAGINA", "UM HERÓI", "QUE NUNCA PERDE."] }, "sfx": [{ "name": "impact", "at": 0, "volume": 0.8 }] },
    { "id": "b002", "scene": "evidencia", "at": 2.4, "duration": 2.8, "props": { "midia": "media:<id>", "rotulo": "BATMAN #1 (1940)", "humor": "surpreso" }, "flash": false }
  ] }
```

- **Ordem:** os beats ficam em ordem e contíguos.
- **Cenas:**
  - `titulo`, `frase` e `personagem` (o personagem do projeto em destaque);
  - `evidencia`, `pagina` e `comparacao`;
  - `numero`, `ficha`, `formula` e `lista`;
  - `cta`;
  - `aparte` (o personagem comentando sobre a cena) e `paineis3d` (3D).
  - Props, exemplos e regras: `motion_kit`.
- **Humores** (escolhem a pose do personagem pelo tom): `bravo`, `feliz`, `surpreso`, `tedio`, `confuso`, `piscada`, `determinado` e `triste`.
- **SFX:** os nomes vêm da lista `sfx` do catálogo do kit (hoje `pop`, `tick`, `type`, `whoosh`, `swish`, `impact`, `sub`, `glitch`, `riser`, `ding`, `error` e `camera`). Inclui também `clique`, `sino`, `explosao`, `tapa`, `tapa-eco`, `whoosh-rapido` e `whoosh-lento` (Freesound em CC0, pelo Openverse). O plano automático alterna `whoosh`, `swish` e `whoosh-rapido` nos cortes, põe `clique` no clique das caixinhas e `tapa` (ou `tapa-eco`, no máximo a cada 90 s) nas piadas do personagem. Cada som cai no quadro do evento da tela. Som novo entra como `assets/kit/sfx/<nome>.wav` mais o nome na lista `sfx` de `src/motion/kit/catalog.json`, com origem e licença em `licenses/THIRD_PARTY.md`.
- **Mídia:** referência `media:<id>`. Imagem ou vídeo (vídeo entra sem áudio); mídia com direitos pendentes é recusada.
- **Metadados:** o render final passa por `src/render/clean-metadata.js`: cópia de stream sem recodificar, sem etiquetas do contêiner, capítulos embutidos e SEI do x264, com `faststart`.
- **Legenda:** nos Shorts (9:16) ela fica o tempo todo; no vídeo longo (16:9) o plano automático deixa só no gancho (primeiros 6 s) e nos apartes do personagem, com `legenda: false` nos outros beats. `legenda: false` esconde a legenda num beat; em `titulo` e `cta` ela já fica escondida.

## Transições, movimento e textura

Campos do beat e do plano que controlam a passagem entre beats e o acabamento (código em `src/motion/kit/passagens.tsx` e `src/motion/kit/movimento.tsx`; prévias na Documentação como `transicao:<variante>`):

- **`transicao`** (como o beat ENTRA; o anterior continua montado por baixo durante a passagem):
  - `fluida` (padrão, 0,33 s): os elementos do beat que sai somem, o fundo novo cruza por cima e os elementos novos entram;
  - `corte`: troca seca, com `flash` opcional; só como golpe proposital;
  - `empurrar` (wipe, 0,53 s): a cena nova empurra a anterior no mesmo plano, as duas coladas, com aceleração, overshoot leve e rastro de movimento no eixo do empurrão. `direcao`: `esquerda` (padrão), `direita`, `cima` ou `baixo` (para onde o conteúdo anda);
  - `glitch` (0,33 s): falha digital nas cores do personagem (vermelho e azul deslocados, faixas escorregando, blocos amarelos e de tinta), com a troca no meio;
  - `pixel` (degraus de pixel, 0,4 s): a imagem que sai vira mosaico de blocos cada vez maiores, em degraus discretos (cada degrau dura um ou mais quadros, sem rampa contínua), até quase um bloco só; na metade da passagem a cena nova aparece nesse bloco grande e volta à nitidez em degraus. Sem campos extras;
  - `janela` (track match, 1,3 s): a palavra do beat anterior vira uma janela recortada nas letras; no primeiro quinto o contorno acende no tamanho do título (pisca como neon ligando), depois a janela cresce em ease-in-out suave (a câmera entra na palavra e freia enquanto a janela termina de cobrir a tela). Texto em `janela` ou a última palavra do título anterior (sem texto, vira `empurrar`).
- **`duracaoTransicao`** (segundos, 0,15–3, campo do beat que entra): muda a duração de `fluida`, `empurrar`, `glitch`, `pixel` ou `janela` (ignorada no `corte`). Sem o campo, valem os padrões acima. No render a passagem nunca ocupa mais que 75% da duração do beat que entra (beat curto encurta a passagem). Fora dos limites, o plano é recusado. `motion_plan_auto` aceita `duracaoTransicao` e grava o valor em cada beat que entra com transição. Prévia na Documentação: `transicao:janela-lenta` (2 s).
- **Plano automático** (`motion_plan_auto`, `transicoes: "empurrar"` por padrão): empurrão entre beats de tipos diferentes (esquerda no 16:9, cima no 9:16; o `cta` sobe), janela do título do gancho para a primeira cena da obra e glitch (com o SFX `glitch`) em erro ou discordância, no máximo um a cada 20 s. Apartes ficam na fusão. `transicoes: "fluida"` desliga.
- **Rastro de movimento** (`Rastro`/`useRastro`): borrão direcional proporcional à velocidade, usado no empurrão, nas letras da `queda`, no `pular`, nos golpes do `hudGame` e no chicote do `confronto`.
- **Mask reveal:** `titulo` com `entrada: "mascara"` e `frase` com `estilo: "mascara"`: uma linha de luz se abre e a palavra (ou a caixa) sobe de trás dela.
- **Split text:** `titulo` e `frase` entram no ritmo da voz: cada palavra (ou linha) aparece quando é falada, pelos tempos da transcrição dentro do beat; `tempos` (segundos no beat) fixa à mão. Sem transcrição, o beat é dividido por igual.
- **Easy in/out:** fusão, empurrão, janela, deriva do fundo e Ken Burns da mídia aceleram e freiam (nada para seco).
- **`textura`** (campo do plano): `filme` (padrão: poeira e fiapos de um quadro, risco de película, oscilação de exposição e de projetor sobre o grão), `papel` (soma a fibra de papel) ou `nenhuma`.

## Regras das obras e extras

- **Espelhamento:** mídia de filme, desenho ou série sai espelhada em qualquer cena, extra, painel 3D e thumbnail (helper `Img`/`Media` de `stage.tsx`); jogo e HQ não. O tipo vem da importação (`obra`) ou do beat (`obra`; `espelhar: false` desliga). Textos, legendas, logos e o personagem nunca espelham.
- **Filtro de TV:** proporcional ao quadro (igual em 16:9 e 9:16) e forte por padrão nessas obras (`tela` da `evidencia`).
- **Moldura:** a cena crua da obra (evidencia cheia, sem câmera, fala ou reação) leva marca d'água do canal e caixinha com o nome da obra (`moldura` no beat).
- **Caixinhas de CTA** (`extras` `caixinha`, presets `inscricao`, `inscricaoClara`, `instagram`, `like`, `sininho`, `comenta`, `produto`, `curso`, `opiniao`, `spoiler`, `fonte`, `livre`): o plano põe inscrição perto de 20%, like perto de 55% e, em vídeo longo, sininho perto de 80%.
- **Onda sonora:** cena `vozNarrador` e extra `ondaSonora`, que reagem à narração real no render.
- **Luz e sombra:** `lanterna` (foco de luz que passeia pela cena da obra e revela um detalhe de cada vez; `pontos` com x/y/raio/at/fala/texto ou rota automática; `escuro` fora do foco, padrão 0,93 e máximo 0,98: quase só o foco se enxerga, com as cores da mídia intactas dentro dele e borda suave; abre no fim), `revelacao` (letterbox, push-in no rosto, título neon atrás do PNG e contraluz que acende; só com `midia`, título na frente), `silhueta` (PNG ou pose do personagem do projeto entra preto contra a luz, o contorno acende e a cor se revela, com sombra projetada) e `persianas` (luz noir de persiana sobre uma frase de gancho; nunca com mídia de obra). Regra: o preto fica EM VOLTA e a luz revela; a mídia da obra não é escurecida nem tingida por cima (só fora do foco da lanterna). Vinheta pelo tipo da obra (`vinhetaObra` em `fx.tsx`, também `obra` na `LuzCinema`): desenho 0,42, filme e série 0,8, outros 0,62; `vinheta` (0–1) força. Código em `src/motion/kit/luz-sombra.tsx`.
- **Cenas de cinema:** `hudGame` (confronto de luta), `confronto`, `ranking`, `capitulo`, `elencoCinema` (até 10 PNGs, `fundoTroca`), `inserto`, `mesaQuadrinhos` e a saída `mergulho` do título; todas com `previa.segundos` na Documentação.

## Verificação da entrega

No modo composição, o `verificacao.md` confere:

- **ritmo:** média e maior beat;
- **assunto ou personagem:** quantos beats mostram um ou outro;
- **mídias da obra:** quantas foram usadas;
- **legenda:** palavra a palavra;
- **trilha licenciada:** a sintetizada é rascunho;
- **render:** conferido com ffprobe;
- **itens de sempre:** direitos e aprovações.

## Atualizar o kit

O kit é código do Content Lab: cenas em `src/motion/kit/`, catálogo em `src/motion/kit/catalog.json` e arquivos (fonte Anton, SFX, página HQ, ícones) em `assets/kit/`. A aba **Documentação** toca as cenas de exemplo e os fundos ao vivo (`@remotion/player`), com seletor de cor. Mudou uma cena: rode `npm run check` e `npm run qa:motion`. Cena nova: componente em `src/motion/kit/`, registro em `SCENES`, nome em `MOTION_SCENES` (`src/core/contracts.js`), entrada no catálogo com `uso`, `props`, `exemplo` e `previa.segundos`, e teste. Transição nova entre beats: `passagens.tsx`, enum `transicao` do contrato e do MCP e `transicoes.tipos` do catálogo (com `variantes` para a prévia). O catálogo é lido na partida do servidor: reinicie para ver a Documentação atualizada.

## Limites

- **Mídia:** o Content Lab não busca nem baixa cenas das obras. Escolher a mídia e confirmar os direitos é com você.
- **Plano automático:** é um ponto de partida. O resultado melhora quando o agente revisa as prévias e ajusta os beats.

## Cenas narrativas

Investigação, ramificações e revelações usam [as cenas narrativas](MOTION-NARRATIVE.md). Props, exemplos e eventos de som ficam no catálogo do kit. A escolha de poses segue o contexto; `posesFaltando` é apenas inventário, sem obrigação de completar o catálogo.

## Composição de thumbnails pelo kit

`thumbnails_generate` gera 1920×1080 no longo e 1080×1920 no Short, salva os PNGs, prévias de 320px e a receita em `creative.packaging.thumbnailVariants`. Omitir `variants` reutiliza as receitas salvas; para alterar somente B, enviar apenas a variante B. Títulos, descrição, tags e a outra thumbnail são preservados. Na aba Título e thumbnail, **Ajustar composição da thumbnail** oferece os mesmos controles e **Gerar somente A/B**.

No layout `palavra`, `background: "quadrinhos"` seleciona a colagem original do catálogo sem importar mídia. Ela também aparece em Documentação → Fundos e pode ser usada como `fundo: "quadrinhos"` nas cenas. `backgroundMediaId` substitui o fundo por uma mídia do projeto com direitos conferidos. `texture: "halftone"` adiciona o pontilhado entre o fundo e o recorte.

- `backgroundEffects: {blur, brightness, saturation, vignette}`: desfoque, luminosidade, saturação e intensidade da vinheta. Blur usa pixels proporcionais à altura720.
- `baseNeon: {color, intensity, height, curve}`: neon fraco opcional na base, em arco suave (centro mais alto, cantos um pouco mais baixos), atrás da palavra e do personagem. `color` hex (padrão: brilho do tom), `intensity` 0–1 (padrão .6), `height` fração da altura do quadro (padrão .07), `curve` 0–1 (padrão .5).
- `halftone: {spacing, radius, opacity, color, full}`: espaçamento em pixels/720, raio como fração do espaçamento, opacidade, corhex e cobertura completa.
- `border: {width, radius, colors, angle, stops}`: espessura e raio interno em pixels/720, lista de coreshex, ângulo e posições percentuais do gradiente (uma por cor, crescentes). O contorno externo ocupa o retângulo da imagem; a abertura interna tem as quinas arredondadas. O personagem do projeto fica acima da borda.
- `subject: {x,y,width,height}`: caixa do recorte, em coordenadas de referência 1280×720, escalada proporcionalmente à saída. Ajustar para preservar rostos, mãos e o preenchimento da palavra. `zoom` e `focus` continuam disponíveis.
- `textStyle: {size,letterSpacing}`: tamanho e espaçamento da palavra principal.
- `foregroundText: {text,x,y,width,size,letterSpacing,stretch,tone}`: palavra complementar sólida em Anton, somente na frente do recorte. O limite de quatro palavras conta os dois textos juntos.

A interface mantém estes parâmetros por variante. Marca, paleta e escolha editorial de arte ficam a cargo do criador ou plugin, sem impor uma identidade a todos os projetos.

## Direção e enquadramento

Nas montagens editoriais 2D, `vinheta` e `sombraBaixo` ajustam separadamente as bordas e a sombra inferior (0–1); omitir mantém o tratamento anterior. Em `anotacaoCena`, `escuro` controla a sombra fora da marca durante a pausa (padrão 0,5). Para preservar a luminosidade da obra, usar valores baixos, como 0,14 / 0,05 nas montagens e `escuro: 0,06` na anotação.

`evidencia.props.movimento: "fixo"` mantém a câmera e o enquadramento estáveis; vídeos continuam tocando, inclusive áudio original quando autorizado. Os planos antigos preservam o movimento padrão. O planejador automático é um rascunho, não verificação editorial; conferir cada mídia e a adequação ao argumento. Para thumbnails `palavra`, `characterPlacement: {x,y,height}` em frações do quadro permite posicionamento/escala do personagem mantendo a proporção; omitir preserva o comportamento anterior. Ajustes não modificam projetos existentes automaticamente.

### Fonte contínua e voz tratada na edição

As caixinhas `preset: fonte` animam somente a entrada e permanecem imóveis. O mesmo texto, canto e geometria em cortes contíguos compartilha uma única entrada; gaps e mudanças de fonte reiniciam. `cobrirBorda: true` permite cobertura opaca do canto direito durante toda a exibição, inclusive a entrada.

`voz.mediaId` seleciona uma cópia de áudio tratada apenas para a composição. A sessão de narração aprovada e seus tempos de palavras continuam vindo do original; a cópia deve ter a mesma duração (tolerância de um quadro a 30 fps), ser áudio importado com direitos definidos e existir no projeto. Sem esse campo, a voz montada continua sendo usada. O arquivo de staging inclui o ID da cópia para invalidar o cache quando ela muda.

Para preservar uma mixagem com ganho fixo, `loudness: null` desativa a medição, normalização e limitador finais. O áudio já misturado é copiado sem esse processamento; `voz.volume` continua sendo o ganho constante da narração. Um número mantém o comportamento anterior, e omitir o campo mantém o alvo padrão. As prévias por cena já preservam a mixagem sem normalização final.
