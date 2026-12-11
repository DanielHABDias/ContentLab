# Motor de áudio local — origem e avisos

- Wrapper: [WorkAdventure noise-suppression](https://github.com/workadventure/noise-suppression), npm @workadventure/noise-suppression **0.2.0**, MIT, integridade npm sha512-lNHmmOiMnWaLWK6hKBsYi/dC/L7lFspYMitWAhk2SXS7QFgHtizeT+4hTDvFDd3MHW+cvSb+Y4nhtQs7xQ5hrw== (package-lock.json). Somente o entrypoint /deepfilternet é usado; DTLN, Silero de navegador e modelos de detecção de fundo não entram no build de gravação.
- Núcleo WASM e pesos: [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet), upstream d375b2d conforme [proveniência do wrapper](https://github.com/workadventure/noise-suppression/blob/main/forks/deepfilternet/README.md), modelo DeepFilterNet3_onnx.tar.gz. O upstream declara código e pesos dual MIT ou Apache-2.0; aqui aplica-se a licença MIT abaixo. O modelo é distribuído inalterado pelo wrapper. O SHA-256 foi comparado com o arquivo do commit upstream e é idêntico.
- SHA-256 do WASM do pacote npm: 8ebf2b217b80fc128505b993c8d7d7d892df5a845ab7a2516fed74b76e7fe708 (14.643.565 bytes).
- SHA-256 dos pesos do pacote npm: c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616 (7.983.136 bytes).
- A preparação de pós/Whisper/voz mantém as licenças e integridade definidas no catálogo. Não são adicionados RNNoise, Krisp ou DPDFNet ao produto. DPDFNet foi instalado somente no ambiente temporário de comparação.

## WorkAdventure — MIT

Copyright (c) 2026 WorkAdvetu.re

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## DeepFilterNet — MIT, código e pesos

The MIT License (MIT)
Copyright (c) 2021 Hendrik Schröter

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:
The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
