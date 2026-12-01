"""Content Lab's independent ONNX inference implementation for the local research profile.
No imports, execution, or source dependency on the FaceFusion application.
Model coordinate systems and tensor conventions are explicit compatibility contracts.
"""
import os
from pathlib import Path
import cv2 as cv
import numpy as np

# Normalized model alignment coordinates, not interchangeable identity encoders.
RECOGNITION_POINTS = np.float32([[.34191607,.46157411],[.65653393,.45983393],[.500225,.64050536],[.37097589,.82469196],[.63151696,.82325089]])
SYNTHESIS_POINTS = np.float32([[.36167656,.40387734],[.63696719,.40235469],[.50019687,.56044219],[.38710391,.72160547],[.61507734,.72034453]])
ESTIMATOR_POINTS = np.float32([[.37691676,.46864664],[.62285697,.46912813],[.50123859,.61331904],[.39308822,.725411],[.61150205,.72490465]])


def affine(points, template, size):
    matrix, _ = cv.estimateAffinePartial2D(np.asarray(points, np.float32), template * size, method=cv.RANSAC, ransacReprojThreshold=100)
    if matrix is None or not np.isfinite(matrix).all():
        raise RuntimeError('Não foi possível alinhar os landmarks do rosto.')
    return matrix


def aligned(frame, points, template, size):
    matrix = affine(points, template, size)
    return cv.warpAffine(frame, matrix, (size, size), flags=cv.INTER_AREA, borderMode=cv.BORDER_REPLICATE), matrix


def normalized_rgb(frame):
    return np.ascontiguousarray(((frame[..., ::-1].astype(np.float32) / 127.5) - 1).transpose(2, 0, 1)[None])


def unit(vector):
    flat = np.asarray(vector, np.float32).reshape(-1)
    length = float(np.linalg.norm(flat))
    if not np.isfinite(length) or length < 1e-8:
        raise RuntimeError('O modelo não produziu uma identidade facial válida.')
    return flat / length


