import type { OcrModelSize, OcrRecognizer, OcrResolutionQuality, OcrWasmPaths } from './types';

export const OCR_MIN_WORKER_POOL_SIZE = 1;
export const OCR_WORKER_POOL_SIZE_DEFAULT = 2;
export const OCR_MAX_WORKER_POOL_SIZE = 8;
export const OCR_RUNTIME_SETTINGS_STORAGE_KEY = 'tocify.ocr.runtimeSettings';
export const OCR_MODEL_SIZE_DEFAULT: OcrModelSize = 'tiny';
export const OCR_SELECTION_HISTORY_LIMIT = 80;
export const OCR_LINE_ID_KEY = '__tocifyOcrLineId';

export const INTERNAL_PAGE_BATCH_SIZE = 1;
export const INTERNAL_TEXT_DETECTION_BATCH_SIZE = 1;
export const INTERNAL_TEXT_RECOGNITION_BATCH_SIZE = 2;

export const OCR_BOX_EXTENSION_DEFAULT = 2.0;
export const OCR_BOX_EXTENSION_MIN = 1.0;
export const OCR_BOX_EXTENSION_MAX = 3.0;
export const OCR_BOX_EXTENSION_STEP = 0.1;
export const OCR_ENGINE_CREATE_TIMEOUT_MS = 45_000;
export const OCR_PAGE_PREDICT_TIMEOUT_MS = 120_000;

export const OCR_RESOLUTION_QUALITY_SIZES: Record<OcrResolutionQuality, number> = {
  low: 1200,
  standard: 1600,
  high: 2000,
  ultra: 2400,
};

// Official PP-OCRv6 ONNX packages (a tar holding inference.onnx + inference.yml), served from
// Cloudflare R2. The worker behind this address copies each file from Baidu's official bucket
// the first time it is asked for. The bucket itself is slower, so it is only the last resort.
const OCR_MODEL_BASE_URL = 'https://models.aeriszhu.com/paddleocr/';
const OCR_MODEL_OFFICIAL_BASE_URL =
  'https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/';

// Tried in this order. Ours comes twice: a dropped connection on a large file shouldn't send
// anyone to the slower one.
export const OCR_MODEL_BASE_URLS = [
  OCR_MODEL_BASE_URL,
  OCR_MODEL_BASE_URL,
  OCR_MODEL_OFFICIAL_BASE_URL,
];

export const OCR_MODEL_CACHE_NAME = 'tocify-ocr-models-v1';
export const OCR_MODEL_CONNECT_TIMEOUT_MS = 10_000;

export const OCR_MODEL_CONFIGS: Record<OcrModelSize, {
  textDetectionModelName: string;
  textDetectionModelFile: string;
  textRecognitionModelName: string;
  textRecognitionModelFile: string;
}> = {
  tiny: {
    textDetectionModelName: 'PP-OCRv6_tiny_det',
    textDetectionModelFile: 'PP-OCRv6_tiny_det_onnx_infer.tar',
    textRecognitionModelName: 'PP-OCRv6_tiny_rec',
    textRecognitionModelFile: 'PP-OCRv6_tiny_rec_onnx_infer.tar',
  },
  small: {
    textDetectionModelName: 'PP-OCRv6_small_det',
    textDetectionModelFile: 'PP-OCRv6_small_det_onnx_infer.tar',
    textRecognitionModelName: 'PP-OCRv6_small_rec',
    textRecognitionModelFile: 'PP-OCRv6_small_rec_onnx_infer.tar',
  },
  medium: {
    textDetectionModelName: 'PP-OCRv6_medium_det',
    textDetectionModelFile: 'PP-OCRv6_medium_det_onnx_infer.tar',
    textRecognitionModelName: 'PP-OCRv6_medium_rec',
    textRecognitionModelFile: 'PP-OCRv6_medium_rec_onnx_infer.tar',
  },
};

/** Recognition models that read more kinds of writing than the one of their size. They work with any detection model. */
export const OCR_RECOGNIZERS: Record<OcrRecognizer, {name: string; file: string}> = {
  // Japanese, and nearly three times as many Chinese characters as the tiny one.
  japanese: {name: OCR_MODEL_CONFIGS.small.textRecognitionModelName, file: OCR_MODEL_CONFIGS.small.textRecognitionModelFile},
  korean: {name: 'korean_PP-OCRv5_mobile_rec', file: 'korean_PP-OCRv5_mobile_rec_onnx_infer.tar'},
};

// Medium is several times heavier per page; give it more room before calling a page stuck.
export const OCR_PAGE_PREDICT_TIMEOUT_MULTIPLIER: Record<OcrModelSize, number> = {
  tiny: 1,
  small: 1,
  medium: 3,
};

export const OCR_TREE_STICKY_SEARCH_TOP = 48;
export const OCR_TREE_STICKY_SEARCH_HEIGHT = 36;
export const OCR_TREE_STICKY_GAP = 14;
export const OCR_TREE_STICKY_PAGE_TOP = OCR_TREE_STICKY_SEARCH_TOP + OCR_TREE_STICKY_SEARCH_HEIGHT + OCR_TREE_STICKY_GAP;
export const OCR_TREE_STICKY_PAGE_HEIGHT = 20;

export const PREVIEW_MIN_LOCATED_BOX_HEIGHT = 17;
export const PREVIEW_LOCATED_BOX_HORIZONTAL_PADDING = 32;
export const PREVIEW_MIN_SCALE = 0.5;
export const PREVIEW_MAX_SCALE = 8;
export const PREVIEW_DEFAULT_SCALE = 1.0;

const ORT_CDN_BASE_URL = 'https://registry.npmmirror.com/onnxruntime-web/1.26.0/files/dist/';

export const ORT_JSEP_WASM_PATHS: OcrWasmPaths = {
  mjs: `${ORT_CDN_BASE_URL}ort-wasm-simd-threaded.jsep.mjs`,
  wasm: `${ORT_CDN_BASE_URL}ort-wasm-simd-threaded.jsep.wasm`,
};

export const ORT_PLAIN_WASM_PATHS: OcrWasmPaths = {
  mjs: `${ORT_CDN_BASE_URL}ort-wasm-simd-threaded.mjs`,
  wasm: `${ORT_CDN_BASE_URL}ort-wasm-simd-threaded.wasm`,
};
