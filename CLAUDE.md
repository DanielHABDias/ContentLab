# Content Lab

App local que produz vídeos: ideia, roteiro, mídia, narração, edição, render e entrega. A interface, a linha de comando e o MCP usam o mesmo núcleo. O app é neutro: marca, personagem e regra editorial ficam nos projetos e nas referências fornecidas.

**Produzir um vídeo:** skill `operar` do plugin em `plugin/`. **Criar cena do kit:** skill `cenas`. O resto deste arquivo é para mexer no código.

## Onde procurar

| Área | Código | Documento | Teste |
| --- | --- | --- | --- |
| MCP e CLI | `src/adapters/` | `docs/MCP.md`, `docs/MCP-MEDIA.md` | `npx vitest run src/adapters` |
| Kit de motion | `src/motion/` | `docs/MOTION.md`, `docs/MOTION-KNOWLEDGE.md`, `docs/CENAS_AUTORAIS.md`, `docs/MOTION-NARRATIVE.md`, `docs/MOTION-EDITORIAL.md`, `docs/ESTILO_HQ.md` | `npx vitest run src/motion` |
| Render e prévia | `src/render/` | `docs/RENDER_E_PREVIEW.md` | `npx vitest run src/render` |
| Voz e áudio | `src/audio/` | `docs/NARRACAO_E_VOZ.md` | `npx vitest run src/audio` |
| Mídia e transcrição | `src/media/` | `docs/MIDIA_E_TRANSCRICAO.md` | `npx vitest run src/media` |
| Timeline | `src/timeline/` | `docs/TIMELINE_E_COMPONENTES.md` | `npx vitest run src/timeline` |
| Roteiro, projeto, fila | `src/core/` | `docs/ROTEIRO.md`, `docs/FORMATO_CONTENTLAB.md` | `npx vitest run src/core` |
| Drive e Sheets | `src/integrations/` | `docs/GOOGLE-DRIVE.md` | `npx vitest run src/integrations` |
| Pacotes | `src/package/` | `docs/FORMATO_CONTENTLAB.md` | `npx vitest run src/package` |
| Troca de rosto | `src/face-swap/` | `docs/TROCA_DE_ROSTO.md` | `npm run qa:face-swap` |
| Interface | `src/ui/`, `src/main.jsx` | | `npm run build` |
| Servidor, instalação, atualização | `src/server/`, `src/setup/`, `src/update/`, `scripts/` | `docs/DISTRIBUICAO.md`, `docs/SEGURANCA_E_PRIVACIDADE.md` | `npx vitest run src/server` |

## Regras

- Achar com `git ls-files` e `git grep -n` antes de abrir; ler definição, um chamador e um teste. `src/ui/App.jsx`, `src/server/production-operations.js` e `src/motion/kit/catalog.json` são enormes: ler por trecho.
- Fora da busca: `node_modules/`, `dist/`, `output/`, `release/`, `.contentlab/`, `.tools/` e mídia.
- Rodar o teste da área; antes de entregar, `npm run check 2>&1 | tail -30`.
- Não tocar em projetos, `licenses/`, `data/` nem nas chaves de release sem pedido.
- `halftone` é o pontilhado que já se chamou "papel". `papel` e `papel-dobras` são outros fundos.
- Cena, fundo ou som novo também entra em `src/motion/kit-query.js`.
- Usar branch dedicada para revisão. Mudou o plugin: subir a versão em `plugin/.claude-plugin/plugin.json` e rodar `python3 plugin/scripts/validar.py`.
