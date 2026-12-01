"""Original Content Lab neural research pipeline; no FaceFusion imports or execution.
The prior photographic compositor remains only for explicit benchmark fixtures.
All media stays local; the production adapter additionally requires a network namespace.
"""
import argparse
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
from fractions import Fraction


def blocked(*args, **kwargs):
    raise RuntimeError('Rede desabilitada no motor local.')


socket.create_connection = blocked
socket.socket.connect = blocked
socket.socket.connect_ex = blocked
os.environ['OPENCV_LOG_LEVEL'] = 'ERROR'


def report(stage, phase, done=0, total=None):
    print('CONTENTLAB ' + json.dumps(dict(stage=stage, phase=phase, done=done, total=total)), flush=True)


def run(command):
    result = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if result.returncode:
        raise RuntimeError('FFmpeg/FFprobe falhou. Confira codecs, espaço em disco e integridade da mídia.')
    return result.stdout


def metadata(video):
    data = json.loads(run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_streams',
                           '-show_entries', 'format=start_time:stream=width,height,avg_frame_rate,r_frame_rate,duration,start_time,sample_aspect_ratio:stream_side_data=rotation:frame=best_effort_timestamp_time,pkt_duration_time', '-of', 'json', str(video)]))
    stream = data['streams'][0]
    frames = data.get('frames', [])
    if not frames:
        raise RuntimeError('Vídeo sem quadros decodificáveis.')
    try:
        rate = Fraction(stream['avg_frame_rate'])
    except (ValueError, ZeroDivisionError):
        rate = Fraction(stream['r_frame_rate'])
    if rate <= 0:
        raise RuntimeError('FPS inválido no vídeo.')
    points = [float(frame['best_effort_timestamp_time']) for frame in frames]
    intervals = [points[i + 1] - points[i] for i in range(len(points) - 1)]
    if any(interval <= 0 for interval in intervals):
        raise RuntimeError('Timestamps do vídeo não são crescentes; normalize a mídia antes de usar.')
    last = float(frames[-1].get('pkt_duration_time') or 1 / rate)
    if stream.get('duration'):
        remaining = float(stream['duration']) - (points[-1] - points[0])
        if remaining >= -0.000002:
            last = max(0, remaining)
    intervals.append(last)
    width, height = int(stream['width']), int(stream['height'])
    rotation = next((side.get('rotation', 0) for side in stream.get('side_data_list', []) if 'rotation' in side), 0)
    sar = stream.get('sample_aspect_ratio', '1:1')
    if sar in ['N/A', '0:1']:
        sar = '1:1'
    if abs(rotation) % 180 == 90:
        width, height = height, width
        sar = ':'.join(reversed(sar.split(':')))
    offset = points[0] - float(data.get('format', {}).get('start_time') or points[0])
    return width, height, rate, intervals, sar, offset


def ffquote(value):
    return "'" + str(value).replace("'", "'\\''") + "'"


