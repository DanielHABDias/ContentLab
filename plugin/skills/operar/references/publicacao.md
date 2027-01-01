# Publicar e agendar

Ative com `contentlab_tools` → `activate: "publicacao"`. Publicar é público e difícil de desfazer.

1. `publish_accounts`. Conta faltando: peça à pessoa para rodar `node scripts/publish-setup.mjs` no PC dela. Nunca peça senha ou token no chat.
2. Confira o vídeo renderizado e as descrições de cada rede (`packaging`, `packaging.meta`, `packaging.tiktok`).
3. `publish_plan` com as redes e, se for agendar, `at` com fuso. Mostre o plano inteiro: redes, textos, horário, privacidade, "para crianças", conteúdo sintético e avisos. Em vídeo com voz ou imagem de IA realista, pergunte sobre `syntheticMedia`.
4. Só depois do OK explícito a **esse plano**: `publish_start` com os mesmos campos, `planId` e `userApproved: true`. Modo autônomo de produção não vale como aprovação para publicar.
5. `publish_status` uma vez e informe o resultado por rede.

- `uncertain`: a rede pode ter publicado. Peça para conferir lá antes de qualquer `again: true`.
- `missed`: o app estava fechado na hora; combine outro horário.
- YouTube e Facebook agendam na própria rede. Instagram e TikTok dependem do PC ligado e do app aberto.
- TikTok sem publicação automática: a pessoa confere a janela e clica em Publicar.
