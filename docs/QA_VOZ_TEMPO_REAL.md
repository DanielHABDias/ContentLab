# Validação da gravação com limpeza local

Fontes de teste sintetizadas em PT-BR via libespeak-ng, sem voz de Daniel nem áudio de terceiros. Cinco condições: voz limpa, voz limpa baixa (−14 dB), ventilador/chiado/100–200 Hz, teclas impulsivas + fundo e entrada deliberadamente saturada. Semente fixa 1412; 22,76 s por condição, 48 kHz. Comparação usa o mesmo arquivo para ambos os motores, alinhamento por correlação e ganho único ajustado ao componente de fala (a pausa não recebe normalização própria). SI-SDR e correlação usam a referência limpa; redução de ruído usa pausas conhecidas. Um locutor sintético e ruídos controlados limitam a generalização: não é teste perceptivo com voz humana nem classificação universal.

| Condição | Motor | SI-SDR dB ↑ | Correlação da fala ↑ | Ruído em pausas, redução dB ↑ | Atraso ms |
| --- | --- | --- | --- | --- | --- |
| fan | df | 10.9 | 0.9624 | 23.4 | 40.7 |
| fan | dpdf | 12.1 | 0.9704 | 89.2 | 40.0 |
| keyboard | df | 16.2 | 0.9883 | 24.2 | 40.7 |
| keyboard | dpdf | 16.6 | 0.9894 | 85.4 | 40.0 |
| clean | df | 25.2 | 0.9985 | 0.0 | 40.7 |
| clean | dpdf | 15.1 | 0.9849 | 0.0 | 40.0 |
| clean-quiet | df | 23.0 | 0.9975 | 0.0 | 40.7 |
| clean-quiet | dpdf | 15.2 | 0.9894 | 0.0 | 40.0 |

Máquina de ensaio: AMD Ryzen 5 5500, Linux x64, Chromium/Brave 159.0.8154.59.

DF: @workadventure/noise-suppression 0.2.0, DeepFilterNet3 WASM no Chromium/Brave, limite 25 dB, gate e ganho automático desativados. Custo medido: medianas 0,101–0,113 da janela de tempo real; p95 por janela de 2 s 0,1035–0,1335; cinco janelas por caso. Atraso medido por correlação 40,67 ms.

DPDF: pacote oficial 0.6.0, código ceva-ip/DPDFNet em 9bd9844a227bb6aa57e55588d8d0e961fcff1c46, DPDFNet2 48k HR ONNX com StreamEnhancer em CPU; RTF 0,149–0,163, p95 1,52–1,93 ms por bloco de 10 ms, atraso medido 40 ms. Não é comparação idêntica de runtime: Python nativo vs WASM no navegador. A redução enorme em pausas DPDF corresponde a uma saída próxima ao piso numérico, não deve ser interpretada como vantagem proporcional de qualidade. DPDF8 não foi medido.

A escolha do DeepFilterNet3 se apoia na preservação maior da referência limpa nestes ensaios e no caminho de navegador já empacotado. DPDFNet reduziu mais o ruído e ficou ligeiramente melhor em SI-SDR nos dois casos ruidosos; ficou pior na referência limpa. Nenhum dos dois recupera clipping na aquisição. No caso saturado, a entrada tinha 17 amostras em ±1; a saída DPDF tinha 2 acima de ±1. Captura/trabalho em float preservam margem do processamento até a montagem, que exporta PCM24 após ganho/limitador quando normalização está ativa.

Krisp não foi executado: SDK exige licença comercial aplicável e a oferta individual não inclui SDK; API implicaria envio externo de áudio. RNNoise é alternativa aberta a considerar em máquinas que não sustentem DF3; não foi executado neste A/B. DTLN do pacote roda em 16 kHz e limitaria a banda da narração, portanto não foi integrado. O gravador não alterna silenciosamente para outro motor quando há falha.

## Evidência funcional

Verificação completa `npm run check`: 661 testes passaram, 2 pulados pelo projeto, build aprovado na cópia Git final. Houve duas tentativas anteriores com falhas intermitentes fora da voz (remoção de metadados GVFS e timeout do diagnóstico Whisper, sob tarefas concorrentes); a repetição isolada e a suíte completa sem concorrência passaram. Nenhuma falha foi escondida ou convertida em skip.

`npm run qa:narration -- --browser /usr/bin/brave-browser --keep`: passou. A mesma prova com `--package <pacote-Linux>` passou pelo launcher e Node embutido. As verificações usam uma fonte sintética substituindo `getUserMedia`; não autorizam nem abrem o microfone físico.

- Cache vazio e proxy fechado para Internet: motor e pesos carregam do servidor local. Nenhuma requisição externa ou erro JavaScript observado.
- Antes do clique, zero acessos ao microfone. Navegador solicita mono/48 kHz com supressão, eco e ganho automáticos desligados.
- Gravar/pausar/retomar/parar, congelamento do relógio na pausa, repetição e salvamento no editor passaram. Flush capturou caudas do tom depois de silenciar a entrada (56–66 ms nos ensaios do UI/pacote).
- Falha HTTP de envio manteve o mesmo payload byte por byte para o reenvio. O take não foi duplicado.
- Upload separou bruto e limpo em float 48 kHz mono. Entrada bruta foi conferida amostra a amostra num teste de servidor.
- Montagem de um take já limpo não exige o supressor nativo e não roda outro denoiser. Saída normalizada PCM24 mediu −16 LUFS; pico verdadeiro −7,8/−9,2 dBTP nos tons de teste (abaixo do teto de −2 dBFS).
- Evento simulado de desconexão permitiu salvar o trecho e exigiu reconexão. Permissão negada e falha de inicialização do motor bloquearam Gravar e liberaram a entrada.
- O CLI nativo de pós foi testado com PCM24 de entrada: a falha TooWide é evitada por conversão float. Compensação de atraso cortava 30 ms da duração; padding de 100 ms seguido de corte à duração de entrada preservou 22,758 s antes/depois. O nativo continua necessário para importados/gravações antigas; não é fallback do gravador nem uma segunda passagem na gravação nova.
- Regressão de montagem mista: o motor é chamado só para o arquivo bruto; o take ao vivo recebe apenas os filtros convencionais escolhidos e a duração final é preservada.
- Preparação básica foi testada com download simulado e estado persistido: inclui DeepFilterNet/Whisper/Silero/voz selecionada, não inclui face swap e não reinstala os itens prontos.

Não verificado: qualidade subjetiva com a voz de Daniel, ganho/ADC do microfone físico, desconexão real do hardware, funcionamento sob sobrecarga prolongada e outros navegadores. Os testes não certificam fala humana, todas as condições acústicas ou superioridade universal. A voz real deve ser avaliada no teste do criador.

Fontes de decisão: [WorkAdventure](https://github.com/workadventure/noise-suppression), [DeepFilterNet e licenças de código/pesos](https://github.com/Rikorose/DeepFilterNet#license), [DPDFNet oficial](https://github.com/ceva-ip/DPDFNet), [pesquisa DPDFNet](https://ceva-ip.github.io/DPDFNet/), [termos Krisp para indivíduos/SDK](https://krisp.ai/api-terms-of-service/), [licenciamento Krisp](https://developers-docs.krisp.ai/docs/licensing-information), [sistemas suportados pelo app Krisp](https://help.krisp.ai/hc/en-us/articles/360011979299-System-requirements-for-using-Krisp), [RNNoise](https://github.com/xiph/rnnoise).
