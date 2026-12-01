import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MEDIA_EXT = ['mp4', 'mov', 'mkv', 'webm', 'mp3', 'wav', 'flac', 'm4a', 'png', 'jpg', 'jpeg', 'webp'];
const PACKAGE_EXT = ['contentlab', 'zip'];
const TOOLS = { linux: 'zenity', win32: 'powershell', darwin: 'osascript' };
const psQuote = value => `'${String(value).replace(/'/g, "''")}'`;
const asQuote = value => `"${String(value).replace(/["\\]/g, '\\$&')}"`;

/**
 * Seletores nativos de pasta/arquivo: zenity (Linux), PowerShell + WinForms (Windows)
 * e AppleScript (macOS). Cancelar retorna null; argumentos vão sem shell.
 */
export class NativeDialog {
  #lastDirectory;
  #pendingSave = Promise.resolve();

  constructor({ execute = run, platform = process.platform, dataDirectory, home = os.homedir() } = {}) {
    this.execute = execute;
    this.platform = platform;
    this.paths = platform === 'win32' ? path.win32 : path.posix;
    this.historyFile = dataDirectory && path.join(dataDirectory, 'native-dialog-directory.json');
    this.home = home;
  }

  support() {
    const tool = TOOLS[this.platform];
    return tool ? { available: true, tool } : { available: false, tool: null, solution: 'Digite o caminho ou arraste o arquivo para a janela.' };
  }

  async chooseFile({ title = 'Escolher arquivo' } = {}) {
    return this.#choose({ kind: 'file', title, label: 'Arquivos', extensions: this.platform === 'win32' ? ['exe'] : undefined });
  }

  async chooseDirectory({ title = 'Escolher pasta' } = {}) {
    return this.#choose({ kind: 'directory', title });
  }

  async choosePackage({ title = 'Importar pacote' } = {}) {
    return this.#choose({ kind: 'file', title, label: 'Pacotes Content Lab', extensions: PACKAGE_EXT });
  }

  async chooseMedia({ title = 'Importar mídia', multiple = false, mediaType } = {}) {
    const extensions = mediaType === 'image' ? ['png', 'jpg', 'jpeg', 'webp'] : mediaType === 'video' ? ['mp4', 'mov', 'mkv', 'webm'] : MEDIA_EXT;
    return this.#choose({ kind: 'file', title, label: mediaType === 'image' ? 'Fotos' : mediaType === 'video' ? 'Vídeos' : 'Mídias', extensions, multiple });
  }

  async #choose(options) {
    if (!this.support().available) throw new Error('Seletor nativo indisponível neste sistema: digite o caminho ou arraste o arquivo');
    const initialDirectory = await this.#initialDirectory();
    const dialog = { ...options, initialDirectory };
    let selection;
    if (this.platform === 'linux') selection = await this.#zenity(dialog);
    if (this.platform === 'win32') selection = await this.#windows(dialog);
    if (this.platform === 'darwin') selection = await this.#mac(dialog);
    if (selection) {
      const first = options.multiple ? selection.split('\n', 1)[0] : selection;
      const directory = options.kind === 'directory' ? first : this.paths.dirname(first);
      if (this.paths.isAbsolute(directory)) await this.#rememberDirectory(directory);
    }
    return selection;
  }

  async #initialDirectory() {
    const saved = this.#lastDirectory ?? (this.historyFile
      ? await readFile(this.historyFile, 'utf8').then(JSON.parse).catch(() => null)
      : null);
    if (typeof saved === 'string' && this.paths.isAbsolute(saved) && await stat(saved).then(info => info.isDirectory(), () => false)) return saved;
    return this.home;
  }

  async #rememberDirectory(directory) {
    this.#lastDirectory = directory;
    if (!this.historyFile) return;
    const save = this.#pendingSave.then(async () => {
      await mkdir(path.dirname(this.historyFile), { recursive: true });
      const temporary = `${this.historyFile}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(directory), { mode: 0o600 });
        await rename(temporary, this.historyFile);
      } finally {
        await rm(temporary, { force: true });
      }
    });
    // A falha ao gravar a preferência não invalida a seleção feita pelo usuário.
    this.#pendingSave = save.catch(() => {});
    await this.#pendingSave;
  }

  #zenity({ kind, title, label, extensions, multiple, initialDirectory }) {
    const directory = initialDirectory.endsWith('/') ? initialDirectory : `${initialDirectory}/`;
    const args = ['--file-selection', `--title=${title}`, `--filename=${directory}`];
    if (kind === 'directory') args.push('--directory');
    if (multiple) args.push('--multiple', '--separator=\n');
    if (extensions) args.push(`--file-filter=${label} | ${extensions.map(ext => `*.${ext}`).join(' ')}`);
    return this.#exec('zenity', args, { cancelCode: 1, missing: 'Seletor de pastas indisponível: instale zenity' });
  }

  #windows({ kind, title, label, extensions, multiple, initialDirectory }) {
    const script = kind === 'directory'
      ? `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = ${psQuote(title)}; $d.SelectedPath = ${psQuote(initialDirectory)}; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }`
      : `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = ${psQuote(title)}; $d.InitialDirectory = ${psQuote(initialDirectory)}; $d.Multiselect = $${multiple ? 'true' : 'false'}; $d.Filter = ${psQuote(`${label}|${extensions ? extensions.map(ext => `*.${ext}`).join(';') : '*.*'}`)}; if ($d.ShowDialog() -eq 'OK') { $d.FileNames -join [char]10 }`;
    return this.#exec('powershell', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], { missing: 'Seletor indisponível: PowerShell não encontrado' });
  }

  #mac({ kind, title, extensions, multiple, initialDirectory }) {
    const location = `default location (POSIX file ${asQuote(initialDirectory)} as alias)`;
    const script = kind === 'directory'
      ? `POSIX path of (choose folder with prompt ${asQuote(title)} ${location})`
      : [`set picked to choose file with prompt ${asQuote(title)} ${location}${extensions ? ` of type {${extensions.map(asQuote).join(', ')}}` : ''}${multiple ? ' with multiple selections allowed' : ''}`,
        'if class of picked is list then', 'set out to ""', 'repeat with f in picked', 'set out to out & POSIX path of f & linefeed', 'end repeat', 'return out',
        'else', 'return POSIX path of picked', 'end if'].join('\n');
    return this.#exec('osascript', ['-e', script], { cancelPattern: /-128|User canceled/i, missing: 'Seletor indisponível: osascript não encontrado' });
  }

  async #exec(command, args, { cancelCode, cancelPattern, missing }) {
    try {
      const { stdout } = await this.execute(command, args, { timeout: 10 * 60_000, maxBuffer: 256 * 1024, windowsHide: true });
      const value = stdout.replace(/\r/g, '').trim();
      return value || null;
    } catch (error) {
      if (cancelCode != null && error.code === cancelCode) return null;
      if (cancelPattern && cancelPattern.test(`${error.stderr || ''} ${error.message}`)) return null;
      if (error.code === 'ENOENT') throw new Error(missing);
      throw new Error(`Não foi possível abrir o seletor: ${error.message}`);
    }
  }
}
