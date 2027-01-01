import type {PDFDocumentProxy} from 'pdfjs-dist';

import {OCR_PAGE_PREDICT_TIMEOUT_MS} from '$lib/ocr/config';
import {createOcrEngine} from '$lib/ocr/engine';
import {renderPdfPageAsCanvas} from '$lib/ocr/image-processing';
import type {OcrModelDownloadProgress} from '$lib/ocr/models';
import {withTimeout} from '$lib/ocr/runtime';
import type {LocalOcrEngine} from '$lib/ocr/types';
import type {RecognitionIgnoreRegion} from '$lib/pdf/recognition-ignore';

import {isSettled, pickReading, type Recognizer} from './choose-recognizer';
import type {ContentsBox, ContentsPage} from './contents-boxes';
import {CONTENTS_IMAGE_SIZE, readLines, recognizeContentsPage} from './recognize-contents';

interface PageReaderOptions {
  pdfInstance: PDFDocumentProxy;
  /** The recognizers to try on the first page, in this order. */
  recognizers: Recognizer[];
  messages: {noModel: string; timeout: string};
  signal?: AbortSignal;
  onDownload?: (progress: OcrModelDownloadProgress) => void;
}

/** Reads scanned contents pages. The first page decides which model reads all of them. */
export function createPageReader({pdfInstance, recognizers, messages, signal, onDownload}: PageReaderOptions) {
  const engines = new Map<Recognizer, LocalOcrEngine>();
  let chosen: Recognizer | null = null;

  const engineFor = async (recognizer: Recognizer) => {
    const loaded = engines.get(recognizer);
    if (loaded) return loaded;
    const engine = await createOcrEngine({
      size: 'tiny', timeoutMessage: messages.noModel, onDownload, signal, ...(recognizer !== 'default' && {recognizer}),
    });
    engines.set(recognizer, engine);
    signal?.throwIfAborted();
    return engine;
  };
  const inTime = <T>(work: Promise<T>) => withTimeout(work, OCR_PAGE_PREDICT_TIMEOUT_MS, messages.timeout);

  /** Reads the page with one model after the other until the result makes sense. */
  const chooseFor = async (canvas: HTMLCanvasElement) => {
    const readings: {recognizer: Recognizer; boxes: ContentsBox[]}[] = [];
    for (const recognizer of recognizers) {
      const engine = await engineFor(recognizer).catch((error) => {
        signal?.throwIfAborted();
        // Without the larger model, what the small one read may still do.
        if (readings.length) return null;
        throw new Error(messages.noModel, {cause: error});
      });
      if (!engine) break;
      const boxes = await inTime(readLines(engine, canvas));
      readings.push({recognizer, boxes});
      signal?.throwIfAborted();
      if (isSettled(recognizer, boxes)) break;
    }
    const best = pickReading(readings);
    for (const [recognizer, engine] of engines) {
      if (!best || recognizer === best.recognizer) continue;
      engines.delete(recognizer);
      void engine.dispose().catch(() => undefined);
    }
    return best;
  };

  return {
    /** Returns null when no model can read the page. */
    async read(pageNum: number, ignored: RecognitionIgnoreRegion[]): Promise<ContentsPage | null> {
      const draw = async (times: number) => {
        const canvas = await renderPdfPageAsCanvas(pdfInstance, pageNum, CONTENTS_IMAGE_SIZE * times);
        const context = canvas.getContext('2d');
        for (const region of context ? ignored : []) {
          context!.fillStyle = region.fill === 'black' ? '#000' : '#fff';
          context!.fillRect(region.x * canvas.width, region.y * canvas.height, region.width * canvas.width, region.height * canvas.height);
        }
        return canvas;
      };
      const canvas = await draw(1);
      try {
        let boxes: ContentsBox[] | undefined;
        if (!chosen) {
          const best = await chooseFor(canvas);
          if (!best) return null;
          ({recognizer: chosen, boxes} = best);
        }
        const engine = await engineFor(chosen);
        const page = await pdfInstance.getPage(pageNum);
        const scale = canvas.width / page.getViewport({scale: 1}).width;
        return await inTime(recognizeContentsPage(engine, {pageNum, canvas, scale, enlarge: draw}, boxes));
      } finally {
        canvas.width = canvas.height = 1;
      }
    },
    dispose() {
      for (const engine of engines.values()) void engine.dispose().catch(() => undefined);
      engines.clear();
    },
  };
}
