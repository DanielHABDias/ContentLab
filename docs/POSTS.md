# Posts 1:1 (carrossel, divulgação, quiz e enquete)

Posts não são vídeos nem dependem de um: são imagens para a Comunidade do YouTube, o Instagram e o Facebook. O Content Lab **só gera os arquivos** (PNG, legenda e texto do quiz); quem publica é o criador, manualmente.

## Formato único: 1:1 (1080×1080)

O mesmo arquivo serve às três plataformas. O texto fica dentro de uma margem segura de 90 px e a vinheta de bordas pretas esconde o resto. Não há 16:9, 9:16 nem 4:5.

## Onde fica: a aba Posts

Na barra lateral, **Posts** fica logo abaixo de **Projetos**. Um post é uma entidade própria: não depende de nenhum projeto de vídeo.

1. **Novo post**: dê um nome e escolha o tipo (carrossel, divulgação de vídeo, quiz ou enquete). Na lista, cada post tem Renomear e Apagar (vai para a lixeira, com confirmação).
2. **Conteúdo** (salvo sozinho em disco): carrossel com 2 a 10 cards (tipo, título, texto, itens, autor, chamada, imagem; dá para reordenar e remover); divulgação com título, imagem, chamada, selo e cards extras; quiz e enquete com pergunta, 2 a 4 opções, imagem por opção, resposta certa e gabarito (quiz). Depois, aparência (cor do neon, fundo, pose do personagem), legenda e hashtags.
3. **Imagens do post**: biblioteca só deste post (PNG, JPG ou WEBP). Importe do computador (seletor nativo), envie pelo navegador, solte arquivos na seção ou use **Usar mídia de um projeto** (copia imagens de um projeto de vídeo, com os mesmos direitos). Cada imagem tem direitos (pendentes bloqueiam a geração) e pode ser removida.
4. **Projeto de vídeo vinculado** (opcional): só serve para puxar a thumbnail da divulgação e o personagem do projeto. Sem vínculo o post sai sem o personagem.
5. **Gerar post**: valida as regras, renderiza com o kit e mostra a grade de prévias 1080×1080. Quiz e enquete aparecem em dois pacotes rotulados (YouTube e Instagram/Facebook). Há botões para abrir a pasta dos arquivos e copiar a legenda. Se você editar depois de gerar, a tela avisa que as imagens estão desatualizadas.

A geração é uma chamada direta (só stills, alguns segundos por card), no mesmo padrão das thumbnails, e não passa pela Fila de processamento, que é para trabalhos pesados (render de vídeo, transcrição, voz).

### Onde ficam os arquivos

```
<dados>/posts/<id>/          (dev: .contentlab/posts; instalado: pasta de dados do app)
  post.json                  tipo, conteúdo, vínculo opcional, imagens e o que foi gerado
  midias/                    biblioteca de imagens do post
  output/                    PNGs, legenda.txt e pacotes: é daqui que você publica
  previas/                   versões de 320 px para conferir no tamanho do celular
```

## Ferramentas MCP

| Ferramenta | Para quê |
|---|---|
| `post_list` | lista os posts; com `id`, devolve o post inteiro (conteúdo, imagens e ids, arquivos gerados) |
| `post_media_import` | `postId`, `sources` (caminhos do computador) e/ou `fromProject: { path, mediaIds }`, `rights`, `obra`; devolve o id de cada imagem |
| `post_generate` | cria (sem `postId`, com `nome`) ou atualiza um post e gera; `path` opcional vincula um projeto de vídeo |

Campos de `post_generate` (além de `postId`, `path` e `nome`):

| Campo | Para quê |
|---|---|
| `tipo` | `carrossel`, `divulgacao`, `quiz` ou `enquete` (obrigatório em post novo) |
| `cards` | carrossel: 2 a 10 cards `{ card, titulo, texto, itens, autor, midia, midiaFundo, selo, chamada, tom, fundo, pose }`; divulgação: cards extras depois do principal |
| `titulo`, `video` | divulgação: título curto e origem da imagem (`video.midia` da biblioteca do post, ou `video.thumbnail` A/B do projeto vinculado) |
| `pergunta`, `opcoes`, `gabarito`, `gabaritoCard` | quiz e enquete: 2 a 4 opções `{ texto, midia?, correta? }` |
| `legenda`, `hashtags` | vão para `legenda.txt` |
| `tom`, `fundo`, `pose`, `humor` | visual (tom: amarelo, vermelho, azul, branco, verde; fundo: solido, espiral, quadrinhos, gradiente, grade-neon) |

Os campos de conteúdo enviados substituem o conteúdo salvo do post (a tela acompanha em até 3 s se não houver edição pendente). `midia` é o id de uma imagem da biblioteca do post (ou, com projeto vinculado, de uma mídia dele).

