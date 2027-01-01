import {
  INTERNAL_PAGE_BATCH_SIZE,
  INTERNAL_TEXT_DETECTION_BATCH_SIZE,
  INTERNAL_TEXT_RECOGNITION_BATCH_SIZE,
  OCR_ENGINE_CREATE_TIMEOUT_MS,
} from './config';
import {resolveOcrModelAssets, type OcrModelDownloadProgress} from './models';
import {
  disposeLateOcrEngine,
  getOcrOrtRuntimeConfig,
  shouldUseOcrWorker,
  supportsWorkerFetch,
  withTimeout,
} from './runtime';
import type {LocalOcrEngine, OcrBackend, OcrModelSize, OcrRecognizer} from './types';

interface OcrEngineOptions {
  size: OcrModelSize;
  recognizer?: OcrRecognizer;
  timeoutMessage: string;
  onDownload?: (progress: OcrModelDownloadProgress) => void;
  signal?: AbortSignal;
}

/** One OCR engine for a short job. The OCR page keeps its own pool for whole books. */
export async function createOcrEngine({size, recognizer, timeoutMessage, onDownload, signal}: OcrEngineOptions): Promise<LocalOcrEngine> {
  const [{PaddleOCR}, models, canUseWorker] = await Promise.all([
    import('@paddleocr/paddleocr-js'),
    resolveOcrModelAssets(size, onDownload, recognizer),
    shouldUseOcrWorker() ? supportsWorkerFetch() : false,
  ]);
  signal?.throwIfAborted();

  const runtime = getOcrOrtRuntimeConfig();
  const create = (worker: boolean, backend: OcrBackend) => withTimeout(
    PaddleOCR.create({
      ...models,
      pipelineBatchSize: INTERNAL_PAGE_BATCH_SIZE,
      textDetectionBatchSize: INTERNAL_TEXT_DETECTION_BATCH_SIZE,
      textRecognitionBatchSize: INTERNAL_TEXT_RECOGNITION_BATCH_SIZE,
      worker,
      ortOptions: {backend, wasmPaths: runtime.wasmPaths, numThreads: 1, simd: true} as any,
    }) as Promise<LocalOcrEngine>,
    OCR_ENGINE_CREATE_TIMEOUT_MS,
    timeoutMessage,
    disposeLateOcrEngine,
  );

  // Same order as the OCR page: a worker first, then this thread, then without the GPU.
  const attempts: [boolean, OcrBackend][] = [[false, runtime.backend]];
  if (canUseWorker) attempts.unshift([true, runtime.backend]);
  if (runtime.backend !== 'wasm') attempts.push([false, 'wasm']);

  let lastError: unknown;
  for (const [worker, backend] of attempts) {
    signal?.throwIfAborted();
    try {
      return await create(worker, backend);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}
