---
name: cenas
description: "Manutenção técnica do Content Lab somente quando solicitada. Amplie os componentes Remotion ou os presets do kit em código."
---

# Criar cenas do kit

O código fica em `src/motion/kit/`. A cena de referência é `elencoCinema`. Para **usar** cenas em um vídeo, a skill é `operar`.

1. Consultar `motion_components` e `motion_kit`. Para blocos novos, atualizar `src/motion/layers.js` e `src/motion/kit/livre.tsx` juntos.
2. Ler a cena mais próxima e os helpers citados em [animação](references/animacao.md). Não abrir o kit inteiro.
3. Mexer nos lugares de [arquivos](references/arquivos.md).
4. Testar com `npx vitest run src/motion` e olhar início, meio e fim em 16:9 e 9:16.
5. Se algo piscar, listrar ou falhar no teste, ver [armadilhas](references/armadilhas.md).

## Compatibilidade

Preserve nomes e contratos de planos anteriores. Cadastre presets novos conforme a tabela de arquivos. Valide propriedades por lista permitida, resolva mídia por ID com stage e derive animações do quadro. Teste o catálogo, entradas inválidas, reabertura e transições. As técnicas de animação são opcionais conforme a direção recebida. Confira legibilidade e áudio antes de relatar o resultado.
