import {OPS, type PDFPageProxy} from 'pdfjs-dist';
import type {TextItem} from 'pdfjs-dist/types/src/display/api';

import type {ContentsBox, ContentsPage} from './contents-boxes';

/** Characters that fonts without a proper mapping leave behind. */
const UNREADABLE = /[\u0000-\u0008\u000e-\u001f\ufffd\ue000-\uf8ff]/g;
const MIN_TEXT_LENGTH = 30;

const INVISIBLE = 3;
/** A picture this large, as a part of the page, is a scan. */
const MIN_SCAN_AREA = 0.5;

type Matrix = [number, number, number, number, number, number];
const multiply = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix =>
  [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];

/**
 * Scans often carry the text that another OCR program read, drawn invisibly or behind the picture. Nobody sees its
 * mistakes until they end up in an outline.
 */
export async function isTextHidden(page: PDFPageProxy): Promise<boolean> {
  const {fnArray, argsArray} = await page.getOperatorList();
  const {width, height} = page.getViewport({scale: 1, rotation: 0});
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let mode = 0;
  const saved: {matrix: Matrix; mode: number}[] = [];
  let visible = 0;
  let hidden = 0;
  const save = () => saved.push({matrix, mode});
  const restore = () => ({matrix, mode} = saved.pop() ?? {matrix, mode});

  fnArray.forEach((fn, i) => {
    const args = argsArray[i];
    if (fn === OPS.save) save();
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) restore();
    else if (fn === OPS.transform) matrix = multiply(matrix, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      save();
      if (args?.[0]) matrix = multiply(matrix, args[0]);
    } else if (fn === OPS.setTextRenderingMode) mode = args[0];
    else if (fn === OPS.showText) {
      const length = args[0]?.length ?? 0;
      if (mode === INVISIBLE) hidden += length;
      else visible += length;
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
      const area = Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
      // Whatever was drawn before is behind the picture now.
      if (fn !== OPS.paintImageMaskXObject && area > width * height * MIN_SCAN_AREA) {
        hidden += visible;
        visible = 0;
      }
    }
  });
  return hidden > visible;
}

const heightOf = ({bbox}: ContentsBox) => bbox[3] - bbox[1];

/** Reads a contents page from the text stored in the PDF. Returns null when there is none, or none that can be read. */
export async function readTextLayer(page: PDFPageProxy): Promise<ContentsPage | null> {
  const viewport = page.getViewport({scale: 1});
  const {items} = await page.getTextContent();

  const pieces: ContentsBox[] = [];
  for (const item of items as TextItem[]) {
    if (!item.str?.trim()) continue;
    const [a, b, c, d, e, f] = item.transform;
    const [x, y] = viewport.convertToViewportPoint(e, f);
    const [endX, endY] = viewport.convertToViewportPoint(e + a, f + b);
    // Lines that don't run from left to right on the page, such as a note in the margin.
    if (endX - x < Math.abs(endY - y)) continue;
    const height = Math.hypot(c, d);
    pieces.push({text: item.str, bbox: [x, y - height * 0.85, x + item.width, y + height * 0.15]});
  }

  // Footnote marks look like page numbers.
  const usual = pieces.map(heightOf).sort((a, b) => a - b)[Math.floor(pieces.length / 2)];
  const words = pieces.filter((piece) => heightOf(piece) > usual * 0.8 || !/^[\d*∗†‡]{1,2}$/.test(piece.text.trim()));

  const text = words.map((piece) => piece.text).join('');
  const unreadable = text.match(UNREADABLE)?.length ?? 0;
  if (text.length < MIN_TEXT_LENGTH || unreadable > text.length * 0.05) return null;
  return {pageNum: page.pageNumber, width: viewport.width, boxes: joinPieces(words)};
}

/** A PDF stores a line in pieces, one for each change of font. Puts neighbours together; a wide gap stays a gap. */
function joinPieces(pieces: ContentsBox[]): ContentsBox[] {
  const boxes: ContentsBox[] = [];
  const sorted = [...pieces].sort((a, b) => a.bbox[3] - b.bbox[3] || a.bbox[0] - b.bbox[0]);
  const lines: ContentsBox[][] = [];
  for (const piece of sorted) {
    const line = lines.at(-1);
    const height = heightOf(piece);
    // Raised and lowered letters, as in the LaTeX logo, still belong to their line.
    if (line && Math.abs(line[0].bbox[3] - piece.bbox[3]) < Math.max(height, heightOf(line[0])) * 0.35) line.push(piece);
    else lines.push([piece]);
  }
  for (const line of lines) {
    let open: ContentsBox | null = null;
    for (const piece of line.sort((a, b) => a.bbox[0] - b.bbox[0])) {
      const height = heightOf(piece);
      const gap: number = open ? piece.bbox[0] - open.bbox[2] : Infinity;
      if (open && gap < height * 0.6) {
        open.text += (gap > height * 0.15 && !/\s$/.test(open.text) && !/^\s/.test(piece.text) ? ' ' : '') + piece.text;
        open.bbox = [open.bbox[0], Math.min(open.bbox[1], piece.bbox[1]), Math.max(open.bbox[2], piece.bbox[2]), Math.max(open.bbox[3], piece.bbox[3])];
      } else {
        open = {text: piece.text, bbox: [...piece.bbox]};
        boxes.push(open);
      }
    }
  }
  return boxes;
}
