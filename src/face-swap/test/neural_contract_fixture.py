"""Model contract tests with a fake runtime, clearly separate from inference tests."""
import importlib.util
from pathlib import Path
import numpy as np
spec=importlib.util.spec_from_file_location('neural',Path(__file__).parent.parent/'neural.py')
neural=importlib.util.module_from_spec(spec);spec.loader.exec_module(neural)

class FakeRuntime:
    disabled=False
    calls=[]
    blocked=False
    class SessionOptions: pass
    class GraphOptimizationLevel: ORT_ENABLE_ALL=1
    @classmethod
    def disable_telemetry_events(cls): cls.disabled=True
    @classmethod
    def get_available_providers(cls):
        assert cls.disabled
        return ['CUDAExecutionProvider','CPUExecutionProvider']
    @classmethod
    def InferenceSession(cls,file,sess_options,providers):
        assert cls.disabled
        if providers[0]=='CUDAExecutionProvider':raise RuntimeError('fixture GPU failure')
        name=Path(file).stem
        class Session:
            def run(self,outputs,inputs):
                cls.calls.append((name,inputs))
                if name=='arcface_w600k_r50':return [np.arange(1,513,dtype=np.float32)[None]]
                if name=='hyperswap_1a_256':return [np.ones((1,3,256,256),np.float32),np.zeros((1,1,256,256),np.float32)]
                if name=='nsfw_1':return [np.full((1,9,1),1 if cls.blocked else 0,np.float32)]
                if name=='nsfw_2':return [np.float32([[1,0] if cls.blocked else [0,1]])]
                if name=='nsfw_3':return [np.zeros((1,4),np.float32)]
                raise AssertionError(name)
        return Session()

phases=[]
vision=neural.NeuralVision('/fixture',lambda *args:phases.append(args),runtime=FakeRuntime)
frame=np.full((64,64,3),30,np.uint8)
face={'box':np.float32([0,0,64,64]),'points':neural.SYNTHESIS_POINTS*64}
identity=vision.feature(frame,face)
assert identity.shape==(512,) and abs(float(np.linalg.norm(identity))-1)<1e-6
assert vision.providers==['CPUExecutionProvider']
assert any('retomando' in phase[1] for phase in phases)
vision.prepare_source(frame,face)
output=vision.swap(frame,face,frame,face)
assert output[32,32].mean()>200, 'must use neural output, not old photograph or optional zero mask'
name,inputs=next(item for item in FakeRuntime.calls if item[0]=='hyperswap_1a_256')
assert inputs['source'].shape==(1,512) and inputs['target'].shape==(1,3,256,256)
assert np.array_equal(inputs['source'][0],identity)
assert abs(float(inputs['target'].mean())-(30/127.5-1))<1e-6
vision.check_content(frame)
FakeRuntime.blocked=True
try:
    vision.check_content(frame)
    raise AssertionError('content guard did not block')
except RuntimeError as error:
    assert 'conteúdo bloqueou' in str(error)
print('NEURAL_CONTRACT_OK: identity512, normalization, neural output, CPU fallback, telemetry disabled before sessions, content guard')
