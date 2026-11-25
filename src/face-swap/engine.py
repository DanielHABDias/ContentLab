"""Original Content Lab aligned photographic face compositor; no FaceFusion code/imports.
YuNet detects landmarks, SFace selects the reference identity. No synthesis model.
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


class Vision:
    def __init__(self, models):
        import cv2
        import numpy as np
        self.cv = cv2
        self.np = np
        self.models = Path(models)
        try:
            self.gpu = bool(cv2.cuda.getCudaEnabledDeviceCount() > 0 and cv2.dnn.getAvailableTargets(cv2.dnn.DNN_BACKEND_CUDA))
        except Exception:
            self.gpu = False
        self.create()
        report('preparing', 'Detector local · ' + ('CUDA' if self.gpu else 'CPU'))

    def create(self):
        cv = self.cv
        backend = cv.dnn.DNN_BACKEND_CUDA if self.gpu else cv.dnn.DNN_BACKEND_OPENCV
        target = cv.dnn.DNN_TARGET_CUDA if self.gpu else cv.dnn.DNN_TARGET_CPU
        try:
            self.detector = cv.FaceDetectorYN.create(str(self.models / 'face_detection_yunet_2023mar.onnx'), '', (640, 640), 0.5, 0.3, 5000, backend, target)
            self.recognizer = cv.FaceRecognizerSF.create(str(self.models / 'face_recognition_sface_2021dec.onnx'), '', backend, target)
        except Exception:
            if not self.gpu:
                raise
            self.gpu = False
            report('preparing', 'Acelerador indisponível · usando CPU')
            self.create()

    def retry_cpu(self, operation):
        try:
            return operation()
        except self.cv.error:
            if not self.gpu:
                raise
            self.gpu = False
            self.create()
            report('processing', 'Falha no acelerador · retomando em CPU')
            return operation()

    def faces(self, frame):
        cv, np = self.cv, self.np
        h, w = frame.shape[:2]
        # Letterbox preserves aspect ratio and uses a bounded 640px detection canvas.
        scale = min(640 / w, 640 / h)
        width, height = max(1, round(w * scale)), max(1, round(h * scale))
        canvas = np.zeros((640, 640, 3), dtype=np.uint8)
        canvas[:height, :width] = cv.resize(frame, (width, height))
        result = self.retry_cpu(lambda: self.detector.detect(canvas))[1]
        if result is None:
            return []
        result = result.copy()
        result[:, :14] /= scale
        return sorted(result, key=lambda face: float(face[2] * face[3]), reverse=True)

    def feature(self, frame, face):
        def compute():
            aligned = self.recognizer.alignCrop(frame, face)
            result = self.recognizer.feature(aligned).reshape(-1).astype('float32')
            return result / max(float(self.np.linalg.norm(result)), 1e-8)
        return self.retry_cpu(compute)

    def matches(self, frame, face, reference):
        # Same normalized half-cosine definition, different embedding model/calibration.
        return (1 - float(self.np.dot(self.feature(frame, face), reference))) / 2 < 0.3


def transform(points):
    import cv2 as cv
    import numpy as np
    anchors = np.float32([[.32, .36], [.68, .36], [.50, .55], [.37, .73], [.63, .73]]) * 256
    matrix, _ = cv.estimateAffinePartial2D(np.asarray(points, dtype=np.float32).reshape(5, 2), anchors, method=cv.LMEDS)
    if matrix is None:
        raise RuntimeError('Landmarks insuficientes para alinhar o rosto.')
    return matrix


def composite(source, source_face, frame, target_face):
    """Align at 256px, match local color statistics and blend with a feathered box."""
    import cv2 as cv
    import numpy as np
    source_matrix = transform(source_face[4:14])
    target_matrix = transform(target_face[4:14])
    original = cv.warpAffine(source, source_matrix, (256, 256), flags=cv.INTER_CUBIC, borderMode=cv.BORDER_REFLECT_101).astype(np.float32)
    destination = cv.warpAffine(frame, target_matrix, (256, 256), flags=cv.INTER_CUBIC, borderMode=cv.BORDER_REFLECT_101).astype(np.float32)
    area = (slice(48, 208), slice(48, 208))
    for channel in range(3):
        src, dst = original[area][..., channel], destination[area][..., channel]
        gain = float(dst.std() / max(float(src.std()), 1.0))
        original[..., channel] = (original[..., channel] - float(src.mean())) * min(2, max(.5, gain)) + float(dst.mean())
    # No padding; edge feather corresponds to the reference blur control 0.3.
    mask = np.ones((256, 256), np.float32)
    mask[:2] = mask[-2:] = 0
    mask[:, :2] = mask[:, -2:] = 0
    mask = cv.GaussianBlur(mask, (0, 0), 256 * .3 / 4)
    inverse = cv.invertAffineTransform(target_matrix)
    size = (frame.shape[1], frame.shape[0])
    alpha = cv.warpAffine(mask, inverse, size)[..., None]
    warped = cv.warpAffine(np.clip(original, 0, 255), inverse, size, flags=cv.INTER_CUBIC)
    return np.clip(frame.astype(np.float32) * (1 - alpha) + warped * alpha, 0, 255).astype(np.uint8)


def ffquote(value):
    return "'" + str(value).replace("'", "'\\''") + "'"


def process(source, target, output, workspace, vision):
    import cv2 as cv
    import numpy as np
    cv.setNumThreads(max(1, min(8, os.cpu_count() or 1)))
    report('preparing', 'Preparando foto, referência e timestamps')
    photo = cv.imread(str(source), cv.IMREAD_COLOR)
    if photo is None:
        raise RuntimeError('Não foi possível decodificar a foto.')
    source_faces = vision.faces(photo)
    if not source_faces:
        raise RuntimeError('Nenhum rosto encontrado na foto de origem.')
    width, height, rate, intervals, sar, offset = metadata(target)
    if width % 2 or height % 2:
        raise RuntimeError('O MP4 H.264 requer dimensões pares; ajuste o vídeo antes de usar.')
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
                    frame = composite(photo, source_faces[0], frame, face)
                    changed += 1
            image = Path(workspace) / ('frame-%08d.png' % index)
            if not cv.imwrite(str(image), frame):
                raise RuntimeError('Falha ao gravar quadro temporário. Confira espaço em disco.')
            entries.extend(['file ' + ffquote(image), 'option framerate 1000000', 'duration %.9f' % duration])
            report('processing', 'Compondo rostos · quadro %d de %d' % (index + 1, total), index + 1, total)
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
    return {'frames': total, 'facesComposited': changed, 'audio': 'copy' if copy_audio else 'aac', 'fps': str(rate)}


def main():
    parser = argparse.ArgumentParser()
    for name in ['models', 'source', 'target', 'output', 'workspace']:
        parser.add_argument('--' + name, required=True)
    args = parser.parse_args()
    vision = Vision(args.models)
    process(args.source, args.target, args.output, args.workspace, vision)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        message = str(error) if isinstance(error, RuntimeError) else 'Confira NumPy/OpenCV, modelos locais e codecs; o motor não conseguiu processar.'
        print('CONTENTLAB ' + json.dumps({'error': message}), flush=True)
        sys.exit(1)