Limites validados, com erro claro: carrossel de 2 a 10 cards; quiz e enquete de 2 a 4 opções; quiz com exatamente uma correta; texto de opção até 30 caracteres no quiz e 36 na enquete (limites do YouTube quando a opção tem imagem); títulos até 70 e textos até 220 caracteres; direitos pendentes e mídia ausente bloqueiam.

Tipos de card (`card` no kit, composição `KitPost`): `capa`, `conteudo`, `lista`, `citacao`, `fecho` (carrossel), `divulgacao`, `quiz-pergunta`, `quiz-opcao`, `quiz-gabarito`, `enquete-pergunta`, `enquete-opcao`. Todos aparecem na aba Documentação (seção Posts 1:1) e em `motion_kit.posts`.

## Saída

```
<pasta do post>/output/
  01-capa.png … NN-fecho.png            carrossel e divulgação
  legenda.txt                           legenda + hashtags (+ texto do quiz)
  pacote-youtube/                       quiz e enquete: pergunta.png, opcao-A.png…, texto-youtube.txt
  pacote-instagram-facebook/            quiz e enquete: 01-pergunta.png, 02-opcao-A.png…, NN-gabarito.png (opcional)
<pasta do post>/previas/*-celular.png   versões de 320 px para conferir
```

Quiz e enquete geram dois pacotes porque só o YouTube tem votação nativa: no `pacote-youtube`, o criador monta o quiz/enquete na plataforma (a pergunta, uma imagem por opção e o texto de `texto-youtube.txt`). No `pacote-instagram-facebook`, as imagens levam a chamada "comenta a resposta".

## Imagem de cada resposta

O agente deve escolher entre as imagens da biblioteca do post (`post_list` com `id`) e passar `midia` em cada opção. Se faltar, o quiz usa uma heurística: casa as palavras da opção (peso 3) e da pergunta (peso 1) com o nome do arquivo e a obra das imagens do post (só usa as do projeto vinculado se o post não tem imagens); sem casamento, usa a próxima imagem livre. Nunca repete imagem, ignora mídias com direitos pendentes, e devolve `escolhasAutomaticas` com o motivo de cada escolha para conferir (a tela mostra a lista). O Content Lab não guarda descrição de imagem: por isso nomes de arquivo descritivos (`batman-1940.jpg`) ajudam.

## Pesquisa (dez/2026)

- YouTube Comunidade (ajuda oficial, https://support.google.com/youtube/answer/7124474): até 10 imagens por post (16 MB, JPG, PNG, GIF ou WEBP); proporção sugerida 1:1, que é como a imagem aparece no feed; enquete de texto com até 4 opções de 65 caracteres; enquete de imagem com até 4 imagens e legenda de até 36 caracteres; quiz com até 4 respostas (80 caracteres, 30 se tiver imagem), uma certa e explicação de até 500 caracteres.
- Instagram: carrossel de até 20 itens no app (10 pela API do Meta); aceita 1:1, 4:5 e 1,91:1, e o primeiro item define o corte dos demais (https://developers.facebook.com/docs/instagram-platform/content-publishing/ e https://www.macrumors.com/2024/08/08/instagram-20-photos-carousel-posts/). 1:1 é aceito sem corte. Facebook: não consegui confirmar a página oficial pela busca; 1:1 é amplamente aceito, mas não foi verificado.
- API do YouTube: `activities.insert` foi descontinuada; `posts.insert` (https://developers.google.com/youtube/data/reference/rest/v3/posts/insert) existe só em piloto para parceiros aprovados, com disponibilidade geral prevista para 2027. Não há como criar post da Comunidade pela API pública, então o Content Lab gera os arquivos e o criador publica. Quiz e enquete nativos não são criados por API.
- Padrões de carrossel e quiz que guiaram o desenho (práticas gerais, sem fonte única): capa com gancho curto e forte; uma ideia por card; numeração e seta "arrasta" para puxar o próximo; último card com chamada (seguir, comentar, salvar); texto legível no celular; pergunta de quiz curta com resposta que pede opinião no comentário.

## Exemplos

Gerados com mídias de demonstração e um personagem de exemplo, conferidos em 320 px (`docs/posts-exemplos/`):

![capa](posts-exemplos/carrossel-01-capa.png) ![conteudo](posts-exemplos/carrossel-02-conteudo.png) ![lista](posts-exemplos/carrossel-03-lista.png) ![citacao](posts-exemplos/carrossel-04-citacao.png) ![fecho](posts-exemplos/carrossel-06-fecho.png)
![divulgacao](posts-exemplos/divulgacao.png) ![quiz pergunta](posts-exemplos/quiz-instagram-01-pergunta.png) ![quiz opcao](posts-exemplos/quiz-instagram-02-opcao-A.png) ![quiz gabarito](posts-exemplos/quiz-instagram-06-gabarito.png) ![quiz youtube](posts-exemplos/quiz-youtube-opcao-A.png) ![enquete](posts-exemplos/enquete-instagram-01-pergunta.png) ![enquete opcao](posts-exemplos/enquete-instagram-02-opcao-A.png)
