# Timeline e componentes

`contentlab-timeline-v1` é a fonte de verdade compartilhada entre interface e agentes. Tracks ordenadas contêm clips de mídia, texto, forma, legenda ou componente. Fundo não é um tipo especial: é uma camada visual que pode ser movida, animada, bloqueada e removida.

Operações passam pelo `TimelineEngine`, mantêm IDs estáveis e geram undo/redo. Layouts usam coordenadas normalizadas e podem declarar variantes `16:9`, `9:16`, `1:1` e `4:5`; `anchor`, `fit` e safe areas evitam deslocamentos implícitos.

Componentes de motion design ficam numa biblioteca local com manifesto, hash, schema de props e TSX. O registro transpila a fonte, confere o hash a cada uso e aceita módulos JSX/TSX gerais de React, Remotion, Three.js e React Three Fiber. Imports de sistema, remotos ou desconhecidos e chamadas explícitas de rede/avaliação dinâmica são recusados; isso não é uma sandbox para código hostil. Build e render rodam fora do servidor principal, em processo filho com memória, concorrência e tempo limitados; o resultado transparente é cacheado por fonte, propriedades, duração e canvas. Falha devolve `COMPONENT_RENDER_FAILED` com o clip afetado, que continua editável ou removível.

O catálogo embutido (`src/timeline/components/catalog.js`) tem a **Ênfase cinética** e as 14 cenas HQ do Content Lab, em `src/timeline/components/hq/` ([ESTILO_HQ.md](ESTILO_HQ.md)). Propriedades aceitam `string`, `text` (várias linhas), `number`, `boolean`, `color` e `json` (objetos/listas). Referências `media:<id>` e `brand:<nome>` nas props viram arquivos na pasta pública do render, resolvidos com `staticFile`. Cenas ficam na trilha **Cenas**; legendas são sempre desenhadas por cima de qualquer trilha visual. Novos componentes devem ter primeiro/último frame estáveis, redução de movimento e propósito narrativo explícito. A interface também importa SRT local diretamente para clips editáveis, sem depender do caminho escondido pelo navegador.

## Autoria livre de cenas

A biblioteca não é uma lista obrigatória de animações. Use [cenas autorais](CENAS_AUTORAIS.md) para registrar código completo e renderizar mídia no projeto, inclusive 2D, 2.5D e 3D. A timeline com componentes editáveis continua disponível; no modo composição por beats, incorpore o vídeo autoral renderizado como mídia.
