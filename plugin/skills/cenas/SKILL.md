---
name: cenas
description: "Use para criar ou melhorar uma cena, variante, extra ou transição no código do kit de motion do Content Lab."
---

# Criar cenas do kit

O código fica em `src/motion/kit/`. A cena de referência é `elencoCinema`. Para **usar** cenas em um vídeo, a skill é `operar`.

1. Procurar cena parecida (`motion_kit` sem parâmetros) e preferir variante a cena nova.
2. Ler a cena mais próxima e os helpers citados em [animação](references/animacao.md). Não abrir o kit inteiro.
3. Mexer nos lugares de [arquivos](references/arquivos.md).
4. Testar com `npx vitest run src/motion` e olhar início, meio e fim em 16:9 e 9:16.
5. Se algo piscar, listrar ou falhar no teste, ver [armadilhas](references/armadilhas.md).

## Receita visual

Toda cena nova precisa de:

1. **Câmera virtual que se move de verdade.** Entra com estouro ou antecipação (`anticipate`, `pop`), empurra devagar durante a cena, troca de foco e dá soco nos impactos. Nunca parada.
2. **2.5D com parallax.** Fundo, meio e frente em planos separados, com velocidades e escalas diferentes. O `Background` já vai para um plano próprio.
3. **Luz de cinema** com `LuzCinema` (`fx.tsx`): luz-chave de um lado, contraluz e vinheta com sombra de baixo. **Halftone nunca por cima do texto ou do personagem**: ele só existe nos fundos (a `LuzCinema` vem com `halftone` desligado). Os `flashes` acompanham as trocas.
4. **Disney:** antecipação, aceleração e frenagem, overshoot, squash e stretch no pouso. Nada linear.
5. **Neon de UMA cor** (`TextoBrilho`) junto do assunto. Sem gradiente, extrusão ou contorno duplo.
6. **Identidade de HQ:** halftone, Anton e as cores do kit. As cores do personagem ficam para o glitch.
7. **Sem caixa preta** atrás de título, nome ou carimbo. Só a `frase` tem caixa, com borda colorida.
8. **Vinheta** e partículas de poeira ou luz em deriva, para dar ar. Com mídia de obra, o preto fica **em volta** (sala, faixas, vinheta) e nada escurece ou tinge a mídia por cima; a força da vinheta vem de `vinhetaObra` (`fx.tsx`, também `obra` na `LuzCinema`): desenho mais suave que filme e série. Referência: `luz-sombra.tsx`.
9. **16:9 e 9:16 desenhados à parte.** No vertical, o conteúdo fica entre 12% e 72% da altura.

## Checklist de pronto

- [ ] Componente com câmera, 2.5D, `LuzCinema`, Disney e sem caixa preta; texto neon de uma cor.
- [ ] Movimento rápido com `Rastro`; nenhum movimento linear.
- [ ] Mídia da obra pelo helper de `stage.tsx`, para o espelhamento valer.
- [ ] Registrado em `SCENES` e em `MOTION_SCENES`.
- [ ] Catálogo com `uso`, `props`, `exemplo`, `som` e `previa.segundos` longo o bastante para mostrar a cena inteira (15 s ou mais em cenas de roteiro); variantes com exemplo próprio.
- [ ] Exemplo que funciona com `withDemoMedia`, conferido na aba Documentação.
- [ ] Testes: registro, contrato, catálogo e o comportamento principal (entra, move, sai).
- [ ] Verificação visual em 16:9 **e** 9:16: quadros do `MotionRenderer.stills` ou o app. Olhar início, meio e fim.
- [ ] `npm run check` passa (testes e build).
- [ ] Sem nome legado, alias ou compatibilidade com plano antigo. Cena substituída sai do kit, do contrato e do catálogo.
- [ ] Grupo da cena em `src/motion/kit-query.js`; `docs/MOTION.md` atualizado. Se mudar quando usar a cena no canal, ajustar a skill `edicao` do Diazverso.
- [ ] Commit na `main`.
