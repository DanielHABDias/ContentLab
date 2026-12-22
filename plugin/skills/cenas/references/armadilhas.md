# Armadilhas já vistas

- **Moiré:** linhas finas repetidas, de 1 a 2 px, viram listras quando a prévia reduz o vídeo. Usar gradiente senoidal e período proporcional à menor dimensão do quadro, como em `TelaTV`.
- **Catálogo em cache:** o servidor lê o `catalog.json` na partida. Reiniciar o Content Lab (`npm run dev`) para ver cena nova na Documentação ou no `motion_kit`.
- **WebGL:** o navegador embutido pode não ter WebGL. Cenas 3D (`three.tsx`) só se conferem por render headless (`gl: "swangle"`).
- **`clipPath` SVG:** dentro de `<clipPath>` só entram formas e `<text>`, nunca `<g>`. A transformação vai em cada elemento.
- **Hooks:** nunca chamar `useCurrentFrame` ou `useRastro` dentro de condição ou de JSX condicional.
- **jsdom:** o estilo é normalizado (`translate(10px, 0px)` vira `translate(10px)`; `url(#id)` ganha aspas). Escrever testes com regex tolerante.
- **Tamanho do texto:** usar `fit` de `stage.tsx`. Palavra longa no 9:16 estoura sem ele.
- **Fundo do beat:** o `Background` vai para um plano próprio (`BackgroundSlot`) na fusão fluida. Não desenhar fundo como `div` solto se ele precisa cruzar entre beats.
