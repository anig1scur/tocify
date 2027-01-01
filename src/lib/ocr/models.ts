import {
  OCR_MODEL_BASE_URL,
  OCR_MODEL_CACHE_NAME,
  OCR_MODEL_CONFIGS,
  OCR_MODEL_CONNECT_TIMEOUT_MS,
  OCR_RECOGNIZERS,
} from './config';
import type { OcrModelSize, OcrRecognizer } from './types';

export type OcrModelDownloadProgress = {
  loadedBytes: number;
  totalBytes: number;
};

type ResolvedModelAssets = {
  textDetectionModelName: string;
  textDetectionModelAsset: { url: string };
  textRecognitionModelName: string;
  textRecognitionModelAsset: { url: string };
};

// One download per file per page session; every engine in the worker pool reads the same blob URL.
const blobUrlByFile = new Map<string, Promise<string>>();
const knownSizeByFile = new Map<string, number>();

function cacheKeyFor(fileName: string) {
  return new Request(new URL(`/__ocr-models/${fileName}`, location.origin).href);
}

async function openModelCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null;
    return await caches.open(OCR_MODEL_CACHE_NAME);
  } catch {
    return null;
  }
}

async function removeOldModelCaches() {
  try {
    if (typeof caches === 'undefined') return;
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith('tocify-ocr-models-') && name !== OCR_MODEL_CACHE_NAME)
        .map((name) => caches.delete(name)),
    );
  } catch {
    // Storage can be unavailable (private windows); downloads still work without it.
  }
}

async function readBody(
  response: Response,
  onBytes: (loaded: number, total: number) => void,
): Promise<Blob> {
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body) {
    const blob = await response.blob();
    onBytes(blob.size, blob.size);
    return blob;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onBytes(loaded, Math.max(total, loaded));
    }
  }
  return new Blob(chunks as BlobPart[], { type: 'application/x-tar' });
}

async function fetchFromSource(
  url: string,
  onBytes: (loaded: number, total: number) => void,
): Promise<Blob> {
  const controller = new AbortController();
  const connectTimer = setTimeout(() => controller.abort(), OCR_MODEL_CONNECT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, { mode: 'cors', signal: controller.signal });
  } finally {
    clearTimeout(connectTimer);
  }

  if (!response.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
  }

  const blob = await readBody(response, onBytes);
  if (blob.size === 0) {
    throw new Error(`Downloaded an empty file from ${url}`);
  }
  return blob;
}

async function loadModelFile(
  fileName: string,
  onBytes: (loaded: number, total: number) => void,
): Promise<Blob> {
  const cache = await openModelCache();
  if (cache) {
    try {
      const cached = await cache.match(cacheKeyFor(fileName));
      if (cached) {
        const blob = await cached.blob();
        if (blob.size > 0) {
          onBytes(blob.size, blob.size);
          return blob;
        }
      }
    } catch {
      // Fall through to the network.
    }
  }

  const errors: string[] = [];
  // One retry: a dropped connection on a large file shouldn't fail the whole run.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const blob = await fetchFromSource(`${OCR_MODEL_BASE_URL}${fileName}`, onBytes);
      if (cache) {
        void cache
          .put(cacheKeyFor(fileName), new Response(blob, { headers: { 'Content-Type': 'application/x-tar' } }))
          .catch(() => undefined);
      }
      return blob;
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      onBytes(0, knownSizeByFile.get(fileName) || 0);
    }
  }

  throw new Error(`Could not download the OCR model ${fileName}.\n${errors.join('\n')}`);
}

function getModelBlobUrl(
  fileName: string,
  onBytes: (loaded: number, total: number) => void,
): Promise<string> {
  const existing = blobUrlByFile.get(fileName);
  if (existing) {
    void existing.then(() => {
      const size = knownSizeByFile.get(fileName) || 0;
      onBytes(size, size);
    }, () => undefined);
    return existing;
  }

  const pending = loadModelFile(fileName, (loaded, total) => {
    if (total) knownSizeByFile.set(fileName, total);
    onBytes(loaded, total);
  }).then((blob) => {
    knownSizeByFile.set(fileName, blob.size);
    onBytes(blob.size, blob.size);
    return URL.createObjectURL(blob);
  });

  blobUrlByFile.set(fileName, pending);
  pending.catch(() => blobUrlByFile.delete(fileName));
  return pending;
}

/**
 * Downloads (or reads from Cache Storage) the detection and recognition packages for a model size
 * and returns PaddleOCR.js options that point at in-memory blob URLs, so the worker pool never
 * downloads the same model again and later visits skip the download entirely.
 */
export async function resolveOcrModelAssets(
  size: OcrModelSize,
  onProgress?: (progress: OcrModelDownloadProgress) => void,
  recognizer?: OcrRecognizer,
): Promise<ResolvedModelAssets> {
  void removeOldModelCaches();

  const config = OCR_MODEL_CONFIGS[size];
  const recognition = recognizer
    ? OCR_RECOGNIZERS[recognizer]
    : { name: config.textRecognitionModelName, file: config.textRecognitionModelFile };
  const files = [config.textDetectionModelFile, recognition.file];
  const loadedByFile = new Map<string, number>();
  const totalByFile = new Map<string, number>();

  const report = () => {
    if (!onProgress) return;
    let loadedBytes = 0;
    let totalBytes = 0;
    for (const file of files) {
      loadedBytes += loadedByFile.get(file) || 0;
      totalBytes += totalByFile.get(file) || 0;
    }
    onProgress({ loadedBytes, totalBytes: Math.max(totalBytes, loadedBytes) });
  };

  const [detUrl, recUrl] = await Promise.all(
    files.map((file) => getModelBlobUrl(file, (loaded, total) => {
      loadedByFile.set(file, loaded);
      totalByFile.set(file, total);
      report();
    })),
  );

  return {
    textDetectionModelName: config.textDetectionModelName,
    textDetectionModelAsset: { url: detUrl },
    textRecognitionModelName: recognition.name,
    textRecognitionModelAsset: { url: recUrl },
  };
}
