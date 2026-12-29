# Auditoria dos aplicativos integrados — 25/11/2026

## Resultado da limpeza local

Removidos os checkouts irmãos `voicebox`, `kdenlive` e `FaceFusion`, incluindo seus ambientes Python, dependências Node, builds e pesos internos. Foram removidos 14.440.953.430 bytes lógicos (~13,45 GiB); espaço físico livre pode variar por alocação e arquivos abertos. Também removidos os caches e estados exclusivos encontrados em `~/.cache/{voicebox,kdenlive}`, `~/.local/share/{voicebox,sh.voicebox.app,kdenlive}` e os dois arquivos de configuração do Kdenlive. Não havia processos com diretório atual nesses checkouts nem lançadores apontando para eles nos diretórios auditados.

Antes da remoção, os dados e o banco do Voicebox, configurações/perfis do Kdenlive, metadados de jobs do FaceFusion e as alterações locais do Voicebox foram preservados em `.contentlab/integration-cleanup/preserved/`, dentro deste checkout. O diretório é privado (0700, arquivos 0600), ignorado pelo Git e não deve ser publicado. O banco foi copiado pela API de backup SQLite e passou em `quick_check`. O patch de `Cargo.lock` e o launcher local do Voicebox também estão guardados. Manifesto SHA-256 e relatório de remoção ficam no diretório pai. Isso preserva dados, mas não constitui backup completo dos aplicativos nem importa automaticamente perfis para o Content Lab. As mídias pessoais não foram abertas, reproduzidas ou usadas nos testes.

Os runtimes e modelos do Content Lab permanecem em `.tools/`. A auditoria recursiva não encontrou links simbólicos desse diretório para os três checkouts. Os pesos da troca de rosto são cópias próprias do Content Lab; a inferência real passou depois de excluir FaceFusion. Permanecem FFmpeg, Python, ferramentas de compilação e bibliotecas compartilhadas. O cache global Hugging Face foi mantido: contém modelos usados também por experimentos históricos do Content Lab, e sua exclusividade ao Voicebox não foi demonstrada.

### Pacotes do sistema: pendência administrativa

O Kdenlive já não estava instalado pelo gerenciador de pacotes. Para o Voicebox, a simulação `apt-get -s --no-auto-remove remove libwebkit2gtk-4.1-dev libxdo-dev libayatana-appindicator3-dev` removeria apenas esses três pacotes de desenvolvimento Tauri. Eles não são referenciados pelo Content Lab. A execução real não ocorreu: `sudo -n` exige uma senha, indisponível nesta sessão. Nenhuma senha foi solicitada ou armazenada.

A auditoria do histórico APT também encontrou bibliotecas trazidas nas instalações antigas. Elas não foram removidas em bloco: ausência de dependentes APT não prova ausência de consumidores instalados por outros meios. O inventário local está em `.contentlab/integration-cleanup/system-package-audit.json`; seus candidatos são uma triagem, não uma lista pronta para exclusão. Não foi usado `autoremove` indiscriminado.

## Comparação de voz antes de excluir Voicebox

Referência inspecionada: Voicebox commit `8af7efe` (manifesto desktop 0.6.0). Foram comparados os backends Qwen3-TTS e Chatterbox, a fragmentação de texto, a normalização de áudio e os recursos presentes no checkout. Oferecer mais motores não demonstra maior fidelidade para uma voz específica. O módulo `qwen_llm_backend.py` trata de LLM, não de síntese de voz.

Historicamente, o Content Lab tinha implementação independente de clonagem VoxCPM2 (retirada em favor do OmniVoice nativo), pacote 2.0.3 e pesos `openbmb/VoxCPM2` na revisão `7936080b41163874f38610f46f438e2c0757f9fd`. O adaptador da época fornecia a mesma amostra como `prompt_wav_path` e `reference_wav_path`, junto da transcrição em `prompt_text`: o caminho que a documentação do modelo chama de **Ultimate Cloning**, recomendado para maior similaridade. Os defaults efetivos do pacote instalado são CFG 2, dez passos de inferência, normalização/denoise desativados e retry de casos ruins habilitado (até três tentativas, razão 6). A saída é 48 kHz. O modelo antigo carregava com `local_files_only=True`; a geração não depende do checkout Voicebox.

