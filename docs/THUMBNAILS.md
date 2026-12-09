# Palavra cenográfica (SCENIC_TYPE)

No editor de thumbnails, escolha **Layout → Palavra cenográfica**. Digite uma palavra em **Texto**: a prévia e o PNG usam a mesma composição, fonte e geometria. O editor começa com Saira Extra Condensed Black; a família é uma aproximação visual, não uma identificação da fonte original das referências. Teko e Bebas Neue também ficam disponíveis para comparação. Os arquivos originais e suas licenças SIL OFL 1.1 ficam em `assets/kit/fonts/`.

O modelo preenche 97% da largura. Na receita sem parâmetros, a altura das maiúsculas chega a 67% do quadro; acentos e descendentes mantêm toda a tinta entre 2% e 78% da altura. A largura é calculada pelos limites reais de cada glifo, com espaçamento óptico constante. A compressão horizontal mínima é 0,32 para Teko e 0,4 para as outras famílias, em relação à escala vertical. Palavras que não cabem geram uma mensagem para encurtar, no editor e na API, sem cortar letras ou remover acentos. Apenas letras latinas suportadas pela fonte são aceitas; espaços, barras e pontuação não são parte deste modelo.

O preenchimento vai da cor temática ao branco, atrás do recorte, sem contorno frontal ou neon. Escolha um PNG recortado em **Imagem em destaque**, uma cena em **Cenário ao fundo** e ajuste posição/tamanho do recorte. A palavra se adapta automaticamente; a leitura com o personagem por cima precisa de conferência visual.

Quatro letras usam dois blocos de duas por padrão. Em outras palavras, a separação é opcional: **Separar depois da letra** e **Espaço entre os blocos**. Zero desliga a separação. O espaço também participa do limite de compressão.

Receita para API/MCP (`thumbnails_generate`):

```json
{
  "label": "B",
  "layout": "cenografico",
  "text": "EGOÍSTA",
  "tone": "azul",
  "mediaId": "<recorte-PNG>",
  "backgroundMediaId": "<cenário>",
  "background": "cena",
  "zoom": 1,
  "scenicType": { "font": "saira", "height": 0.68, "bottom": 0.78, "splitAt": 3, "gap": 0.24, "omitAccents": true, "colorUntil": 0.63, "glow": 0.28, "shadow": true },
  "subject": { "x": 90, "y": 8, "width": 950, "height": 720 },
  "backgroundEffects": { "blur": 6, "brightness": 0.45, "saturation": 0.7, "vignette": 0.4 }
}
```

As métricas em `src/core/scenic-type-metrics.json` correspondem à tinta de cada família e peso disponível, a 1000 px. O SHA-256 vincula as métricas ao arquivo da fonte. O desenho posiciona cada glifo explicitamente, sem kerning ou ligaturas do navegador. Ao substituir a fonte, regenere as métricas e confira PNG e prévia em 1280/1920, 320 e 160 px.

Ao revisar apenas B, envie somente essa variante. A receita salva e `renderedMediaId` permitem reabrir a composição editável; A, títulos e mídias anteriores devem ser preservados.

## Refinamento de tipografia e luz

A receita pode escolher `scenicType.font`: `teko`, `saira` (Saira Extra Condensed Black) ou `bebas-neue`. Todas incluem a licença OFL junto ao arquivo original. Fontes e pesos diferentes usam tabelas próprias de tinta dos glifos. Teko aceita pesos 400, 500, 600 e 700; Saira usa 900; Bebas Neue usa 400. O limite de compressão é .32 para Teko e .4 para as demais.

`height` ajusta a altura das maiúsculas e `bottom` a base. `compactAccents` desenha o corpo da letra e a marca acima separadamente, usando o mesmo glifo original completo para o acento, com escala de .4 e intervalo de 12 unidades/1000. Isso permite alongar as maiúsculas sem perder o acento. `colorUntil` controla onde a cor começa a transitar para o branco (.63 mantém a cor até 63%); `glow` adiciona brilho suave só na parte colorida; `shadow` habilita sombra discreta no texto e separação mais definida em volta do recorte. Todos os controles fazem parte da receita e funcionam na prévia e no PNG.

A opção `omitAccents` omite apenas as marcas diacríticas na arte, por escolha editorial explícita. Não substitui a palavra: EGOÍSTA vira EGOISTA. No editor, o controle é **Não mostrar acentos**.

## Iluminação do recorte

Em **Cor e filtro → Iluminação do recorte**, `subjectLighting` equilibra um PNG usando sua transparência original. `exposure` ajusta a exposição; `key` uma luz frontal suave; `fill` abre sombras; `rim` equilibra as bordas frias e quentes; `softness` suaviza levemente a textura. O tratamento preserva os pixels do rosto, a pose e a fonte da imagem. Ele não é reconstrução ou aumento real de resolução. O fundo e o texto ficam fora dessa iluminação. Sem a opção, o comportamento anterior é preservado.

## Editor e modelos

O seletor oferece apenas `cenografico`, `palavra` e `hq`. Receitas antigas continuam legíveis para preservar produções. Ao abrir A ou B, o editor mostra o PNG atualmente vinculado, sem reprocessar. Só exibe a composição de prévia após uma mudança; comparar mostra a atual. Receita só é reaproveitada se `renderedMediaId` corresponde ao vínculo; caso contrário, parte da imagem pronta. Modo imagem importada não reaplica o contraste e saturação do assunto. Cancelar descarta o rascunho.

Em HQ, `mediaId` é a cena principal à direita; `mediaIdB` é a cena de apoio à esquerda, com opacidade e máscara suaves. Sem segunda mídia, o quadro principal ocupa a tela. Caixas seguem em camada própria.

Nos três modelos, `humor`/`pose` ativam o personagem importado e `characterCorner` escolhe esquerda/direita. O retrato mostra cabeça e no máximo mãos, corta o corpo abaixo do quadro e espelha para dentro. Nenhum personagem é adicionado automaticamente às imagens aprovadas.
