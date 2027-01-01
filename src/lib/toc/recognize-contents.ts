import {convertLocalResult} from '$lib/ocr/image-processing';
import type {LocalOcrEngine} from '$lib/ocr/types';

import {median, readPageNumber, type ContentsBox, type ContentsPage, type PageNumberCell} from './contents-boxes';
import {isLeader, parseContents} from './parse-contents';

/** Longest side of the picture a contents page is read from, in pixels. */
export const CONTENTS_IMAGE_SIZE = 1600;

/** More sensitive than for body text: a page number is often a single digit standing alone. */
const DETECTION = {textDetLimitSideLen: CONTENTS_IMAGE_SIZE, textDetBoxThresh: 0.4, textDetThresh: 0.2};
const MIN_NUMBER_SCORE = 0.6;
const ENLARGED_LINE = 44;
const MAX_PICTURE_SCORE = 0.9;

interface ContentsPicture {
  pageNum: number;
  canvas: HTMLCanvasElement;
  /** Pixels per unit of the page, so that pages drawn at different scales can be compared. */
  scale: number;
}

/** Reads one contents page with the OCR engine. Page numbers it misses or misreads get a second, closer look. */
export async function recognizeContentsPage(engine: LocalOcrEngine, {pageNum, canvas, scale}: ContentsPicture): Promise<ContentsPage> {
  const [result] = await engine.predict(canvas, DETECTION);
  const read: ContentsBox[] = result ? convertLocalResult(pageNum, result, canvas).lines : [];
  const boxes = await rereadAfterPictures(engine, canvas, read);
  const page: ContentsPage = {pageNum, width: canvas.width, boxes};

  const cells = parseContents([page]).doubtfulCells;
  if (cells.length) page.boxes = await rereadNumbers(engine, canvas, boxes, cells);

  return {
    ...page,
    width: page.width / scale,
    boxes: page.boxes.map((box) => ({...box, bbox: box.bbox.map((value) => value / scale) as ContentsBox['bbox']})),
  };
}

/**
 * A small picture in front of a title is read as a letter: "EAP1" is a film icon and "AP 1". Reads such lines again
 * without what stands before the first gap, and keeps that if the engine is clearly surer of it.
 */
async function rereadAfterPictures(engine: LocalOcrEngine, source: HTMLCanvasElement, boxes: ContentsBox[]): Promise<ContentsBox[]> {
  const context = source.getContext('2d', {willReadFrequently: true});
  const letters = boxes.map(({text}) => text).join('');
  const isLatin = (letters.match(/\p{Script=Latin}/gu)?.length ?? 0) > (letters.match(/\p{L}/gu)?.length ?? 0) * 0.9;
  if (!context || !isLatin) return boxes;

  const starts = new Map<ContentsBox, number>();
  for (const box of boxes) {
    if ((box.score ?? 1) > MAX_PICTURE_SCORE || !/^\S\s?[\p{Lu}\d]/u.test(box.text)) continue;
    const end = findEndOfPicture(context, box.bbox);
    if (end !== null) starts.set(box, end);
  }
  if (!starts.size) return boxes;

  const lines = [...starts].map(([box, start]) => ({box, bbox: [start, box.bbox[1], box.bbox[2], box.bbox[3]] as ContentsBox['bbox']}));
  const texts = await readEnlarged(engine, source, lines.map(({bbox}) => bbox));
  const better = new Map(lines.flatMap(({box, bbox}, i) => {
    const text = texts[i].map((line) => line.text).join(' ');
    const score = Math.min(1, ...texts[i].map((line) => line.score ?? 0));
    return texts[i].length && score > (box.score ?? 1) + 0.05 ? [[box, {text, score, bbox}]] as const : [];
  }));
  return boxes.map((box) => better.get(box) ?? box);
}

/** Where the line goes on after a picture as wide as it is high. Null when it starts with a letter. */
function findEndOfPicture(context: CanvasRenderingContext2D, [x1, y1, x2, y2]: ContentsBox['bbox']): number | null {
  const [left, top, width, height] = [Math.floor(x1), Math.floor(y1), Math.ceil(x2 - x1), Math.ceil(y2 - y1)];
  if (width < height * 2) return null;
  const {data} = context.getImageData(left, top, Math.min(width, height * 3), height);
  const columns = data.length / 4 / height;
  const light = (x: number, y: number) => data[(y * columns + x) * 4 + 1];
  const paper = median(Array.from({length: columns * height}, (_, i) => data[i * 4 + 1]));
  const hasInk = Array.from({length: columns}, (_, x) => Array.from({length: height}, (_, y) => light(x, y)).some((value) => value < paper - 50));
  const start = hasInk.indexOf(true);
  const end = hasInk.indexOf(false, start);
  const next = end < 0 ? -1 : hasInk.indexOf(true, end);
  if (start < 0 || next < 0 || end - start < height * 0.55 || next - end < height * 0.1) return null;
  return left + (end + next) / 2;
}

