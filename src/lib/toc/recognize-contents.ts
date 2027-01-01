import {convertLocalResult} from '$lib/ocr/image-processing';
import type {LocalOcrEngine} from '$lib/ocr/types';

import {median, readPageNumber, type ContentsBox, type ContentsPage, type PageNumberCell} from './contents-boxes';
import {parseContents} from './parse-contents';
import {isVertical, turnVertical} from './vertical-contents';

/** Longest side of the picture a contents page is read from, in pixels. */
export const CONTENTS_IMAGE_SIZE = 1600;

/** More sensitive than for body text: a page number is often a single digit standing alone. */
const DETECTION = {textDetLimitSideLen: CONTENTS_IMAGE_SIZE, textDetBoxThresh: 0.4, textDetThresh: 0.2};
const MIN_NUMBER_SCORE = 0.6;
const ENLARGED_LINE = 44;
const ENLARGED_SQUARE = 28;
const MAX_PICTURE_SCORE = 0.9;

interface ContentsPicture {
  pageNum: number;
  canvas: HTMLCanvasElement;
  /** Pixels per unit of the page, so that pages drawn at different scales can be compared. */
  scale: number;
  /** Draws the page again, this many times larger. */
  enlarge?: (times: number) => Promise<HTMLCanvasElement>;
}

/** Finds and reads the lines on a picture of a page. */
export async function readLines(engine: LocalOcrEngine, canvas: HTMLCanvasElement, options = DETECTION): Promise<ContentsBox[]> {
  const [result] = await engine.predict(canvas, options);
  return result ? convertLocalResult(0, result, canvas).lines : [];
}

/** Reads one contents page with the OCR engine. Page numbers it misses or misreads get a second, closer look. */
export async function recognizeContentsPage(engine: LocalOcrEngine, picture: ContentsPicture, lines?: ContentsBox[]): Promise<ContentsPage> {
  const {pageNum, canvas, scale} = picture;
  const read = lines ?? await readLines(engine, canvas);
  if (isVertical(read)) return readVertical(engine, picture, read);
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

/** Two digits of a page number can share the square of one character, so the numbers are read from a larger picture. */
const VERTICAL_ZOOM = 2;

async function readVertical(engine: LocalOcrEngine, {pageNum, canvas: small, scale, enlarge}: ContentsPicture, read: ContentsBox[]): Promise<ContentsPage> {
  const canvas = await enlarge?.(VERTICAL_ZOOM) ?? small;
  const zoom = canvas.width / small.width;
  const resize = (boxes: ContentsBox[], by: number) => boxes.map((box) => ({...box, bbox: box.bbox.map((value) => value * by) as ContentsBox['bbox']}));
  const context = canvas.getContext('2d', {willReadFrequently: true})!;
  const light = (left: number, top: number, width: number, height: number) => {
    const {data} = context.getImageData(left, top, width, height);
    return Array.from({length: width * height}, (_, i) => data[i * 4 + 1]);
  };
  const readParts = async (parts: ContentsBox['bbox'][], options = {}) => (await readEnlarged(engine, canvas, parts, options))
    .map((line) => ({text: line.map(({text}) => text).join(''), score: Math.min(1, ...line.map(({score = 0}) => score))}));
  const picture = {
    width: canvas.width, height: canvas.height, light,
    // One character alone is hard to find and to read, so each is printed three times, without the squeeze.
    readGlyphs: (parts: ContentsBox['bbox'][]) => readParts(parts, {times: 3, isSquare: true}),
    readAcross: (parts: ContentsBox['bbox'][]) => readParts(parts),
  };
  try {
    const page = await turnVertical(resize(read, zoom), picture);
    return {pageNum, width: page.width / zoom / scale, boxes: resize(page.boxes, 1 / zoom / scale)};
  } finally {
    if (canvas !== small) canvas.width = canvas.height = 1;
  }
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
async function readEnlarged(engine: LocalOcrEngine, source: HTMLCanvasElement, parts: ContentsBox['bbox'][], {times = 1, isSquare = false} = {}): Promise<ContentsBox[][]> {
  const lineHeight = isSquare ? ENLARGED_SQUARE : ENLARGED_LINE;
  const pitch = lineHeight * 2;
  const gap = lineHeight * 0.15;
  const enlarged = parts.map((bbox) => ({bbox, width: isSquare ? lineHeight : (bbox[2] - bbox[0]) * lineHeight / (bbox[3] - bbox[1])}));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(Math.max(...enlarged.map(({width}) => width + gap)) * times) + pitch;
  canvas.height = pitch * parts.length;
  const context = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
  if (!context) return parts.map(() => []);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  enlarged.forEach(({bbox: [x1, y1, x2, y2], width}, i) => {
    for (let time = 0; time < times; time++) {
      context.drawImage(source, x1, y1, x2 - x1, y2 - y1, pitch / 2 + time * (width + gap), pitch * i + pitch / 4, width, lineHeight);
    }
  });

  const lines = await readLines(engine, canvas, {...DETECTION, textDetLimitSideLen: 64});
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
