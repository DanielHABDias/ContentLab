# OmniVoice GGUF Q8 — teste local privado
O único motor sintético é o runtime independente MIT [omnivoice.cpp](https://github.com/ServeurpersoCom/omnivoice.cpp/tree/040c8b344d8c670ce1475194751d119b5ef82c78), commit `040c8b344d8c670ce1475194751d119b5ef82c78`, GGML `d5152bf4348453068aa8de0d479caef40a613b9d`. Não depende do VoiceStudio instalado, Python nem servidor local. Usa os mesmos pesos [Serveurperso/OmniVoice-GGUF](https://huggingface.co/Serveurperso/OmniVoice-GGUF/tree/361609388ae572a820d085185bbbe2a2aac4b30e), fixos Q8_0 de base e codec. Pesos CC-BY-NC-4.0 e termos do Higgs Audio 2/Meta Llama 3: somente testes privados não comerciais; não publicar vídeos com esse material. Runtime MIT separado, nenhum código AGPL copiado.

Built with Higgs Materials licensed from Boson AI USA, Inc., Copyright Boson AI USA, Inc., All Rights Reserved and Meta Llama 3 licensed under the Meta Llama 3 Community License, Copyright Meta Platforms, Inc., All Right Reserved. based on Meta Llama 3

Licenças e atribuição completas em `licenses/omnivoice/`, também junto aos modelos do pacote.

## Instalação
No pacote Linux x64 padrão, o executável MIT e os dois pesos Q8 vêm dentro do aplicativo; não há download de modelo na instalação. O checkout de desenvolvimento (inclusive Windows, ainda sem instalador) pode instalar o runtime próprio via release ou build local.
Configurações → Voz de IA → OmniVoice → confirmar modo experimental → salvar. Em checkout sem os arquivos, Dependências → OmniVoice → instalar. Se a release privada `omnivoice-runtime-040c8b3` estiver disponível e `gh` autenticado, o Content Lab baixa o pacote nativo e confere o digest SHA256 do GitHub. Caso contrário, usa Git, CMake e compilador C++ para compilar o commit fixo, SDK Vulkan opcional (se falhar, CPU). Modelos ~945 MB verificados por tamanho e SHA256. No Windows, Visual Studio Build Tools com C++/CMake, Git; Linux: Git, CMake, compilador e opcional Vulkan SDK/glslc. Não executa sudo. Verificar instalação pela tela. Também aceita runtime oficial previamente verificado em `<tools>/omnivoice/runtime/omnivoice-tts[.exe]` e DLLs irmãs; os dois modelos em `<tools>/omnivoice/models`.

## Voz
Portuguese Explainer: `male, young adult, moderate pitch`, seed42, 32 passos, speed padrão 1. Clonagem: consentimento do titular, até 120 s de gravação original guardada localmente, selecione um trecho de 3–20 s (ideal 3–10) e indique a transcrição exata. Trocar idioma PT/EN em Configurações. GPU automática ou CPU selecionável; falha de auto tenta CPU sem trocar pesos, descarta áudio parcial. A fila preserva semântica de geração e cancelamento. FFmpeg aplica masterização própria (-18 LUFS, -2 dBTP, 48 kHz mono); não é cópia nem bit a bit do DSP do VoiceStudio. MCP `voice_options`, `narration_generate(privateTest=true)` e fluxo existente.

Modo manual padrão após migração de configurações antigas; VoxCPM2 não é instalado ou executado. Arquivos, perfis, takes e metadados antigos não são apagados. Áudio de teste fica identificado como privado; montagem recebe direitos pendentes. Para publicação, grave/importa voz autorizada não sujeita à restrição.

## Expressividade via MCP
A IA escreve pontuação e reações nativas no texto de cada bloco: `[laughter]`, `[sigh]`, `[confirmation-en]`, `[question-en]`, `[question-ah]`, `[question-oh]`, `[question-ei]`, `[question-yi]`, `[surprise-ah]`, `[surprise-oh]`, `[surprise-wa]`, `[surprise-yo]`, `[dissatisfaction-hnn]`. `[voice: whisper]` solicita estilo sussurrado (experimental, efeito no clone não garantido). A reação não vira legenda; demais colchetes permanecem direção visual. Não há suporte comprovado a `[happy]`/`[sad]` ou intensidade livre.

## Smoke real
Com FFmpeg/FFprobe no PATH, configure `CONTENTLAB_OMNIVOICE_PRIVATE_TEST=1`, `CONTENTLAB_OMNIVOICE_TOOLS=<tools>`, `CONTENTLAB_OMNIVOICE_LANGUAGE=Portuguese|English`, `CONTENTLAB_OMNIVOICE_COMPUTE=auto|cpu`. Para clone: `CONTENTLAB_OMNIVOICE_REFERENCE` e `CONTENTLAB_OMNIVOICE_TRANSCRIPT_FILE` com arquivos locais autorizados. Execute `node scripts/qa-omnivoice-real.mjs`. Sem referência usa preset padrão. O smoke chama HTTP → fila → runtime nativo → WAV.
