# Roteiro no Content Lab

`creative_write` com `script.chapters` cria a primeira versão. Capítulo: `id`, `title`, `blocks`. Bloco: `id`, `type`, `title`, `text`.

| `type` | Conteúdo | Vai para a voz? |
| --- | --- | --- |
| `narration` | Só a fala | Sim, um take por bloco |
| `scene` | Cena da obra e som original, sem narrador | Não |
| `direction` | Instrução visual | Não |

Fontes ficam em `script.sources`. Títulos nunca são narrados. Usar quantos capítulos a história pedir.

**Mudar um trecho:** `script_get` devolve a revisão; `script_edit` recebe `baseRevision`, `operations` e `dryRun` opcional. Operações: `chapter.add/update/remove/move` e `block.add/update/remove/move`, com IDs estáveis e `beforeId` para a posição (sem ele, vai para o fim).

```json
{ "path": "/pasta/do/projeto", "baseRevision": 7,
  "operations": [{ "op": "block.update", "blockId": "fala_origem", "changes": { "text": "Nova fala." } }] }
```

Mudar a fala exige novo take; renomear ou mover mantém o áudio. Na gravação, a pessoa lê as falas por capítulo; **Abrir roteiro em outra aba** serve para a segunda tela, e **Atualizar roteiro** recarrega depois de uma edição.

Áudio tratado fora do app precisa ser importado e montado de novo para atualizar mídias e tempos.
