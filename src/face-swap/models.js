// Upstream LFS object identities; weights are never shipped or fetched by Content Lab.
export const FACE_MODELS = [
  { file: 'face_detection_yunet_2023mar.onnx', sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4', license: 'MIT', purpose: 'Detecção e cinco landmarks', source: 'https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet' },
  { file: 'face_recognition_sface_2021dec.onnx', sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79', license: 'Apache-2.0', purpose: 'Seleção por referência', source: 'https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface' },
];
