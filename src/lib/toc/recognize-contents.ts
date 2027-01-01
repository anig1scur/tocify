import {convertLocalResult} from '$lib/ocr/image-processing';
import type {LocalOcrEngine} from '$lib/ocr/types';

import {isLeader, median, parseContents, readPageNumber, type ContentsBox, type ContentsPage, type PageNumberCell} from './parse-contents';

/** Longest side of the picture a contents page is read from, in pixels. */
export const CONTENTS_IMAGE_SIZE = 1600;

/** More sensitive than for body text: a page number is often a single digit standing alone. */
const DETECTION = {textDetLimitSideLen: CONTENTS_IMAGE_SIZE, textDetBoxThresh: 0.4, textDetThresh: 0.2};
const MIN_NUMBER_SCORE = 0.6;
const ENLARGED_LINE = 44;

interface ContentsPicture {
  pageNum: number;
  canvas: HTMLCanvasElement;
  /** Pixels per unit of the page, so that pages drawn at different scales can be compared. */
  scale: number;
}

/** Reads one contents page with the OCR engine. Page numbers it misses or misreads get a second, closer look. */
export async function recognizeContentsPage(engine: LocalOcrEngine, {pageNum, canvas, scale}: ContentsPicture): Promise<ContentsPage> {
  const [result] = await engine.predict(canvas, DETECTION);
  const boxes: ContentsBox[] = result ? convertLocalResult(pageNum, result, canvas).lines : [];
  const page: ContentsPage = {pageNum, width: canvas.width, boxes};

  const cells = parseContents([page]).doubtfulCells;
  if (cells.length) page.boxes = await rereadNumbers(engine, canvas, boxes, cells);

  return {
    ...page,
    width: page.width / scale,
    boxes: page.boxes.map((box) => ({...box, bbox: box.bbox.map((value) => value / scale) as ContentsBox['bbox']})),
  };
}

/** Puts the cells under each other on one enlarged picture and reads them in one go. */
async function rereadNumbers(engine: LocalOcrEngine, source: HTMLCanvasElement, boxes: ContentsBox[], cells: PageNumberCell[]): Promise<ContentsBox[]> {
  const enlarged = cells.map(({bbox}) => {
    const zoom = ENLARGED_LINE / (bbox[3] - bbox[1]);
    return {bbox, zoom, width: (bbox[2] - bbox[0]) * zoom};
  });
  const pitch = ENLARGED_LINE * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(Math.max(...enlarged.map(({width}) => width))) + pitch;
  canvas.height = pitch * cells.length;
  const context = canvas.getContext('2d', {alpha: false, willReadFrequently: true});
  if (!context) return boxes;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  enlarged.forEach(({bbox: [x1, y1, x2, y2], width}, i) => {
    context.drawImage(source, x1, y1, x2 - x1, y2 - y1, pitch / 2, pitch * i + pitch / 4, width, ENLARGED_LINE);
  });

  const [result] = await engine.predict(canvas, {...DETECTION, textDetLimitSideLen: 64});
  const lines = result ? convertLocalResult(0, result, canvas).lines : [];
  canvas.width = canvas.height = 1;

  let updated = boxes;
  enlarged.forEach(({bbox}, i) => {
    const line = lines
      .filter((candidate) => Math.floor((candidate.bbox[1] + candidate.bbox[3]) / 2 / pitch) === i)
      .filter((candidate) => candidate.score >= MIN_NUMBER_SCORE && readPageNumber(candidate.text, true) !== null)
      .at(-1);
    if (!line) return;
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
