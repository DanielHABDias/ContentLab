# Piloto local de catálogo e IDs

Experimento isolado (Node 22.13+ com `node:sqlite`). O banco é um índice, não é a fonte canônica. Nenhum projeto, contador Google, planilha ou arquivo de mídia é migrado.

```bash
node scripts/catalog-pilot.mjs index /tmp/contentlab-pilot.sqlite /caminho/projeto
node scripts/catalog-pilot.mjs list /tmp/contentlab-pilot.sqlite
node scripts/catalog-pilot.mjs reserve /tmp/contentlab-pilot.sqlite teste-longo long
node scripts/catalog-pilot.mjs reserve /tmp/contentlab-pilot.sqlite teste-short short 1
```

Use apenas banco isolado e caminhos de fixtures na primeira revisão. A reserva utiliza transação SQLite e chave de operação; o formato e o vínculo pai são campos separados. A sequência é local a esse banco: não garante unicidade entre máquinas ou planilhas. Não apagar reservas para reiniciar o contador.

Comparar tempo de listagem, abertura e rebuild contra a leitura JSON existente com o mesmo conjunto de projetos. Conferir campos de mídia, títulos e thumbnails com os arquivos reais; índice pode ficar desatualizado até nova indexação. O piloto não resolve a identidade pública de produções existentes, não sincroniza o banco e não altera os contratos VD/SH. A integração futura depende de uma autoridade de IDs escolhida, compatibilidade do conector e testes de migração não destrutiva.

Teste: `npx vitest run src/core/catalog-pilot.test.js`. Ainda não executado no ambiente local nesta rodada.

O campo de mídia indexado é `uri` (referência do contrato), não um caminho físico presumido.
