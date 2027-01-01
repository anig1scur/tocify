// What both readers of contents pages share: text boxes, page numbers, lines.

/** [left, top, right, bottom], in the same unit on every page, so that indents can be compared. */
export type Box = [number, number, number, number];

export interface ContentsBox {
  text: string;
  bbox: Box;
  score?: number;
  /** A heading of the list that is printed without a page number. */
  isHeading?: boolean;
}

export interface ContentsPage {
  pageNum: number;
  width: number;
  boxes: ContentsBox[];
}

export interface PageNumberCell {
  pageNum: number;
  bbox: Box;
  /** The number was read together with the title, so only its place at the end of the line is known. */
  isInText?: boolean;
}

export interface RowOfBoxes {
  boxes: ContentsBox[];
  hasLeader: boolean;
}

export const LEADER_CHARS = '.·•…‥⋯。﹒・‧∙,，:;\'"`~_=*—–\\-';


export const normalize = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim();
export const MIN_SCORE = 0.5;
export const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};
export const heightOf = ({bbox}: ContentsBox) => bbox[3] - bbox[1];

const LOOKS_LIKE_NUMBER = new RegExp(`^[\\s${LEADER_CHARS}(\\[]*([\\dOoIlJj!|SBZ]{1,4})[)\\]\\s${LEADER_CHARS}]*$`);

/** "49-82", or "49 82" when the dash got lost. */
const PAGE_RANGE = new RegExp(`^[\\s${LEADER_CHARS}]*(\\d{1,4})\\s*[-–—~\\s]\\s*(\\d{1,4})[\\s.]*$`);

/** "103, 107, 108": an entry that several pages belong to. Starts at the first. */
const PAGE_LIST = new RegExp(`^(?:(.*[^\\s,，、])\\s+)?(\\d{1,4})(?:\\s*[-–—~]\\s*\\d{1,4})?(?:\\s*[,，、]\\s*\\d{1,4}(?:\\s*[-–—~]\\s*\\d{1,4})?)+$`);

/** Splits "SP 1, 2 103, 107" into its title and the first page. Pages climb, which tells them from a list in the title. */
export function readPageList(text: string): {title: string; page: number} | null {
  const match = text.match(PAGE_LIST);
  if (!match) return null;
  const pages = text.slice(match[1]?.length ?? 0).match(/\d+/g)!.map(Number);
  return pages.every((page, i) => i === 0 || page > pages[i - 1]) ? {title: match[1] ?? '', page: pages[0]} : null;
}

/** "1O3" and "l2" are what OCR makes of 103 and 12. Needs one real digit, or a place in the number column. */
export function readPageNumber(text: string, isInColumn: boolean): number | null {
  const list = readPageList(normalize(text));
  if (list && !list.title) return list.page || null;
  const range = normalize(text).match(PAGE_RANGE);
  if (range && Number(range[1]) <= Number(range[2])) return Number(range[1]) || null;
  const match = normalize(text).match(LOOKS_LIKE_NUMBER);
  if (!match || (!/\d/.test(match[1]) && !isInColumn)) return null;
  const digits = match[1]
    .replace(/[Oo]/g, '0').replace(/[IlJj!|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
  const page = Number(digits);
  return page > 0 ? page : null;
}

export function joinBoxes(boxes: ContentsBox[]): string {
  let text = '';
  let end = -Infinity;
  for (const box of boxes) {
    const needsSpace = box.bbox[0] - end > heightOf(box) * 0.18 && text !== '' && !/\s$/.test(text) && !/^\s/.test(box.text);
    text += (needsSpace ? ' ' : '') + box.text;
    end = box.bbox[2];
  }
  return text;
}

/** Positions of the longest run of page numbers that never goes back. */
export function longestClimb(pages: number[]): Set<number> {
  const lengths = pages.map(() => 1);
  const before = pages.map(() => -1);
  let best = 0;
  for (let i = 0; i < pages.length; i++) {
    for (let j = 0; j < i; j++) {
      if (pages[j] <= pages[i] && lengths[j] + 1 > lengths[i]) {
        lengths[i] = lengths[j] + 1;
        before[i] = j;
      }
    }
    if (lengths[i] > lengths[best]) best = i;
  }
  const kept = new Set<number>();
  for (let i = pages.length ? best : -1; i >= 0; i = before[i]) kept.add(i);
  return kept;
}

/** "一〇五" and "百五" are both 105. */
export function readNumerals(digits: number[]): number | null {
  if (!digits.length) return null;
  if (!digits.some((digit) => digit >= 10)) return Number(digits.join('')) || null;
  let total = 0;
  let digit: number | null = null;
  for (const value of digits) {
    if (value < 10) {
      digit = value;
    } else {
      total += (digit ?? 1) * value;
      digit = null;
    }
  }
  return total + (digit ?? 0);
}
