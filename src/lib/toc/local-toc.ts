import type {PDFDocumentProxy} from 'pdfjs-dist';

import {OCR_PAGE_PREDICT_TIMEOUT_MS} from '$lib/ocr/config';
import {createOcrEngine} from '$lib/ocr/engine';
import {renderPdfPageAsCanvas} from '$lib/ocr/image-processing';
import type {OcrModelDownloadProgress} from '$lib/ocr/models';
import {withTimeout} from '$lib/ocr/runtime';
import type {LocalOcrEngine} from '$lib/ocr/types';
import type {RecognitionIgnoreRegion} from '$lib/pdf/recognition-ignore';
import type {AiTocItem} from '$lib/utils/toc';

import type {ContentsPage} from './contents-boxes';
import {parseContents} from './parse-contents';
import {CONTENTS_IMAGE_SIZE, isKnownScript, recognizeContentsPage} from './recognize-contents';
import {isTextHidden, readTextLayer} from './text-layer';

interface LocalTocOptions {
  pdfInstance: PDFDocumentProxy;
  pages: number[];
  recognitionIgnoreRegions?: RecognitionIgnoreRegion[];
  /** What to tell the user when the OCR model can't be loaded, and when a page takes too long. */
  messages: {noModel: string; timeout: string};
  signal?: AbortSignal;
  onProgress?: (current: number, total: number) => void;
  onDownload?: (progress: OcrModelDownloadProgress) => void;
}

export interface LocalToc {
  items: AiTocItem[];
  /** Titles whose page number is a guess from the entries around them. */
  guessedPages: string[];
}

const MIN_ENTRIES = 3;
/** With more guesses than this, the pages are probably not a contents list, or not one that can be read here. */
const MAX_GUESSED = 0.4;

const NOTHING: LocalToc = {items: [], guessedPages: []};

const isUsable = ({items, guessedPages}: LocalToc) =>
  items.length >= MIN_ENTRIES && guessedPages.length <= items.length * MAX_GUESSED;

/**
 * Makes an outline from contents pages without an AI provider: from the text printed on the page where there is any,
 * otherwise with OCR, all in this browser. Returns no items when the pages don't read like a contents list.
 */
export async function generateTocLocally(options: LocalTocOptions): Promise<LocalToc> {
  const {pdfInstance, pages, recognitionIgnoreRegions = [], messages, signal, onProgress, onDownload} = options;
  const contents: ContentsPage[] = [];
  let engine: LocalOcrEngine | null = null;
  const ignoredOn = (pageNum: number) => recognitionIgnoreRegions.filter((region) => region.pageNum === pageNum);

  onProgress?.(0, pages.length);
  const texts = new Map<number, ContentsPage>();
  const hiddenTexts = new Map<number, ContentsPage>();
  for (const pageNum of pages) {
    signal?.throwIfAborted();
    const {text, isHidden} = await readText(pdfInstance, pageNum, ignoredOn(pageNum));
    if (text) (isHidden ? hiddenTexts : texts).set(pageNum, text);
  }
  const isTextUsable = isUsable(parseContents([...texts.values()]));
  /** What another OCR program left in the file. Full of mistakes at times, but better than nothing. */
  const readHiddenText = (): LocalToc => {
    const toc = hiddenTexts.size ? parseContents(pages.flatMap((pageNum) => texts.get(pageNum) ?? hiddenTexts.get(pageNum) ?? [])) : NOTHING;
    return isUsable(toc) ? {items: toc.items, guessedPages: toc.guessedPages} : NOTHING;
  };

  try {
    for (const pageNum of pages) {
      signal?.throwIfAborted();
      const text = texts.get(pageNum);
      const alone = text && parseContents([text]);
      // The last contents page can hold a line or two, too few to judge it on its own.
      if (text && alone && (isUsable(alone) || (isTextUsable && alone.items.length < MIN_ENTRIES))) {
        contents.push(text);
      } else {
        engine ??= await createOcrEngine({size: 'tiny', timeoutMessage: messages.noModel, onDownload, signal}).catch((error) => {
          signal?.throwIfAborted();
          if (readHiddenText().items.length) return null;
          throw new Error(messages.noModel, {cause: error});
        });
        if (!engine) return readHiddenText();
        signal?.throwIfAborted();
        const page = await withTimeout(recognize(engine, pdfInstance, pageNum, ignoredOn(pageNum)), OCR_PAGE_PREDICT_TIMEOUT_MS, messages.timeout);
        if (!isKnownScript(page)) return readHiddenText();
        contents.push(page);
      }
      onProgress?.(contents.length, pages.length);
    }
  } finally {
    void engine?.dispose().catch(() => undefined);
  }
  signal?.throwIfAborted();

  const toc = parseContents(contents);
  return isUsable(toc) ? {items: toc.items, guessedPages: toc.guessedPages} : readHiddenText();
}

async function readText(instance: PDFDocumentProxy, pageNum: number, ignored: RecognitionIgnoreRegion[]): Promise<{text: ContentsPage | null; isHidden?: boolean}> {
  const page = await instance.getPage(pageNum);
  try {
    const text = await readTextLayer(page);
    if (!text) return {text};
    const isHidden = await isTextHidden(page);
    if (!ignored.length) return {text, isHidden};
    const {width, height} = page.getViewport({scale: 1});
    const isIgnored = ([x1, y1, x2, y2]: number[]) => ignored.some((region) => {
      const x = (x1 + x2) / 2 / width;
      const y = (y1 + y2) / 2 / height;
      return x > region.x && x < region.x + region.width && y > region.y && y < region.y + region.height;
    });
    return {text: {...text, boxes: text.boxes.filter((box) => !isIgnored(box.bbox))}, isHidden};
  } catch (error) {
    console.warn(`No text could be read from page ${pageNum}:`, error);
    return {text: null};
  } finally {
    page.cleanup();
  }
}

async function recognize(engine: LocalOcrEngine, instance: PDFDocumentProxy, pageNum: number, ignored: RecognitionIgnoreRegion[]): Promise<ContentsPage> {
  const canvas = await renderPdfPageAsCanvas(instance, pageNum, CONTENTS_IMAGE_SIZE);
  try {
    const context = canvas.getContext('2d');
    for (const region of context ? ignored : []) {
      context!.fillStyle = region.fill === 'black' ? '#000' : '#fff';
      context!.fillRect(region.x * canvas.width, region.y * canvas.height, region.width * canvas.width, region.height * canvas.height);
    }
    const page = await instance.getPage(pageNum);
    return await recognizeContentsPage(engine, {pageNum, canvas, scale: canvas.width / page.getViewport({scale: 1}).width});
  } finally {
    canvas.width = canvas.height = 1;
  }
}
