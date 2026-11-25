"""Explicit offline QA fixtures, real model inference, and photographic baseline.
Never called by production. All depicted faces are original procedural illustrations.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import sys
sys.dont_write_bytecode=True
import cv2 as cv
import numpy as np


def load(name,file):
    spec=importlib.util.spec_from_file_location(name,file);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

here=Path(__file__).parent
engine=load('engine',here.parent/'engine.py')
generator=load('generator',here/'synthetic_faces.py')
parser=argparse.ArgumentParser();parser.add_argument('--directory',required=True);parser.add_argument('--models');parser.add_argument('--prepare',action='store_true');args=parser.parse_args()
root=Path(args.directory);root.mkdir(parents=True,exist_ok=True)

if args.prepare:
    cv.imwrite(str(root/'source.png'),generator.portrait(identity=0))
    frames=[generator.portrait(identity=1),generator.portrait(identity=1,mouth=10),generator.portrait(identity=1,yaw=25),generator.portrait(identity=1,occlusion=True)]
    frames.append(cv.warpAffine(frames[0],np.float32([[1,0,3],[0,1,-2]]),(240,240),borderMode=cv.BORDER_REFLECT_101))
    for index,frame in enumerate(frames):cv.imwrite(str(root/('input-%02d.png'%index)),frame)
    engine.run(['ffmpeg','-v','error','-n','-framerate','5','-i',str(root/'input-%02d.png'),'-f','lavfi','-i','sine=frequency=440:duration=1','-c:v','libx264','-crf','10','-pix_fmt','yuv420p','-c:a','aac','-shortest',str(root/'input.mp4')])
    print('BENCHMARK_PREPARED')
else:
    neural=load('neural',here.parent/'neural.py')
    baseline=load('baseline',here/'photographic_baseline.py')
    vision=neural.NeuralVision(args.models,engine.report)
    class BaselineVision(neural.NeuralVision):
        def swap(self,photo,source_face,frame,face):
            def row(item):
                box=item['box'];return np.r_[box[:2],box[2:]-box[:2],item['points'].reshape(-1),item['score']]
            return baseline.composite(photo,row(source_face),frame,row(face))
    legacy=BaselineVision(args.models,engine.report)
    # Share already loaded native sessions, not embeddings, so the renderer is the comparison variable.
    legacy.sessions=vision.sessions
    workspace=root/'baseline-work';workspace.mkdir(exist_ok=True)
    engine.process(root/'source.png',root/'input.mp4',root/'baseline.mp4',workspace,legacy)
    def frames(file):
        capture=cv.VideoCapture(str(file));result=[]
        while True:
            ok,frame=capture.read()
            if not ok:break
            result.append(frame)
        capture.release();return result
    before=frames(root/'input.mp4');after=frames(root/'neural.mp4');old=frames(root/'baseline.mp4')
    assert len(before)==len(after)==len(old)==5
    photo=cv.imread(str(root/'source.png'));source_faces=vision.faces(photo);assert source_faces
    source_identity=vision.feature(photo,source_faces[0])
    reference=vision.feature(before[0],vision.faces(before[0])[0])
    measurements=[];panels=[]
    labels=['frontal','boca','perfil aproximado','oclusão parcial','movimento']
    for index,(raw,previous,generated) in enumerate(zip(before,old,after)):
        detected=vision.faces(raw)
        matches=[face for face in detected if vision.matches(raw,face,reference)]
        assert len(matches)==1, 'Expected one matching synthetic face: '+labels[index]
        record={'fixture':labels[index],'detected':len(detected),'matched':len(matches),'neuralVsInputMAE':float(np.abs(generated.astype(float)-raw).mean()),'neuralVsBaselineMAE':float(np.abs(generated.astype(float)-previous).mean())}
        if matches:
            # Fixed target landmarks isolate output identity appearance from re-detection jitter.
            probes=[]
            for image in [raw,previous,generated]:
                probe=dict(matches[0]);probe.pop('identity',None);probes.append(float(np.dot(source_identity,vision.feature(image,probe))))
            record['sourceCosineInputBaselineNeural']=probes
        measurements.append(record)
        cells=[]
        for title,image in [('entrada',raw),('fotográfico',previous),('neural',generated)]:
            cell=cv.copyMakeBorder(image,28,0,0,0,cv.BORDER_CONSTANT,value=(18,18,22));cv.putText(cell,title,(8,20),cv.FONT_HERSHEY_SIMPLEX,.5,(230,230,230),1,cv.LINE_AA);cells.append(cell)
        panels.append(np.hstack(cells))
    cv.imwrite(str(root/'comparison.jpg'),np.vstack(panels))
    (root/'metrics.json').write_text(json.dumps({'scope':'Original illustrated synthetic faces; real detection/landmarks/ArcFace/HyperSwap; no FaceFusion execution; not a photorealistic parity benchmark','measurements':measurements},indent=2)+'\n')
    print('REAL_NEURAL_COMPARISON_OK '+json.dumps(measurements))
