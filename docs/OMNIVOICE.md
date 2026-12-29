# OmniVoice GGUF Q8 no Content Lab (experimental)

**Finalidade:** teste privado não comercial. A versão Q8 escolhida no teste é
publicada sob CC-BY-NC-4.0, com termos adicionais dos componentes Higgs Audio 2 /
Meta Llama 3. Não existe autorização verificada para uso comercial dos pesos e
a composição de licenças está incompleta. Não usar em canais monetizados, nem
para gerar ativos comerciais. A integração não inclui, baixa nem redistribui
pesos ou código do VoiceStudio. O modelo VoxCPM2 continua disponível, separado.

## Por que ficou bom

O aplicativo [VoiceStudio v0.6.3](https://github.com/debpalash/VoiceStudio/tree/v0.6.3) (AGPL-3.0)
é a interface e pipeline; o motor sintetiza áudio local com
[omnivoice.cpp](https://github.com/ServeurpersoCom/omnivoice.cpp/tree/040c8b344d8c670ce1475194751d119b5ef82c78).
Ele usa tokens acústicos do codec Higgs Audio e a rede OmniVoice para prever
a fala alvo, em vez de colar palavras ou treinar de novo um modelo por pessoa.
A amostra autorizada e sua transcrição exata condicionam timbre e prosódia.
Sem amostra, a instrução por tags define uma voz sintética.

O release usa a revisão [361609388ae572a820d085185bbbe2a2aac4b30e](https://huggingface.co/Serveurperso/OmniVoice-GGUF/tree/361609388ae572a820d085185bbbe2a2aac4b30e)
de ambas as partes Q8_0: base (656.395.008 bytes, SHA-256
`2882d887921798aea13d45236556bdf8012842ab6f8cd2690943eead6289f298`) e
tokenizer (288.889.600 bytes, SHA-256
`75204fa566a8e30984e7a1066da6557184c9fd099c8f1bc0cb5b9415edfec255`).
VoiceStudio verifica seu runtime distribuído e resolve o par da revisão
fixada. O adaptador verifica a versão exata, par selecionado/instalado/em uso
e licença aceita, via API; **não calcula novamente o SHA-256 dos arquivos do
outro aplicativo**.

O preset aprovado `Portuguese Explainer` usa `male, young adult, moderate pitch`
sem uma voz humana de referência. Ambos os modos usam a mesma geração
`omnivoice-gguf`: seed 42, 32 passos de decodificação MaskGIT, speed 1, denoise
e pré-processamento padrão; 800 caracteres por bloco, crossfade de 50 ms
quando há divisão; processamento final `broadcast` (trim, mastering, DSP,
pico -2 dBFS). O Content Lab usa a API local do VoiceStudio e **não reimplementa
DSP por aproximação**, nem incorpora seu código AGPL-3.0. O WAV retornado
24 kHz mono é convertido apenas para WAV 48 kHz mono, formato padrão das
narrações/filas. Não aplicamos uma segunda normalização. Mesma configuração
não implica identidade bit a bit entre GPUs ou versões.

## Instalar e conectar (Windows/Linux/macOS suportados pelo motor)

1. Instale o [release 0.6.3 oficial](https://github.com/debpalash/VoiceStudio/releases/tag/v0.6.3).
   Siga o assistente do próprio aplicativo; não instale de fontes desconhecidas.
2. Em Settings/Models selecione **OmniVoice GGUF** e fixe **Q8_0** (não Auto),
   baixe o par de pesos e aceite os termos no próprio VoiceStudio depois de ler.
   Desative telemetria, relatórios de diagnóstico e sincronização na nuvem antes de qualquer referência
   privada. O Content Lab confere essas escolhas e não as altera.
3. No Content Lab, Configurações → Voz de IA → OmniVoice GGUF Q8 experimental,
   selecione idioma (Português ou English), porta local (3900 por padrão),
   confirme finalidade privada, salve e use **Iniciar e testar conexão local**.
   O Content Lab usa a CLI oficial (instalação Windows padrão ou `voicestudio`
   no PATH) apenas para iniciar o backend em segundo plano. Alternativamente
   execute `voicestudio engines quants list` no terminal. A janela pode ficar
   fechada: o backend local precisa permanecer disponível, e pode encerrar
   automaticamente após inatividade. Se partir de um backend personalizado
   já rodando, use a porta do serviço e **Testar conexão**.
4. VoiceStudio não pode ser substituído por um servidor remoto: a URL é construída
   apenas com `127.0.0.1` e uma porta numérica; redirects recusados. O preset e seu
   áudio são locais. O VoiceStudio registra suas próprias falas/roteiros no
   histórico **local** (e pode conservar a geração por algum tempo após
   cancelamento). Não há cópia de perfil humano permanente no VoiceStudio,
   apenas envio da referência curta como multipart ao processo local. Para apagar
   uma fala do histórico desse aplicativo, use seus controles próprios; excluir
   um perfil no Content Lab não apaga automaticamente o histórico do VoiceStudio.

O VoiceStudio gerencia o acelerador nativo (Vulkan, CPU, etc.). Os testes
anteriores em Radeon RX580 8GB mostraram síntese do clone com Vulkan, e
falha de máscara no preset por design, solucionada executando Q8_0 na CPU.
Para reencontrar a mesma qualidade, fixe CPU no VoiceStudio caso a GPU falhe
e tente novamente. Nunca trocamos precisão silenciosamente para Q4. A fila do
Content Lab mantém uma geração por vez, sem invadir outros programas. A
margem de 4 GB de RAM livre é conservadora inicial, não um benchmark ou teto
rígido do backend externo.

## Minha voz: refinar a referência

- Grave ou importe até 120 s de áudio autorizado (limite de captura no
  Content Lab: 118 s para folga). Guarde a gravação completa; escolha por
  início/fim um trecho contínuo 3–20 s e transcreva apenas **as palavras daquele
  intervalo**. Ideal recomendado pelo [OmniVoice](https://github.com/k2-fsa/OmniVoice)
  para clonagem zero-shot: 3–10 s limpos. 20 s é **limite conservador deste
  adaptador**, não afirmação do máximo nativo GGUF.
- Evite música, fala de terceiros, ruído, clipes e compressão; preserve ritmo,
  timbre e emoção do tipo de vídeo. O trecho OmniVoice é extraído do original
  sem a limpeza/ganho específicos do VoxCPM2. Guarde o original completo e
  compare vários perfis curtos (ex.: neutro vs animado) com a mesma frase/seed
  no botão Ouvir como ficou. Não se presume melhora ao aumentar duração.
- O código upstream VoiceStudio pode selecionar uma janela de 15 s de uma
  amostra maior para a variante PyTorch; o GGUF exige ref-audio e ref-text
  alinhados. O Content Lab não recorta automaticamente uma gravação longa
  mantendo um transcript de outra janela, nem promete usar 1–2 minutos inteiros
  como contexto. O usuário pode escolher vários cortes de uma gravação maior
  para criar perfis separados. Perfis VoxCPM2 longos permanecem salvos;
  para o OmniVoice, importe/recorte explicitamente um trecho válido.
- O perfil padrão Portuguese Explainer é criado sem imitar uma pessoa real.
  Trocar idioma nas configurações invalida o cache de geração, preservando
  os takes anteriores. Não é necessário gravar uma voz para testar o preset.

## Fila, restrições e MCP

A mesma fila de narração, `voice.check`, `voice.clip` e `voice.generate`,
usa perfis/takes do Content Lab. `voice_options` enumera motor/idioma/perfis
compatíveis, inclusive o preset. Em MCP, `narration_generate` exige
`privateTest: true` para OmniVoice — confirmação da finalidade privada,
**não** licença comercial. O modo também exige confirmação nas configurações.
A montagem de takes experimentais e a importação de suas falas marcam mídia
como direitos pendentes e identificam o teste; o fluxo usual de publicação
não deve usar essas amostras. Não altere direitos para contornar a restrição;
escolha um motor devidamente licenciado.

As integrações VoxCPM2 Padrão/Econômico e perfis anteriores continuam. A
API do motor externo é intercambiável atrás da fila, de modo que uma opção
com termos comerciais efetivamente verificados pode ser implementada depois.
Uma futura integração nativa sem backend teria de reproduzir e validar DSP,
chunking, condicionamento, binários e licenças; não está presente nesta versão.

## Validação

Os testes de integração do Content Lab exercitam a API real, upload/recorte
local, fila, perfil padrão, clone, WAV, cache por idioma, propósito privado,
rejeição de modelos diferentes e perda de texto, usando um servidor
VoiceStudio **simulado na fronteira HTTP** que devolve WAV sintético; não
baixam pesos nem usam gravações pessoais no CI. O contrato foi confirmado no
VoiceStudio 0.6.3 real no Windows (versão, Q8_0 instalado/fixo, licença, sync e
telemetria desligadas, endpoints de configuração). A validação auditiva do
pipeline real deve ser feita no PC do usuário; não é substituída por testes
sintéticos.

Smoke real opt-in (requer Node >=22, dependências de `npm ci`, FFmpeg/FFprobe
no PATH e VoiceStudio 0.6.3 local já preparado):

```sh
CONTENTLAB_OMNIVOICE_PRIVATE_TEST=1 node scripts/qa-omnivoice-real.mjs
```

No PowerShell: `$env:CONTENTLAB_OMNIVOICE_PRIVATE_TEST='1'`; depois rode o mesmo
comando `node scripts/qa-omnivoice-real.mjs`. Para clone autorizado, defina
`CONTENTLAB_OMNIVOICE_REFERENCE` para o caminho do WAV local e
`CONTENTLAB_OMNIVOICE_TRANSCRIPT_FILE` para o arquivo de texto exato da
referência, opcionalmente `CONTENTLAB_OMNIVOICE_START` e
`CONTENTLAB_OMNIVOICE_END` para o intervalo. `VOICESTUDIO_PORT` ajusta somente
a porta loopback. O smoke cria um projeto temporário separado, chama o HTTP
real do Content Lab, espera o job e salva `sample.wav` em sua pasta temporária.
A síntese deixa um registro **local** no histórico do VoiceStudio; nenhum
arquivo pessoal ou peso é transferido ou commitado. O script não altera
configurações do VoiceStudio nem instala dependências/modelos.
