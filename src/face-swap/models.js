// Optional local research models. Binaries are never bundled with the app.
export const FACE_MODELS = [
  {
    "file": "hyperswap_1a_256.onnx",
    "sha256": "c0e98a8a03a238f461ed3d2570e426b49f46745ee400854a60dceeb70c246add",
    "license": "ResearchRAIL (declared); local non-commercial research profile",
    "purpose": "synthesis",
    "source": "https://huggingface.co/facefusion/models-3.3.0/blob/main/hyperswap_1a_256.onnx"
  },
  {
    "file": "arcface_w600k_r50.onnx",
    "sha256": "f1f79dc3b0b79a69f94799af1fffebff09fbd78fd96a275fd8f0cbbea23270d1",
    "license": "Non-Commercial research",
    "purpose": "identity embedding and reference matching",
    "source": "https://huggingface.co/facefusion/models-3.0.0/blob/main/arcface_w600k_r50.onnx"
  },
  {
    "file": "yoloface_8n.onnx",
    "sha256": "821cdbb1e65fbbabdde7dd0933f754797a343e56fd962729c61ffcefcd135929",
    "license": "GPL-3.0 (declared)",
    "purpose": "face detector",
    "source": "https://huggingface.co/facefusion/models-3.0.0/blob/main/yoloface_8n.onnx"
  },
  {
    "file": "2dfan4.onnx",
    "sha256": "678c6fa539d52335a31c980feefdf4a6e02d781d83dce00af8a894f114557285",
    "license": "MIT (declared)",
    "purpose": "68-point landmark refinement",
    "source": "https://huggingface.co/facefusion/models-3.0.0/blob/main/2dfan4.onnx"
  },
  {
    "file": "fan_68_5.onnx",
    "sha256": "ea05f7d9d014ae1d9cdc6e9c72643d8f00d198b5db3fdd384148ddff499a613e",
    "license": "OpenRAIL-M (declared)",
    "purpose": "68-from-5 landmark estimator",
    "source": "https://huggingface.co/facefusion/models-3.0.0/blob/main/fan_68_5.onnx"
  }
];

const XSEG = {
  file: 'xseg_1.onnx',
  sha256: 'c4d1498b8a03b5fe2a3a5d2ef2a0402ab03bd51edaf5b2d8d5fb764702a97dd3',
  license: 'GPL-3.0 (declared)',
};
const HYPERSWAP_1B = {
  file: 'hyperswap_1b_256.onnx',
  sha256: '5124031789c42f71b9558fb71954ef7aedb6da7ed9fac79293e23c61a792a73e',
  license: 'ResearchRAIL (declared)',
};

export const FACE_PROFILES = [
  {
    id: 'hyperswap-1a', level: 'Médio', name: 'HyperSwap 1a',
    description: 'Síntese em 256 px. Indicado para rostos bem visíveis.',
    models: FACE_MODELS,
  },
  {
    id: 'hyperswap-1a-xseg', level: 'Avançado', name: 'HyperSwap 1a + XSeg',
    description: 'Usa uma máscara de oclusão para preservar mãos e objetos à frente do rosto. Leva mais tempo por quadro.',
    models: [...FACE_MODELS, XSEG], occlusion: true,
  },
  {
    id: 'hyperswap-1a-512', level: 'Alta qualidade', name: 'HyperSwap 1a 512 + XSeg',
    description: 'Combina quatro passagens do HyperSwap para compor o rosto em 512 px. Indicado para close, com maior custo por quadro.',
    models: [...FACE_MODELS, XSEG], occlusion: true, cropSize: 512,
  },
  {
    id: 'hyperswap-1b-xseg', level: 'Avançado', name: 'HyperSwap 1b + XSeg',
    description: 'Modelo alternativo de 256 px com máscara de oclusão. Compare com o 1a no mesmo vídeo.',
    models: [HYPERSWAP_1B, ...FACE_MODELS.slice(1), XSEG], occlusion: true,
  },
];

export const DEFAULT_FACE_PROFILE = FACE_PROFILES[0].id;

// Official Hugging Face LFS metadata, verified 2026-12-01. Licenses remain
// upstream declarations; downloading does not grant commercial usage rights.
const MODEL_RELEASES = {
  '3.0.0': '728b9659bd9691bf32cbf7f61af478d94b7ba81e',
  '3.1.0': 'c9e3a503d8e84e91c5cd89ee2d510fe5e793e570',
  '3.3.0': '6271ab1c4619ceb2e534d65e0ec973f22a9aec38',
};
const MODEL_SIZES = {
  'hyperswap_1a_256.onnx': 402742682, 'hyperswap_1b_256.onnx': 402742682,
  'arcface_w600k_r50.onnx': 174388474, 'yoloface_8n.onnx': 12659761,
  '2dfan4.onnx': 97904803, 'fan_68_5.onnx': 944321, 'xseg_1.onnx': 70324286,
};
export const faceModelId = file => `face-${file.replace(/\.onnx$/, '')}`;
export function faceModelCatalog() {
  return [...FACE_MODELS, HYPERSWAP_1B, XSEG].map(model => {
    const release = model.file.startsWith('hyperswap') ? '3.3.0' : model === XSEG ? '3.1.0' : '3.0.0';
    const revision = MODEL_RELEASES[release];
    const origin = `https://huggingface.co/facefusion/models-${release}`;
    return {
      id: faceModelId(model.file), label: model.file, group: 'ai', kind: 'download',
      required: false, consent: true, runtime: 'face-model', version: revision,
      description: 'Peso opcional de troca de rosto; requer runtime Python, FFmpeg e bubblewrap.',
      license: model.license, licenseUrl: `${origin}/tree/${revision}`, origin,
      destination: `models/face-swap-neural/${model.file}`,
      artifacts: { any: { url: `${origin}/resolve/${revision}/${model.file}`, size: MODEL_SIZES[model.file], sha256: model.sha256 } },
    };
  });
}
