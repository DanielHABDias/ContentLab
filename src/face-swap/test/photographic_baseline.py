"""Previous photographic implementation retained only for explicit benchmark fixtures. Not shipped.
"""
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


