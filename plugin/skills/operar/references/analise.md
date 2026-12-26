# Análise local de vídeo

1. Confira o vídeo e os direitos com `media_list` paginado. Use path do projeto e mediaId do vídeo importado, nunca uma URL ou caminho de vídeo.
2. Chame `video_analyze` com o intervalo necessário. Exemplo de parâmetros adicionais `{"start":15,"duration":20,"mode":"sample","frames":8,"limit":4}`. O modo `keyframes` procura quadros-chave do codec. Eles podem não coincidir com cortes editoriais.
3. Inspecione a folha de contato `sheet`. Consulte quadros específicos pelo caminho junto a `seconds`. Repita a mesma chamada com `offset` igual a `nextOffset` até receber null. Para investigar uma lacuna, peça outra janela.
4. Só com áudio autorizado, peça `audio:true` para WAV ou `transcribe:true` para Whisper local PT. O segundo também gera WAV. Se não houver áudio ou o modelo estiver indisponível, informe a limitação. Para transcrever a mídia inteira em fila use media_transcribe e media_transcript.
5. Informe evidências com tempos da fonte, lacunas da amostragem e hipóteses. Mantenha os arquivos locais.
