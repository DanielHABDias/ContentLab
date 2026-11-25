"""Offline integration fixture: real compositing/FFmpeg, deliberately fake detection.
Does not import FaceFusion, read personal media, fetch models or claim model inference.
"""
import importlib.util
import json
import sys
sys.dont_write_bytecode = True
from pathlib import Path
import subprocess
import tempfile
import numpy as np
import cv2 as cv

spec = importlib.util.spec_from_file_location('contentlab_engine', Path(__file__).parent.parent / 'engine.py')
engine = importlib.util.module_from_spec(spec)
spec.loader.exec_module(engine)
baseline_spec = importlib.util.spec_from_file_location('baseline', Path(__file__).with_name('photographic_baseline.py'))
baseline = importlib.util.module_from_spec(baseline_spec)
baseline_spec.loader.exec_module(baseline)


class SyntheticVision:
    def content_assessment(self, frame):
        raise AssertionError('Content classification must never run in the face-swap pipeline')

    def check_content(self, frame):
        raise AssertionError('Legacy content classification must never run')

    def faces(self, image):
        h, w = image.shape[:2]
        return [np.float32([0, 0, w, h, .32*w, .36*h, .68*w, .36*h, .5*w, .55*h, .37*w, .73*h, .63*w, .73*h, .99])]

    def feature(self, image, face):
        return np.float32([1, 0])

    def matches(self, image, face, reference):
        return True

    def swap(self, photo, source_face, frame, face):
        return baseline.composite(photo, source_face, frame, face)


def probe(file):
    return json.loads(engine.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_streams', '-show_entries', 'frame=best_effort_timestamp_time:stream=duration,nb_frames,width,height', '-of', 'json', str(file)]))


def check(source, target, work):
    output = work / 'output.mp4'
    work.mkdir()
    result = engine.process(source, target, output, work, SyntheticVision())
    before, after = probe(target), probe(output)
    p0 = [float(frame['best_effort_timestamp_time']) for frame in before['frames']]
    p1 = [float(frame['best_effort_timestamp_time']) for frame in after['frames']]
    assert len(p0) == len(p1), (p0, p1)
    assert max(abs((a-p0[0]) - (b-p1[0])) for a,b in zip(p0,p1)) < .000003, (p0,p1)
    assert abs(float(before['streams'][0]['duration']) - float(after['streams'][0]['duration'])) < .002, (before['streams'],after['streams'])
    first = lambda file: engine.run(['ffmpeg', '-v', 'error', '-i', str(file), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'])
    assert first(target) != first(output), 'compositing must modify the frame'
    assert result['facesComposited'] > 0
    return output


with tempfile.TemporaryDirectory(prefix='contentlab-engine-fixture-') as folder:
    root = Path(folder)
    photo = np.zeros((64,64,3), np.uint8)
    photo[:,:,0] = np.arange(64, dtype=np.uint8)[:,None] * 4
    photo[:,:,1] = np.arange(64, dtype=np.uint8)[None,:] * 4
    photo[:,:,2] = 180
    source = root / 'photo.png'
    cv.imwrite(str(source), photo)
    video = root / 'cfr.mp4'
    engine.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=30000/1001:d=0.21', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.21', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', str(video)])
    output = check(source, video, root / 'cfr-work')
    packets = lambda file: engine.run(['ffmpeg', '-v', 'error', '-i', str(file), '-map', '0:a:0', '-c', 'copy', '-f', 'data', '-'])
    assert packets(video) == packets(output), 'AAC packets must be preserved'
    # Distinct per-frame timings, including a repeated final image from concat.
    for i in range(3):
        cv.imwrite(str(root / ('v%d.png' % i)), np.full((64,64,3), [20+i*25, 40, 90], np.uint8))
    playlist = root / 'input.ffconcat'
    playlist.write_text("ffconcat version 1.0\nfile 'v0.png'\nduration 0.04\nfile 'v1.png'\nduration 0.12\nfile 'v2.png'\nduration 0.08\nfile 'v2.png'\n")
    vfr = root / 'vfr.mp4'
    engine.run(['ffmpeg', '-v', 'error', '-safe', '0', '-f', 'concat', '-i', str(playlist), '-fps_mode', 'vfr', '-c:v', 'libx264', str(vfr)])
    check(source, vfr, root / 'vfr-work')
    print('ENGINE_FIXTURE_OK: real pixels, CFR/VFR timestamps, frame count, AAC packets; detection/identity simulated')
