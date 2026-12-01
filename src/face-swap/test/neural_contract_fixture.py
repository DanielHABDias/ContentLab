"""Model contract tests with a fake runtime, clearly separate from inference tests."""
import importlib.util
from pathlib import Path
import numpy as np
spec=importlib.util.spec_from_file_location('neural',Path(__file__).parent.parent/'neural.py')
neural=importlib.util.module_from_spec(spec);spec.loader.exec_module(neural)

class FakeRuntime:
    disabled=False
    calls=[]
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
                if name.startswith('hyperswap_'):return [np.ones((1,3,256,256),np.float32),np.zeros((1,1,256,256),np.float32)]
                if name=='xseg_1':
                    assert inputs['input'].shape == (1, 256, 256, 3)
                    mask = np.ones((1, 256, 256, 1), np.float32)
                    mask[:, :, :128, :] = 0
                    return [mask]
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

advanced = neural.NeuralVision('/fixture', runtime=FakeRuntime, swapper='hyperswap_1b_256', occlusion=True)
output = advanced.swap(frame, face, frame, face)
assert output[32, 25].mean() == 30, 'XSeg should preserve the occluded pixels'
assert output[32, 40].mean() > 200, 'visible pixels should still use the synthesized face'
assert any(name == 'hyperswap_1b_256' for name, _ in FakeRuntime.calls)

detail = neural.NeuralVision('/fixture', runtime=FakeRuntime, crop_size=512)
crop = np.zeros((512, 512, 3), np.uint8)
for y, x in np.ndindex(2, 2):
    crop[y::2, x::2] = y * 100 + x * 50
detail.synthesize = lambda grid, identity: grid.astype(np.float32)
assert np.array_equal(detail.synthesize_crop(crop, identity), crop), 'four pixel grids must reassemble in place'
print('NEURAL_CONTRACT_OK: identity512, normalization, neural output, CPU fallback, telemetry disabled before sessions')