def border_mask(size):
    blur = .3
    sigma = int(size * .5 * blur) / 4
    edge = max(int(size * .5 * blur) // 2, 1)
    mask = np.zeros((size, size), np.float32)
    mask[edge:size-edge, edge:size-edge] = 1
    return cv.GaussianBlur(mask, (0, 0), sigma)


class NeuralVision:
    def __init__(self, models, report=lambda *args: None, runtime=None, *, swapper='hyperswap_1a_256', occlusion=False, crop_size=256):
        if runtime is None:
            import onnxruntime as runtime
        # Called before provider discovery, session creation, or any inference.
        runtime.disable_telemetry_events()
        self.ort, self.models, self.report = runtime, Path(models), report
        available = runtime.get_available_providers()
        self.providers = ['CUDAExecutionProvider', 'CPUExecutionProvider'] if 'CUDAExecutionProvider' in available else ['CPUExecutionProvider']
        self.sessions = {}
        self.crop_size = crop_size
        self.mask = border_mask(crop_size)
        self.source_identity = None
        self.swapper = swapper
        self.occlusion = occlusion
        self.report('preparing', 'Motor neural local · ' + ('CUDA com fallback CPU' if len(self.providers) > 1 else 'CPU'))

    def session(self, name):
        if name not in self.sessions:
            options = self.ort.SessionOptions()
            options.intra_op_num_threads = max(1, min(8, os.cpu_count() or 1))
            options.inter_op_num_threads = 1
            options.log_severity_level = 3
            options.graph_optimization_level = self.ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            self.sessions[name] = self.ort.InferenceSession(str(self.models / (name + '.onnx')), sess_options=options, providers=self.providers)
        return self.sessions[name]

    def infer(self, name, values):
        try:
            outputs = self.session(name).run(None, {key: np.ascontiguousarray(value, dtype=np.float32) for key, value in values.items()})
        except Exception:
            if self.providers == ['CPUExecutionProvider']:
                raise
            # A CPU attempt uses fresh sessions; no cached CUDA context is reused.
            self.providers = ['CPUExecutionProvider']
            self.sessions.clear()
            self.report('preparing', 'Acelerador falhou · retomando inferência em CPU')
            outputs = self.session(name).run(None, {key: np.ascontiguousarray(value, dtype=np.float32) for key, value in values.items()})
        if any(not np.isfinite(value).all() for value in outputs):
            raise RuntimeError('O modelo retornou valores inválidos; nenhum resultado será publicado.')
        return outputs

    def refine(self, frame, box, points):
        estimate_matrix = affine(points, ESTIMATOR_POINTS, 1)
        estimate = self.infer('fan_68_5', {'input': cv.transform(np.float32(points)[None], estimate_matrix)})[0][0]
        estimate = cv.transform(np.float32(estimate)[None], cv.invertAffineTransform(estimate_matrix))[0]
        jaw = estimate[16] - estimate[0]
        angle = (round(float(np.degrees(np.arctan2(jaw[1], jaw[0]))) / 90) * 90) % 360
        scale = 195 / max(1, float(max(box[2] - box[0], box[3] - box[1])))
        center = (box[:2] + box[2:]) / 2
        matrix = np.float32([[scale, 0, 128-center[0]*scale], [0, scale, 128-center[1]*scale]])
        rotation = cv.getRotationMatrix2D((128, 128), angle, 1)
        combined = (np.vstack([rotation, [0,0,1]]) @ np.vstack([matrix, [0,0,1]]))[:2]
        crop = cv.warpAffine(frame, combined, (256, 256))
        lab = cv.cvtColor(crop, cv.COLOR_RGB2LAB)
        if float(lab[..., 0].mean()) < 30:
            lab[..., 0] = cv.createCLAHE(clipLimit=2).apply(lab[..., 0])
        crop = cv.cvtColor(lab, cv.COLOR_LAB2RGB)
        predictions, heatmap = self.infer('2dfan4', {'input': crop.astype(np.float32).transpose(2,0,1)[None] / 255})
        confidence = float(np.clip(heatmap.max(axis=(2,3)).mean() / .9, 0, 1))
        if confidence <= .5:
            return np.float32(points)
        landmarks = cv.transform((predictions[0, :, :2] * 4)[None], cv.invertAffineTransform(combined))[0]
        return np.float32([landmarks[36:42].mean(axis=0), landmarks[42:48].mean(axis=0), landmarks[30], landmarks[48], landmarks[54]])

    def faces(self, frame):
        height, width = frame.shape[:2]
        factor = min(1, 640/width, 640/height)
        sw, sh = max(1, int(width*factor)), max(1, int(height*factor))
        smaller = cv.resize(frame, (sw, sh)) if factor < 1 else frame
        canvas = np.zeros((640,640,3), np.float32)
        canvas[:sh,:sw] = smaller
        # The detector expects BGR [0,1], unlike ArcFace/HyperSwap's RGB [-1,1].
        candidates = self.infer('yoloface_8n', {'input': canvas.transpose(2,0,1)[None] / 255})[0][0].T
        candidates = candidates[candidates[:,4] > .5]
        if not len(candidates):
            return []
        boxes = candidates[:,:4].copy()
        boxes[:,:2] -= boxes[:,2:] / 2
        keep = cv.dnn.NMSBoxes(boxes.tolist(), candidates[:,4].tolist(), .5, .4)
        result = []
        for index in np.asarray(keep).reshape(-1):
            row, xywh = candidates[index], boxes[index]
            box = np.float32([xywh[0]*width/sw, xywh[1]*height/sh, (xywh[0]+xywh[2])*width/sw, (xywh[1]+xywh[3])*height/sh])
            points = row[5:].reshape(5,3)[:,:2] * [width/sw, height/sh]
            points = self.refine(frame, box, points)
            result.append({'box': box, 'points': points, 'score': float(row[4])})
        return sorted(result, key=lambda face: float((face['box'][2]-face['box'][0])*(face['box'][3]-face['box'][1])), reverse=True)

    def feature(self, frame, face):
        if 'identity' not in face:
            crop, _ = aligned(frame, face['points'], RECOGNITION_POINTS, 112)
            identity = self.infer('arcface_w600k_r50', {'input': normalized_rgb(crop)})[0]
            if identity.size != 512:
                raise RuntimeError('O encoder de identidade não é compatível com HyperSwap (512 valores).')
            face['identity'] = unit(identity)
        return face['identity']

    def prepare_source(self, photo, face):
        self.source_identity = self.feature(photo, face).reshape(1,512)

    def matches(self, frame, face, reference):
        return (1-float(np.dot(self.feature(frame, face), reference))) / 2 < .3

    def synthesize(self, crop, identity):
        # Neutral weight 0.5 means no target-identity admixture. No encoder substitution.
        generated = self.infer(self.swapper, {'source': identity, 'target': normalized_rgb(crop)})[0]
        if generated.shape != (1,3,256,256):
            raise RuntimeError('Saída HyperSwap incompatível com o contrato 256 px.')
        return np.clip((generated[0].transpose(1,2,0) * .5 + .5), 0, 1)[..., ::-1] * 255

    def occlusion_mask(self, crop):
        sample = cv.resize(crop, (256, 256), interpolation=cv.INTER_AREA)
        visible = self.infer('xseg_1', {'input': sample[None].astype(np.float32) / 255})[0]
        if visible.shape != (1, 256, 256, 1):
            raise RuntimeError('Saída XSeg incompatível com a máscara de oclusão.')
        soft = cv.GaussianBlur(np.clip(visible[0, :, :, 0], 0, 1), (0, 0), 5)
        return cv.resize(np.clip((soft - .5) * 2, 0, 1), (self.crop_size, self.crop_size))

    def synthesize_crop(self, crop, identity):
        stride = self.crop_size // 256
        # Each pass sees the entire aligned face on a distinct pixel grid.
        output = np.empty(crop.shape, np.float32)
        for y in range(stride):
            for x in range(stride):
                output[y::stride, x::stride] = self.synthesize(crop[y::stride, x::stride], identity)
        return output

    def check(self):
        crop = np.zeros((256, 256, 3), np.uint8)
        points = SYNTHESIS_POINTS * 256
        self.faces(crop)
        self.refine(crop, np.float32([0, 0, 255, 255]), points)
        identity = self.feature(crop, {'points': points}).reshape(1, 512)
        aligned_crop = np.zeros((self.crop_size, self.crop_size, 3), np.uint8)
        self.synthesize_crop(aligned_crop, identity)
        if self.occlusion:
            self.occlusion_mask(aligned_crop)

    def swap(self, photo, source_face, frame, face):
        if self.source_identity is None:
            self.prepare_source(photo, source_face)
        crop, matrix = aligned(frame, face['points'], SYNTHESIS_POINTS, self.crop_size)
        pixels = self.synthesize_crop(crop, self.source_identity)
        mask = np.minimum(self.mask, self.occlusion_mask(crop)) if self.occlusion else self.mask
        inverse = cv.invertAffineTransform(matrix)
        dimensions = (frame.shape[1], frame.shape[0])
        alpha = np.clip(cv.warpAffine(mask, inverse, dimensions), 0, 1)[..., None]
        projected = cv.warpAffine(pixels, inverse, dimensions, borderMode=cv.BORDER_REPLICATE)
        return np.clip(frame.astype(np.float32)*(1-alpha) + projected*alpha, 0, 255).astype(np.uint8)
