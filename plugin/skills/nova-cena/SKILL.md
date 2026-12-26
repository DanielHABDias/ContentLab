---
name: nova-cena
description: "Fluxo: criar uma cena nova no kit de motion do Content Lab."
argument-hint: "[ideia ou referência]"
disable-model-invocation: true
---

# Nova cena: $ARGUMENTS

Seguir na ordem. **PARAR** quer dizer mostrar, perguntar e encerrar o turno.

1. Confirme que a solicitação é estender o kit. Para montar apenas um vídeo, use `contentlab:operar`.
2. Descrever em 6 linhas: função, o que entra e sai, movimento, som, 16:9 e 9:16. **PARAR:** aprovar.
3. Agente `criador-de-cenas`, com a descrição aprovada.
4. Abrir os quadros de início, meio e fim nas duas proporções. **PARAR:** aprovar, ajustar ou descartar.
5. `npm run check 2>&1 | tail -30`, relatar testes e diff.
