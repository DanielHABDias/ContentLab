# Publicar e agendar nas redes

Tudo sai do seu PC, sem serviço intermediário. Nada é enviado sem um plano aprovado por você.

| Rede | Como | Agendamento |
| --- | --- | --- |
| YouTube | API oficial | no próprio YouTube |
| Facebook (Página) | API oficial da Meta, Reels | no próprio Facebook |
| Instagram | API oficial da Meta, Reels | o Content Lab espera a hora: PC ligado e app aberto |
| TikTok | janela do navegador no TikTok Studio | idem |

**Ainda não foi testado com contas reais.** Faça o primeiro envio de cada rede com um vídeo de teste (no YouTube, `privacy: "private"`) e confira o resultado na própria rede.

## Conectar as contas (uma vez)

Os segredos ficam em `publish/` na pasta de dados do app. Não os cole na conversa com a IA.

- **YouTube:** no Google Cloud, ative a *YouTube Data API v3*, crie um cliente OAuth "Aplicativo para computador" e rode `node scripts/publish-setup.mjs youtube cliente.json`. Deixe o app OAuth "Em produção"; em "Teste" a autorização cai a cada 7 dias.
- **Facebook e Instagram:** crie um app em developers.facebook.com em modo *Live*, gere um token de **Página** de longa duração com `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic` e `instagram_content_publish`, e use o Instagram profissional ligado à Página. Salve `{"pageId":"…","pageToken":"…"}` em um arquivo, rode `node scripts/publish-setup.mjs meta arquivo.json` e apague o arquivo.
- **TikTok:** `node scripts/publish-setup.mjs tiktok` abre o navegador (Chrome ou Edge) para você entrar. Por padrão o app preenche tudo e **você clica em Publicar**. Depois de confiar, `node scripts/publish-setup.mjs tiktok --auto-post` deixa ele clicar sozinho (`--conferir` volta atrás).

## Pela IA

`contentlab_tools` com `activate: "publicacao"`, depois `publish_plan` → sua aprovação → `publish_start` → `publish_status`. Agendamentos locais podem ser cancelados com `publish_cancel`.

## Riscos e limites

- A automação do TikTok contraria os termos do serviço: há risco de bloqueio e de a tela mudar e quebrar o envio. Não há título separado nem capa.
- Resultado `uncertain`: a rede pode ter publicado. Confira lá antes de repetir; o app não repete sozinho.
- Se o app estiver fechado por mais de 1 h depois do horário, o envio vira `missed` e não sai.
- Os limites diários de cada rede continuam valendo.

A automação do TikTok se inspira em [dreammis/social-auto-upload](https://github.com/dreammis/social-auto-upload) (MIT).