Fontes e pontos de implementação:

- [Documentação oficial do modelo na revisão instalada](https://huggingface.co/openbmb/VoxCPM2/blob/7936080b41163874f38610f46f438e2c0757f9fd/README.md).
- [Voicebox no snapshot auditado](https://github.com/jamiepine/voicebox/tree/8af7efe).
- Adaptador VoxCPM2 removido; [OmniVoice nativo](OMNIVOICE.md) é o único motor sintético atual.
- `src/audio/narration-service.js`: geração por bloco, cache por modo/perfil, orçamento de memória e montagem/tratamento.
- `src/core/voice-modes.js` e `src/setup/dependency-catalog.js`: modos, runtimes próprios e revisões fixadas.

O resultado histórico local de três frases curtas PT-BR registrou similaridade média VoxCPM 0,805, Chatterbox 0,806 e Qwen 0,792, todos com WER 0. Esse conjunto pequeno não estabelece um vencedor universal; tempo de execução depende do ambiente. A escolha atual também registra preferência auditiva anterior do usuário. Não foi feita nova avaliação auditiva nem geração com sua voz nesta limpeza.

Não foi identificada correção comprovada de qualidade que justificasse copiar código ou adicionar motores do Voicebox. A normalização RMS com clipping desse aplicativo e suas heurísticas específicas de outros motores não foram transplantadas sem evidência de benefício. Naquela auditoria, o motor e seus parâmetros não haviam sido alterados. Isso sustentava historicamente a escolha do caminho recomendado pelo VoxCPM2; não prova que seja a melhor voz possível entre todos os modelos, textos e referências.

### Modos históricos antes da substituição

Na auditoria anterior haviam sido mantidos o Padrão original e o Econômico (ambos retirados na substituição pelo OmniVoice). O Econômico usava BaseLM Q8 e acústico F16, runtime próprio `llama.cpp-omni` em CPU, referência e transcrição completas, dez passos de difusão e instalação separada. Os dois arquivos GGUF locais foram conferidos contra os SHA-256 fixados no catálogo. As reservas históricas de CPU eram 11,5 GiB no Padrão e 10,5 GiB no Econômico; não houve troca automática de modo nem redução de parâmetros para caber em memória.

## Validação histórica após a remoção de integrações anteriores

- 66 testes de backend: voz, operações de narração, instalação, adaptador/motor/serviço de troca de rosto e fila.
- 52 testes de interface com API simulada: Minha voz, Narração, Troca de rosto e Fila, incluindo seleção do modo e apresentação de estados.
- `npm run qa:face-swap`: inferência neural real em CPU, rede isolada com bubblewrap, apenas ilustrações procedurais. Passou pelo HTTP usado pela interface e pela fila; cinco frames, timestamps/duração preservados, pacotes AAC idênticos e HTTP Range no resultado. Artefatos locais: `.contentlab/qa-neural-GnEdij/verification.json`.
- Verificação histórica (motor já retirado): `contentlab-voice --check` em isolamento de rede: importação real de VoxCPM2/PyTorch e presença dos pesos, com CPU disponível. Não carrega o modelo completo nem sintetiza áudio.
- CLI Econômico respondia ao comando de ajuda; pesos Q8/F16 conferidos. Não houve nova inferência de voz em nenhum modo, nem comparação auditiva nova.
- Entrada normal `npm run app -- --no-browser` confirmou o app já aberto; health HTTP respondeu `ready`. Os testes de interface são fixtures automatizadas, não uma sessão visual/manual do navegador.

Não foram executados Voicebox, FaceFusion ou Kdenlive, nem instalações/downloads externos. A limitação anterior de validação ao abrir FaceFusion não foi contornada. Nenhum arquivo dos aplicativos removidos é exigido para as verificações acima.