/** Reads parts of the picture, put under each other on one enlarged picture. Returns the lines found in each. */
async function readEnlarged(engine: LocalOcrEngine, source: HTMLCanvasElement, parts: ContentsBox['bbox'][]): Promise<ContentsBox[][]> {
  const enlarged = parts.map((bbox) => ({bbox, width: (bbox[2] - bbox[0]) * ENLARGED_LINE / (bbox[3] - bbox[1])}));
  const pitch = ENLARGED_LINE * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(Math.max(...enlarged.map(({width}) => width))) + pitch;
  canvas.height = pitch * parts.length;
  const context = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
  if (!context) return parts.map(() => []);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  enlarged.forEach(({bbox: [x1, y1, x2, y2], width}, i) => {
    context.drawImage(source, x1, y1, x2 - x1, y2 - y1, pitch / 2, pitch * i + pitch / 4, width, ENLARGED_LINE);
  });

  const [result] = await engine.predict(canvas, {...DETECTION, textDetLimitSideLen: 64});
  const lines: ContentsBox[] = result ? convertLocalResult(0, result, canvas).lines : [];
  canvas.width = canvas.height = 1;
  return parts.map((_, i) => lines
    .filter(({bbox}) => Math.floor((bbox[1] + bbox[3]) / 2 / pitch) === i)
    .sort((a, b) => a.bbox[0] - b.bbox[0]));
}

/** Gives doubtful page numbers a second, closer look. */
async function rereadNumbers(engine: LocalOcrEngine, source: HTMLCanvasElement, boxes: ContentsBox[], cells: PageNumberCell[]): Promise<ContentsBox[]> {
  const lines = await readEnlarged(engine, source, cells.map(({bbox}) => bbox));
  let updated = boxes;
  cells.forEach(({bbox, isInText}, i) => {
    const line = lines[i]
      .filter((candidate) => candidate.score! >= MIN_NUMBER_SCORE && (isInText ? /\d$/.test(candidate.text) : readPageNumber(candidate.text, true) !== null))
      .at(-1);
    if (!line) return;
    if (isInText) {
      const number = line.text.match(/\d{1,4}$/)![0];
      updated = updated.map((box) => box.bbox[1] === bbox[1] && box.bbox[3] === bbox[3] && box.bbox[0] < bbox[0] && box.bbox[2] > bbox[0]
        ? {...box, text: box.text.replace(/\d{1,4}$/, number)} : box);
      return;
    }
    const isInside = (box: ContentsBox) => {
      const y = (box.bbox[1] + box.bbox[3]) / 2;
      return y > bbox[1] && y < bbox[3] && box.bbox[2] > bbox[0] && box.bbox[0] < bbox[2];
    };
    // A title that runs into the number was read in one piece; leave that alone.
    if (boxes.some((box) => isInside(box) && box.bbox[0] < bbox[0] && readPageNumber(box.text, true) === null && box.score! >= 0.5)) return;
    const height = bbox[3] - bbox[1];
    updated = [
      ...updated.filter((box) => !isInside(box) || box.bbox[0] < bbox[0]),
      {text: line.text, score: line.score, bbox: [bbox[0] + height * 0.3, bbox[1] + height * 0.1, bbox[2] - height * 0.35, bbox[3] - height * 0.1]},
    ];
  });
  return updated;
}

/**
 * The model knows Chinese, Japanese and Latin letters. It still returns something for Korean or Russian: characters it is
 * unsure of, or Latin look-alikes with capitals in the middle of words ("TeopéA").
 */
export function isKnownScript({boxes}: ContentsPage): boolean {
  const titles = boxes.filter((box) => /\p{L}{2}/u.test(box.text) && !isLeader(box));
  const words = titles.flatMap(({text}) => text.match(/\p{L}{4,}/gu) ?? []);
  const mixed = words.filter((word) => /\p{Ll}\p{Lu}/u.test(word));
  return median(titles.map(({score = 1}) => score)) > 0.85 && mixed.length <= words.length * 0.5;
}
