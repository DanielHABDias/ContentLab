# Posts 1:1 (carrossel, divulgação, quiz e enquete)

Posts não são vídeos: são imagens para a Comunidade do YouTube, o Instagram e o Facebook. O Content Lab **só gera os arquivos** (PNG, legenda e texto do quiz); quem publica é o criador, manualmente.

## Formato único: 1:1 (1080×1080)

O mesmo arquivo serve às três plataformas. O texto fica dentro de uma margem segura de 90 px e a vinheta de bordas pretas esconde o resto. Não há 16:9, 9:16 nem 4:5.

## Ferramenta MCP: `post_generate`

Campos principais (além de `path`):

| Campo | Para quê |
|---|---|
| `tipo` | `carrossel`, `divulgacao`, `quiz` ou `enquete` |
| `nome` | nome da pasta em `output/posts/<nome>/` |
| `cards` | carrossel: 2 a 10 cards `{ card, titulo, texto, itens, autor, midia, midiaFundo, selo, chamada, tom, fundo, pose }`; divulgação: cards extras depois do principal |
| `titulo`, `video` | divulgação: título curto e origem da imagem (`video.thumbnail` A/B ou `video.midia`; padrão: thumbnail A do projeto) |
| `pergunta`, `opcoes`, `gabarito`, `gabaritoCard` | quiz e enquete: 2 a 4 opções `{ texto, midia?, correta? }` |
| `legenda`, `hashtags` | vão para `legenda.txt` |
| `tom`, `fundo`, `pose`, `humor` | visual (tom: amarelo, vermelho, azul, branco, verde; fundo: solido, espiral, quadrinhos, gradiente, grade-neon) |

Limites validados, com erro claro: carrossel de 2 a 10 cards; quiz e enquete de 2 a 4 opções; quiz com exatamente uma correta; texto de opção até 30 caracteres no quiz e 36 na enquete (limites do YouTube quando a opção tem imagem); títulos até 70 e textos até 220 caracteres; direitos pendentes e mídia ausente bloqueiam.

Tipos de card (`card` no kit, composição `KitPost`): `capa`, `conteudo`, `lista`, `citacao`, `fecho` (carrossel), `divulgacao`, `quiz-pergunta`, `quiz-opcao`, `quiz-gabarito`, `enquete-pergunta`, `enquete-opcao`. Todos aparecem na aba Documentação (seção Posts 1:1) e em `motion_kit.posts`.

## Saída

```
output/posts/<nome>/
  01-capa.png … NN-fecho.png            carrossel e divulgação
  legenda.txt                           legenda + hashtags (+ texto do quiz)
  pacote-youtube/                       quiz e enquete: pergunta.png, opcao-A.png…, texto-youtube.txt
  pacote-instagram-facebook/            quiz e enquete: 01-pergunta.png, 02-opcao-A.png…, NN-gabarito.png (opcional)
output/previas/post-<nome>-*-celular.png   versões de 320 px para conferir
```

Quiz e enquete geram dois pacotes porque só o YouTube tem votação nativa: no `pacote-youtube`, o criador monta o quiz/enquete na plataforma (a pergunta, uma imagem por opção e o texto de `texto-youtube.txt`). No `pacote-instagram-facebook`, as imagens levam a chamada "comenta a resposta".

## Imagem de cada resposta

O agente deve escolher com `media_list` e `media_search` e passar `midia` em cada opção. Se faltar, o quiz usa uma heurística: casa as palavras da opção (peso 3) e da pergunta (peso 1) com o nome do arquivo, a obra e a origem das mídias do projeto; sem casamento, usa a próxima imagem livre. Nunca repete imagem, ignora slides, thumbnails, fundos, personagem e mídias com direitos pendentes, e devolve `escolhasAutomaticas` com o motivo de cada escolha para conferir. O Content Lab não guarda descrição de mídia: por isso nomes de arquivo descritivos (`batman-1940.jpg`) ajudam.

## Pesquisa (dez/2026)

- YouTube Comunidade (ajuda oficial, https://support.google.com/youtube/answer/7124474): até 10 imagens por post (16 MB, JPG, PNG, GIF ou WEBP); proporção sugerida 1:1, que é como a imagem aparece no feed; enquete de texto com até 4 opções de 65 caracteres; enquete de imagem com até 4 imagens e legenda de até 36 caracteres; quiz com até 4 respostas (80 caracteres, 30 se tiver imagem), uma certa e explicação de até 500 caracteres.
- Instagram: carrossel de até 20 itens no app (10 pela API do Meta); aceita 1:1, 4:5 e 1,91:1, e o primeiro item define o corte dos demais (https://developers.facebook.com/docs/instagram-platform/content-publishing/ e https://www.macrumors.com/2024/08/08/instagram-20-photos-carousel-posts/). 1:1 é aceito sem corte. Facebook: não consegui confirmar a página oficial pela busca; 1:1 é amplamente aceito, mas não foi verificado.
- API do YouTube: `activities.insert` foi descontinuada; `posts.insert` (https://developers.google.com/youtube/data/reference/rest/v3/posts/insert) existe só em piloto para parceiros aprovados, com disponibilidade geral prevista para 2027. Não há como criar post da Comunidade pela API pública, então o Content Lab gera os arquivos e o criador publica. Quiz e enquete nativos não são criados por API.
- Padrões de carrossel e quiz que guiaram o desenho (práticas gerais, sem fonte única): capa com gancho curto e forte; uma ideia por card; numeração e seta "arrasta" para puxar o próximo; último card com chamada (seguir, comentar, salvar); texto legível no celular; pergunta de quiz curta com resposta que pede opinião no comentário.

## Exemplos

Gerados com mídias de demonstração e o Nox, conferidos em 320 px (`docs/posts-exemplos/`):

![capa](posts-exemplos/carrossel-01-capa.png) ![conteudo](posts-exemplos/carrossel-02-conteudo.png) ![lista](posts-exemplos/carrossel-03-lista.png) ![citacao](posts-exemplos/carrossel-04-citacao.png) ![fecho](posts-exemplos/carrossel-06-fecho.png)
![divulgacao](posts-exemplos/divulgacao.png) ![quiz pergunta](posts-exemplos/quiz-instagram-01-pergunta.png) ![quiz opcao](posts-exemplos/quiz-instagram-02-opcao-A.png) ![quiz gabarito](posts-exemplos/quiz-instagram-06-gabarito.png) ![quiz youtube](posts-exemplos/quiz-youtube-opcao-A.png) ![enquete](posts-exemplos/enquete-instagram-01-pergunta.png) ![enquete opcao](posts-exemplos/enquete-instagram-02-opcao-A.png)
