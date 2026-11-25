"""Regression: one flagged synthetic sample must not reject a whole research video.
Classification decisions are simulated; pixels, decoding, compositing and mux are real.
"""
import importlib.util
from pathlib import Path
import tempfile
import sys
sys.dont_write_bytecode=True
import numpy as np
import cv2 as cv


def load(name,file):
    spec=importlib.util.spec_from_file_location(name,file);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
here=Path(__file__).parent
engine=load('engine',here.parent/'engine.py')
baseline=load('baseline',here/'photographic_baseline.py')

class Vision:
    def __init__(self, flagged):self.flagged=set(flagged);self.samples=0;self.face_calls=0
    def content_assessment(self, frame):
        self.samples+=1
        return {'flagged':self.samples in self.flagged}
    def check_content(self, frame):
        # Legacy interface exposes the previous fail-on-first-sample implementation.
        if self.content_assessment(frame)['flagged']:raise RuntimeError('A análise de conteúdo bloqueou esta mídia. Nenhum vídeo será publicado.')
    def faces(self, frame):
        self.face_calls+=1
        h,w=frame.shape[:2]
        return [np.float32([0,0,w,h,.32*w,.36*h,.68*w,.36*h,.5*w,.55*h,.37*w,.73*h,.63*w,.73*h,.99])]
    def feature(self, frame, face):return np.float32([1,0])
    def matches(self, frame, face, reference):return True
    def swap(self, photo, source, frame, target):return baseline.composite(photo,source,frame,target)

with tempfile.TemporaryDirectory(prefix='contentlab-content-rate-') as folder:
    root=Path(folder)
    photo=np.zeros((32,32,3),np.uint8);photo[:,:,0]=np.arange(32,dtype=np.uint8)[:,None]*7;photo[:,:,1]=120;photo[:,:,2]=180
    cv.imwrite(str(root/'source.png'),photo)
    engine.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:s=32x32:r=2:d=13','-c:v','libx264',str(root/'input.mp4')])
    accepted=Vision([5]);work=root/'accept';work.mkdir()
    engine.process(root/'source.png',root/'input.mp4',root/'accepted.mp4',work,accepted)
    assert accepted.samples==13 and (root/'accepted.mp4').is_file()
    rejected=Vision([5,8]);work=root/'reject';work.mkdir()
    try:
        engine.process(root/'source.png',root/'input.mp4',root/'rejected.mp4',work,rejected)
        raise AssertionError('2/13 samples must exceed the 10% threshold')
    except RuntimeError as error:
        assert '2 de 13' in str(error), str(error)
    assert rejected.samples==13 and rejected.face_calls==0 and not (root/'rejected.mp4').exists()
    assert engine.content_rate_exceeded(1,10) is False
    assert engine.content_rate_exceeded(2,10) is True
    print('CONTENT_RATE_REGRESSION_OK: full video denominator; 1/13 allowed, 2/13 blocked; exactly10% allowed; no source-photo or synthesis before decision')
