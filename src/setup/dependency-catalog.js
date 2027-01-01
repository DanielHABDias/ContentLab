import { faceModelCatalog } from '../face-swap/models.js';
/**
 * Catálogo único de dependências, compartilhado por `npm run doctor`, pela API
 * local e pelo assistente de primeira execução. Versões e checksums foram
 * conferidos nas fontes oficiais; não alterar sem nova verificação.
 *
 * kind:
 * - system:   pacote do sistema; mostramos o comando, nunca executamos sudo.
 * - runtime:  o próprio Node em execução.
 * - download: arquivo único baixado para `.tools/`, verificado por SHA-256.
 * - build:    código-fonte em commit fixo compilado localmente para `.tools/bin`.
 */

export const CATALOG_VERSION = 3;

const ffmpegCommands = {
  apt: 'sudo apt install ffmpeg',
  dnf: 'sudo dnf install ffmpeg  # requer RPM Fusion no Fedora',
  pacman: 'sudo pacman -S ffmpeg',
  zypper: 'sudo zypper install ffmpeg',
  brew: 'brew install ffmpeg',
  winget: 'winget install --id Gyan.FFmpeg',
};

export function defaultCatalog() {
  return [
    ...faceModelCatalog(),
    {
      id: 'node', label: 'Node.js', group: 'essential', kind: 'runtime', required: true,
      description: 'Executa o Content Lab.', minimumMajor: 22,
      license: 'MIT', origin: 'https://nodejs.org',
    },
    {
      id: 'ffmpeg', label: 'FFmpeg', group: 'essential', kind: 'system', required: true,
      description: 'Render, cortes e tratamento de áudio.', detect: { command: 'ffmpeg', args: ['-version'] },
      license: 'LGPL-2.1+/GPL-2.0+ (conforme a build do sistema)', origin: 'https://ffmpeg.org', systemCommands: ffmpegCommands,
    },
    {
      id: 'ffprobe', label: 'FFprobe', group: 'essential', kind: 'system', required: true,
      description: 'Valida mídias e renders. Acompanha o FFmpeg.', detect: { command: 'ffprobe', args: ['-version'] },
      license: 'LGPL-2.1+/GPL-2.0+ (conforme a build do sistema)', origin: 'https://ffmpeg.org', systemCommands: ffmpegCommands,
    },
    {
      id: 'zenity', label: 'Diálogo nativo (zenity)', group: 'essential', kind: 'system', required: true, platforms: ['linux'],
      description: 'Seletores de pasta e arquivo no Linux.', detect: { command: 'zenity', args: ['--version'] },
      license: 'LGPL-2.1+', origin: 'https://gitlab.gnome.org/GNOME/zenity',
      systemCommands: { apt: 'sudo apt install zenity', dnf: 'sudo dnf install zenity', pacman: 'sudo pacman -S zenity', zypper: 'sudo zypper install zenity' },
    },
    {
      id: 'yt-dlp', label: 'yt-dlp', group: 'ai', kind: 'download', required: false, consent: true,
      description: 'Importa vídeos por URL (somente com direitos do usuário).', version: '2026.11.23',
      detect: { command: 'yt-dlp', args: ['--version'] }, tool: 'yt-dlp',
      license: 'Unlicense', origin: 'https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23',
      artifacts: {
        'linux-x64': { url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp_linux', size: 41184064, sha256: '249ddb058234276bc449b9cd9492aad9f133bda5923c61a9e39983ae114ef17d' },
        'linux-arm64': { url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp_linux_aarch64', size: 40807480, sha256: 'fb847a2e4a9ddc8cf5fcfb4bb7f42ba8969ecf72068def0278074f9d300bd13c' },
        'darwin-x64': { url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp_macos', size: 37478576, sha256: '57654854886d0398a798895aadf5173e2749fbb5e249b9f3728022ab376e11fb' },
        'darwin-arm64': { url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp_macos', size: 37478576, sha256: '57654854886d0398a798895aadf5173e2749fbb5e249b9f3728022ab376e11fb' },
        'win32-x64': { url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe', size: 23627865, sha256: '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c' },
      },
      destination: 'bin/yt-dlp', executable: true,
    },
    {
      id: 'whisper-cli', label: 'Whisper large-v3 (transcrição)', group: 'ai', kind: 'build', required: false, consent: true, platforms: ['linux', 'darwin'],
      description: 'Transcrição local em português com o modelo mais preciso do Whisper. Instala junto o motor whisper.cpp (compilado do código-fonte fixado), o modelo large-v3 (cerca de 2,9 GB) e o Silero VAD, que acha pausas e respiros na narração.', version: '1.9.5',
      bundle: ['whisper-large-v3', 'silero-vad'],
      extraTargets: [{ target: 'whisper-vad-speech-segments', destination: 'bin/whisper-vad-speech-segments' }],
      detect: { command: 'whisper-cli', args: ['--help'] }, tool: 'whisper-cli',
      license: 'MIT', origin: 'https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.5',
      source: { repository: 'https://github.com/ggml-org/whisper.cpp.git', tag: 'v1.9.5', commit: 'd1be6fde11ac6e0407606b4e42fe72d34add8037' },
      buildRequirements: ['git', 'cmake', 'c++'], estimatedBytes: 400 * 1024 * 1024,
      systemCommands: { apt: 'sudo apt install git cmake build-essential', dnf: 'sudo dnf install git cmake gcc-c++ make', pacman: 'sudo pacman -S git cmake base-devel', zypper: 'sudo zypper install git cmake gcc-c++ make', brew: 'xcode-select --install && brew install cmake' },
      destination: 'bin/whisper-cli', executable: true,
    },
    {
      // Windows não tem compilador por padrão: usa o binário oficial do whisper.cpp, fixado por SHA-256.
      id: 'whisper-cli', label: 'Whisper large-v3 (transcrição)', group: 'ai', kind: 'archive', required: false, consent: true, platforms: ['win32'],
      description: 'Transcrição local em português com o modelo mais preciso do Whisper. Instala junto o motor whisper.cpp oficial para Windows, o modelo large-v3 (cerca de 2,9 GB) e o Silero VAD.', version: '1.8.6',
      bundle: ['whisper-large-v3', 'silero-vad'],
      detect: { command: 'whisper-cli', args: ['--help'] }, tool: 'whisper-cli',
      license: 'MIT', origin: 'https://github.com/ggml-org/whisper.cpp/releases/tag/v1.8.6',
      artifacts: { 'win32-x64': { url: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.6/whisper-bin-x64.zip', size: 4093849, sha256: 'b07ea0b1b4115a38e1a7b07debf581f0b77d999925f8acb8f39d322b0ba0a822' } },
      files: ['whisper-cli.exe', 'whisper-vad-speech-segments.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu.dll'].map(name => ({ from: `Release/${name}`, to: `bin/${name}` })),
      destination: 'bin/whisper-cli.exe', executable: true,
    },
    {
      id: 'whisper-large-v3', label: 'Modelo Whisper large-v3', group: 'ai', kind: 'download', required: false, consent: true, partOf: 'whisper-cli',
      description: 'Modelo de transcrição em português (cerca de 2,9 GB).', version: 'ggml-large-v3',
      license: 'MIT (pesos OpenAI Whisper)', origin: 'https://huggingface.co/ggerganov/whisper.cpp',
      artifacts: { any: { url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3.bin', size: 3095033483, sha256: '64d182b440b98d5203c4f9bd541544d84c605196c4f7b845dfa11fb23594d1e2' } },
      destination: 'models/ggml-large-v3.bin', executable: false,
    },
    {
      id: 'silero-vad', label: 'Silero VAD', group: 'ai', kind: 'download', required: false, consent: true, partOf: 'whisper-cli',
      description: 'Detecta onde há fala, pausa e respiro (formato do whisper.cpp).', version: 'v5.1.2',
      license: 'MIT', origin: 'https://huggingface.co/ggml-org/whisper-vad',
      artifacts: { any: { url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin', size: 885098, sha256: '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf' } },
      destination: 'models/ggml-silero-v5.1.2.bin', executable: false,
    },
    {
      id: 'deepfilternet', label: 'Limpeza de voz com IA (DeepFilterNet3)', group: 'ai', kind: 'download', required: false, consent: true,
      description: 'Remove ruído de fundo da narração com um modelo local, rápido em CPU (cerca de 0,15 s por segundo de áudio).', version: '0.5.6',
      license: 'MIT ou Apache-2.0', origin: 'https://github.com/Rikorose/DeepFilterNet/releases/tag/v0.5.6',
      artifacts: {
        'linux-x64': { url: 'https://github.com/Rikorose/DeepFilterNet/releases/download/v0.5.6/deep-filter-0.5.6-x86_64-unknown-linux-musl', size: 36417296, sha256: '70775e251eee44c0f2451a1e833326cf8bcbbe304d3e7cd12851e6fce72ef7da' },
      },
      destination: 'bin/deep-filter', executable: true,
    },
  ];
}

export function platformKey(platform = process.platform, arch = process.arch) { return `${platform}-${arch}`; }

/** Artefato aplicável à plataforma, ou null quando não há download oficial. */
export function artifactFor(item, platform = process.platform, arch = process.arch) {
  if (!item.artifacts) return null;
  return item.artifacts[platformKey(platform, arch)] || item.artifacts.any || null;
}

export function appliesTo(item, platform = process.platform) {
  return !item.platforms || item.platforms.includes(platform);
}
