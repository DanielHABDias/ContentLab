# Princípios de animação

| Princípio | Helper do kit | Regra na cena |
|---|---|---|
| Easy in/out | `ease`, `pop`, `slide`, `anticipate` (`fx.tsx`), `curvaEmpurrao`, `curvaRevela` (`movimento.tsx`) | Todo `interpolate` de posição, escala ou rotação leva `easing`, ou é uma sequência de keyframes com overshoot. |
| Motion blur | `Rastro` / `useRastro` (`movimento.tsx`) | Calcular a posição em `f` e em `f - 1` e passar a diferença como `dx`/`dy`. |
| Pullback | `CameraQuadro` e `resolverCamera` (`cinema.tsx`) | Começar no detalhe e abrir para revelar. |
| Parallax | planos com fator `d`, como o `plano(d)` do `hudGame` | O fundo anda menos que a frente. |
| Match cut / track match | `transicao: "janela"` (`passagens.tsx`), `saida: "mergulho"` do título | A forma que sai continua na que entra. |
| Wipe | `transicao: "empurrar"` | Passagem entre beats; a cena não precisa simular. |
| Glitch | `GlitchPersonagem` (`movimento.tsx`), paleta `PALETA_GLITCH` | Só em erro ou virada. |
| Mask reveal | `MascaraSobe` (`movimento.tsx`) | A palavra sobe de trás de uma linha. |
| Split text | `useTemposFala` e `itemAtual` (`movimento.tsx`) | Cada palavra ou linha entra quando é falada; aceitar a prop `tempos`. |
| Tirar a cara de digital | `Film`, `TexturaAnalogica` | Já vêm na composição; não somar outro grão. |
