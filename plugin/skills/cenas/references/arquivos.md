# Onde mexer

Os caminhos são relativos à raiz do Content Lab; arquivos citados só pelo nome ficam em `src/motion/kit/`.

| O quê | Arquivo |
|---|---|
| Componente da cena | um arquivo `.tsx` em `src/motion/kit/`, com `export const SCENES_<GRUPO>` |
| Registro | mapa `SCENES` em `scenes.tsx` |
| Contrato | `MOTION_SCENES` em `src/core/contracts.js`. Beat ou plano novo: `motionBeatSchema`/`motionPlanSchema` e o zod do `motion_plan_set` em `src/adapters/mcp-server.js` |
| Catálogo | `catalog.json`: `cenas.<nome>` com `uso`, `props`, `exemplo` (mídias como `media:<nome>`), `previa.segundos`, `som` e `variantes` (prévia `cena:variante`). Extras em `extras`; transições em `transicoes.tipos` |
| Prévia na Documentação | `src/server/brand-docs.js` (`withDemoMedia` troca `media:*` pelas imagens de demonstração; `recorte`, `personagem` e `grupo` viram PNG recortado) e `src/ui/KitPreview.jsx` |
| Mídia da obra | `Img`, `Media` e `useAsset` de `stage.tsx`. Eles espelham filme, desenho e série sozinhos. Nunca usar o `Img` do `remotion` direto |
| Transição entre beats | `passagens.tsx` (`PassagemBeat`, `passagemDe`, `DURACAO_TRANSICAO`, `quadrosTransicao`); a duração de cada uma vem de `duracaoTransicao` do beat (0,15–3 s, no máximo 75% do beat). Animação interna da transição sempre proporcional a `quadros`, nunca em quadros fixos |
| Plano automático | `src/server/motion-planner.js` |
| Testes | `*.test.jsx` em `src/motion/kit/` (jsdom, `useCurrentFrame` mockado). Seguir `movimento.test.jsx` e `cinema-lote1.test.jsx` |
| Documentação do app | `MOTION.md` em `docs/` |
| Consulta do agente | `src/motion/kit-query.js`: toda cena entra em `GRUPOS_CENAS` e todo fundo em `FUNDOS_USO` (o teste cobra) |
| Uso de cada som | `SFX_USE` em `src/server/brand-docs.js` |
