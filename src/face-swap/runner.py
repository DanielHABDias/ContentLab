"""Content Lab's original offline launcher. External FaceFusion stays external.
Only invoked within the adapter's Linux network namespace; never runs a UI server.
"""
import json
import os
import socket
import sys


def report(**value):
    print('CONTENTLAB ' + json.dumps(value), flush=True)


def blocked(*args, **kwargs):
    raise RuntimeError('Rede e downloads desabilitados pelo Content Lab. Prepare os modelos localmente.')


def main():
    root, source, target, output, workspace = sys.argv[1:]
    sys.path.insert(0, root)
    socket.create_connection = blocked
    socket.socket.connect = blocked
    socket.socket.connect_ex = blocked
    import onnxruntime as ort
    ort.disable_telemetry_events()
    from facefusion import download, metadata
    if metadata.get('version') != '3.9.2':
        raise RuntimeError('Versão FaceFusion incompatível; exige 3.9.2.')
    # Preserve FaceFusion hash verification and content checks; only forbid fetching.
    download.conditional_download = blocked
    download.open_curl = blocked
    from facefusion import core
    available = ort.get_available_providers()
    candidates = [('CUDAExecutionProvider', 'cuda'), ('CoreMLExecutionProvider', 'coreml'), ('DmlExecutionProvider', 'directml'), ('ROCMExecutionProvider', 'rocm')]
    provider = next((name for runtime, name in candidates if runtime in available), 'cpu')
    common = ['headless-run', '--config-path', os.path.join(workspace, 'empty.ini'), '--source-paths', source,
              '--target-path', target, '--output-path', output, '--temp-path', workspace,
              '--jobs-path', os.path.join(workspace, 'jobs'), '--processors', 'face_swapper',
              '--face-swapper-model', 'hyperswap_1a_256', '--face-swapper-pixel-boost', '256x256',
              '--face-selector-mode', 'one', '--face-selector-order', 'large-small',
              '--output-video-encoder', 'libx264', '--output-video-quality', '80',
              '--output-video-preset', 'veryfast', '--execution-thread-count', str(min(4, os.cpu_count() or 1))]
    # Ignore external ini defaults. No arbitrary model, processor or network options.
    with open(os.path.join(workspace, 'empty.ini'), 'x', encoding='utf-8') as config:
        config.write('')
    for selected in ([provider, 'cpu'] if provider != 'cpu' else ['cpu']):
        report(phase='Processando localmente · ' + selected.upper())
        sys.argv = ['facefusion.py'] + common + ['--execution-providers', selected]
        try:
            core.cli()
            code = 0
        except SystemExit as result:
            code = result.code or 0
        except Exception:
            code = 1
        if code == 0:
            return 0
        if selected != 'cpu':
            report(phase='Acelerador indisponível ou falhou · tentando CPU')
            if os.path.isfile(output):
                os.remove(output)
    report(error='Falha no processamento local. Confira modelos e hashes, licenças, FFmpeg e runtime. Downloads estão bloqueados.')
    return 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        report(error='Não foi possível processar offline. Confira dependências, modelos locais e versão 3.9.2.')
        sys.exit(1)