def process(source, target, output, workspace, vision):
    import cv2 as cv
    import numpy as np
    cv.setNumThreads(max(1, min(8, os.cpu_count() or 1)))
    report('preparing', 'Preparando foto, referência e timestamps')
    width, height, rate, intervals, sar, offset = metadata(target)
    if width % 2 or height % 2:
        raise RuntimeError('O MP4 H.264 requer dimensões pares; ajuste o vídeo antes de usar.')
    report('preparing', 'Preparando foto e identidade de referência')
    photo = cv.imread(str(source), cv.IMREAD_COLOR)
    if photo is None:
        raise RuntimeError('Não foi possível decodificar a foto.')
    source_faces = vision.faces(photo)
    if not source_faces:
        raise RuntimeError('Nenhum rosto encontrado na foto de origem.')
    if hasattr(vision, 'prepare_source'):
        vision.prepare_source(photo, source_faces[0])
    total = len(intervals)
    decoder = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', str(target), '-map', '0:v:0', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    reference, changed = None, 0
    entries = []
    try:
        for index, duration in enumerate(intervals):
            count = width * height * 3
            raw = decoder.stdout.read(count)
            if len(raw) != count:
                raise RuntimeError('O vídeo terminou antes dos timestamps informados.')
            frame = np.frombuffer(raw, dtype=np.uint8).reshape(height, width, 3).copy()
            faces = vision.faces(frame)
            if index == 0:
                if not faces:
                    raise RuntimeError('O primeiro quadro precisa mostrar o rosto de referência.')
                reference = vision.feature(frame, faces[0])
            for face in faces:
                if vision.matches(frame, face, reference):
                    frame = vision.swap(photo, source_faces[0], frame, face)
                    changed += 1
            image = Path(workspace) / ('frame-%08d.png' % index)
            if not cv.imwrite(str(image), frame):
                raise RuntimeError('Falha ao gravar quadro temporário. Confira espaço em disco.')
            entries.extend(['file ' + ffquote(image), 'option framerate 1000000', 'duration %.9f' % duration])
            report('processing', 'Processando rostos · quadro %d de %d' % (index + 1, total), index + 1, total)
        decoder.stdout.close()
        if decoder.wait() != 0:
            raise RuntimeError('Falha ao decodificar o vídeo.')
    finally:
        decoder.stdout.close()
        if decoder.poll() is None:
            decoder.terminate()
            try:
                decoder.wait(timeout=2)
            except subprocess.TimeoutExpired:
                decoder.kill()
                decoder.wait()
    if not changed:
        raise RuntimeError('Nenhum rosto correspondeu à referência. Nenhum resultado foi publicado.')
    playlist = Path(workspace) / 'frames.ffconcat'
    playlist.write_text('ffconcat version 1.0\n' + '\n'.join(entries) + '\n', encoding='utf-8')
    report('encoding', 'Codificando vídeo e preservando áudio', 0, total)
    # Per-frame PTS survive VFR input. The final packet keeps its original duration.
    # No B frames: packet order equals presentation order for the setts expression.
    # AAC is stream-copied; other codecs are explicitly transcoded for MP4 playback.
    audio = json.loads(run(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_name', '-of', 'json', str(target)]))
    copy_audio = all(stream.get('codec_name') == 'aac' for stream in audio.get('streams', []))
    args = ['ffmpeg', '-v', 'error', '-n', '-safe', '0', '-f', 'concat', '-i', str(playlist), '-itsoffset', str(-offset), '-i', str(target),
            '-map', '0:v:0', '-map', '1:a?', '-c:v', 'libx264', '-crf', '10', '-preset', 'veryfast',
            '-pix_fmt', 'yuv420p', '-vf', 'setsar=' + sar, '-bf', '0', '-fps_mode', 'passthrough', '-enc_time_base', '1:1000000',
            '-bsf:v', 'setts=duration=if(eq(N\\,%d)\\,%.9f/TB\\,DURATION)' % (total - 1, intervals[-1]),
            '-video_track_timescale', '1000000', '-c:a', 'copy' if copy_audio else 'aac']
    if not copy_audio:
        args += ['-q:a', '1.6']
    args += ['-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', str(output)]
    error_log = open(Path(workspace) / 'encode.log', 'w+')
    encoder = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=error_log, text=True)
    try:
        for line in encoder.stdout:
            if line.startswith('frame='):
                report('encoding', 'Codificando MP4', min(total, int(line.split('=')[1])), total)
        if encoder.wait() != 0:
            error_log.seek(0)
            raise RuntimeError('Falha ao codificar MP4/áudio: ' + error_log.read()[-500:])
    finally:
        encoder.stdout.close()
        error_log.close()
        if encoder.poll() is None:
            encoder.terminate()
            encoder.wait(timeout=2)
    report('validating', 'Vídeo codificado; conferindo saída')
    return {'frames': total, 'facesComposited': changed, 'audio': 'copy' if copy_audio else 'aac', 'fps': str(rate), 'provider': getattr(vision, 'providers', ['fixture'])[0]}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--models', required=True)
    parser.add_argument('--swapper', choices=['hyperswap_1a_256', 'hyperswap_1b_256'], default='hyperswap_1a_256')
    parser.add_argument('--crop-size', type=int, choices=[256, 512], default=256)
    parser.add_argument('--occlusion', action='store_true')
    parser.add_argument('--check', action='store_true')
    for name in ['source', 'target', 'output', 'workspace']:
        parser.add_argument('--' + name)
    args = parser.parse_args()
    if not args.check and not all((args.source, args.target, args.output, args.workspace)):
        parser.error('Informe origem, destino, saída e pasta temporária.')
    import importlib.util
    spec = importlib.util.spec_from_file_location('contentlab_neural', Path(__file__).with_name('neural.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    vision = module.NeuralVision(args.models, report, swapper=args.swapper, occlusion=args.occlusion, crop_size=args.crop_size)
    if args.check:
        vision.check()
        return
    metrics = process(args.source, args.target, args.output, args.workspace, vision)
    print('CONTENTLAB ' + json.dumps({'metrics': metrics}), flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        if isinstance(error, ModuleNotFoundError):
            message = f'Dependência Python ausente no runtime do Content Lab: {error.name}.'
        elif isinstance(error, MemoryError) or any(reason in str(error).lower() for reason in ('bad_alloc', 'out of memory', 'cannot allocate memory', 'failed to allocate memory')):
            message = 'O runtime ficou sem memória durante a inferência.'
        else:
            message = str(error) if isinstance(error, RuntimeError) else 'Confira NumPy/OpenCV, modelos locais e codecs; o motor não conseguiu processar.'
        print('CONTENTLAB ' + json.dumps({'error': message, 'code': getattr(error, 'code', 'FACE_ENGINE_PROCESS')}), flush=True)
        sys.exit(1)
