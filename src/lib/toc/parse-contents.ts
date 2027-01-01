import type {AiTocItem} from '$lib/utils/toc';

import {
  heightOf, joinBoxes, LEADER_CHARS, longestClimb, median, MIN_SCORE, normalize, readNumerals, readPageList, readPageNumber,
  type Box, type ContentsBox, type ContentsPage, type PageNumberCell, type RowOfBoxes,
} from './contents-boxes';
import {readLooseEntries, readSpacedEntries, type LooseEntry} from './loose-contents';

// Turns the text boxes of printed contents pages into outline entries, without a model:
// numbering and indentation give the level, the right-hand column gives the page.

export interface ParsedContents {
  items: AiTocItem[];
  /** Titles whose page number could not be read and was filled in from their neighbours. */
  guessedPages: string[];
  /** Places where a page number should be but none was read, or one that can't be right. */
  doubtfulCells: PageNumberCell[];
}

interface Row {
  text: string;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
  /** Page number read from the row, if any. */
  page: number | null;
  /** The row ends in a page number that can't be used, such as "vii". */
  isFrontMatter: boolean;
  /** Dots lead from the title to the edge, so there is a page number even if none was read. */
  hasLeader: boolean;
  /** Where the page number is, or should be. */
  cell: PageNumberCell | null;
  /** Right edge of the page number, when it stands in the number column. */
  numberEnd: number | null;
  isHeading?: boolean;
}

interface Entry {
  /** Index of the contents page it is printed on. */
  sheet: number;
  title: string;
  page: number | null;
  cell: PageNumberCell | null;
  /** Dots lead to a page number, so a missing one was printed but not read. */
  hasLeader: boolean;
  /** Distance from the left edge of the title to the page-number column, in line heights. */
  reach: number;
  /** The page numbers follow the titles instead of standing in a column, so `reach` has no fixed edge to measure from. */
  isRagged: boolean;
  kind: Kind;
  /** A heading without a numbering, known from the layout. What follows belongs to it. */
  isGroup?: boolean;
  /** Belongs to the list although no page number is printed. */
  isHeading?: boolean;
}

type Kind =
  | 'part' | 'chapter' | 'section' | 'article' | 'item' | 'number' | 'roman' | 'letter'
  | 'cn' | 'cnParen' | 'numberParen' | 'plain'
  | `decimal${number}`;

const CN_NUMBER = '(?:[零〇一二三四五六七八九十百\\d]+|[ivx]+)';
/** Korean numbers its parts in Arabic or Chinese numerals, or spells them out. */
const KO_NUMBER = `(?:${CN_NUMBER}|[일이삼사오육칠팔구십]{1,3})`;
const WORD_NUMBER = '(?:\\d+|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';

const PART = new RegExp(`^(?:(?:part|book|volume)(?:[\\s.·・•-]+${WORD_NUMBER}\\b|\\d{1,2}(?!\\d))|第\\s*${CN_NUMBER}\\s*(?:部分|部(?!落)|篇|编|編|卷|巻|辑|輯|单元|單元)|[上中下前後后序続附]\\s*[篇编編]|本編|[上中下]\\s*[卷巻部]|(?:제\\s*${KO_NUMBER}|\\d{1,2})\\s*[부편권](?=[\\s.:：]|$))`, 'i');
const CHAPTER = new RegExp(`^(?:(?:chapter|chap\\.?|lesson|lecture|unit|module|kapitel|chapitre|cap[ií]tulo)[\\s.,:;·'’]*${WORD_NUMBER}\\b|第\\s*${CN_NUMBER}\\s*[章讲講课課回话話]|[序終终补補]\\s*章|\\d{1,2}\\s*章|(?:제\\s*${KO_NUMBER}|\\d{1,2})\\s*[장강](?=[\\s.:：]|$))`, 'i');
const SECTION = new RegExp(`^(?:section\\s+${WORD_NUMBER}\\b|第\\s*${CN_NUMBER}\\s*[节節条條]|(?:제\\s*${KO_NUMBER}|\\d{1,2})\\s*[절항](?=[\\s.:：]|$))`, 'i');
const DECIMAL = /^(?:(?:\d{1,3}|[A-Z])(?:\s?[.．]\s?\d{1,3})+|\d{1,2}(?:\s?[-·・]\s?\d{1,2}){1,3}(?=\D))(?!\d)/;
const NUMBER = /^(?:§\s?)?\d{1,3}[a-z]?(?:\s*[.．、:：)）]\s*|\s+)(?=\S)/i;
/** Small capitals come back in mixed case ("Ix."), so check that it is a numeral at all. */
const ROMAN = /^(?=[IVXLC])(?:X[CL]|L?X{0,3})(?:I[XV]|V?I{0,3})\s*[.．、:：)]\s*(?=\S)/i;
/** Old books divide a section further: 節, 款, 項. */
const ARTICLE = new RegExp(`^第\\s*${CN_NUMBER}\\s*款`);
const ITEM = new RegExp(`^第\\s*${CN_NUMBER}\\s*[項项]`);
const LETTER = /^(?:[A-Z]\s*[.．、:：)]\s+|[가나다라마바사아자차카타파하]\s*[.)]\s*)(?=\S)/;
const CN = /^[一二三四五六七八九十]+\s*[、.．]/;
const CN_PAREN = /^[(（][一二三四五六七八九十]+[)）]/;
const NUMBER_PAREN = /^[(（]\d{1,2}[)）]/;

/** A numbering with no title of its own yet, such as "Chapter 3" printed above its title. */
const BARE_NUMBERING = new RegExp(`^(?:(?:part|book|volume|chapter|lesson|lecture|unit|module|section|appendix)[\\s.,:;·'’]*(?:${WORD_NUMBER}|[A-Z])?|第\\s*${CN_NUMBER}\\s*\\p{Script=Han}{1,2}|제\\s*${KO_NUMBER}\\s*[부편권장강절]|[\\d.]+)[.:：]?$`, 'iu');

const CONTENTS_HEADING = /^(?:[\divxlc]{1,6}\s+)?(?:(?:table\s+of\s+)?contents|(?:brief|detailed)\s+contents|inhalt(?:sverzeichnis)?(?:\s*\/\s*contents)?|sommaire|sommario|table\s+des\s+mati[eè]res|[íi]ndice|sum[áa]rio|(?:[总總]\s*)?目\s*[录錄録次]|[月日]\s?次|も[くぐ<〈]じ|차\s*[례레]|목\s*차)(?:\s*[(（]?(?:continued|cont(?:'|’)?d\.?|续|續)[)）]?)?(?:\s+[\divxlc]{1,6})?$/i;
const COLUMN_HEADING = /^(?:(?:chapter|section|lesson)\s+)?pag[ef]s?$|^(?:chapter|section|页码|頁碼|頁)$/i;
const OUTER_MATTER_ZH = ['附\\s*[录錄録]', '(?:[自代总總]|推\\s*[荐薦]|作\\s*者|[译譯]\\s*者)?\\s*序(?!\\s*[章编編篇])', '凡\\s*例', '前\\s*[言記记]', '引\\s*言', '导\\s*[论言读]', '導\\s*[論言讀]', '[绪緒]\\s*[论論言]',
  '[後后]\\s*[記记序]', '跋', '[结結]\\s*[语論语論论語]', '[结結]束[语語]', '尾\\s*[声聲]', '[致鸣鳴]\\s*[谢謝]', '[谢謝]\\s*[辞辭詞词]', '[参參]考[文书書][献獻目]', '索\\s*引', '[译譯]\\s*[后後]?\\s*[记記]', '年\\s*表', '大事[记記]', '出版[说說]明'];
const OUTER_MATTER_JA = ['はじめに', 'はしがき', 'まえがき', '前書き?', '序\\s*[文説論]', '付\\s*[録記]', '補\\s*[遺論]', 'おわりに', '終わりに', 'あとがき', '後書き?', 'むすび', '結び', '解\\s*[説題]', '引用文献', '謝\\s*辞', '著者(?:紹介|略歴)', '年\\s*譜', '用語(?:集|解説)'];
const OUTER_MATTER_KO = ['머리\\s*[말글]', '(?:옮긴이|역자|저자|지은이|추천)?\\s*(?:서\\s*문|후\\s*기)(?=\\s*$)', '서\\s*론', '들어가(?:며|는\\s*[말글]|기\\s*전에)', '여는\\s*[말글]', '프롤로그', '일러\\s*두기', '감사의\\s*[말글]', '추천사', '옮긴이의?\\s*[말글]', '맺음말', '맺는\\s*[말글]', '나가(?:며|는\\s*[말글])',
  '닫는\\s*[말글]', '에필로그', '결\\s*론', '부\\s*록', '참고\\s*(?:문헌|자료|도서)', '찾아\\s*보기', '색\\s*인', '용어\\s*(?:해설|설명|집|정리)', '연\\s*[표보]'];
const OUTER_MATTER = new RegExp(`^(?:preface|foreword|introduction|prologue|acknowledge?ments?|about\\s+the\\s+authors?|epilogue|conclusions?|afterword|bibliography|(?:further\\s+)?references|notes|glossary|(?:\\p{L}+\\s+)?index(?:es)?\\b|list\\s+of\\s+|(?:appendix|appendices|anhang|annexe)(?!\\p{L})|${[...OUTER_MATTER_ZH, ...OUTER_MATTER_JA, ...OUTER_MATTER_KO].join('|')})`, 'iu');

/** Headings that stand over entries of their own, like a chapter, without a number. */
const UNNUMBERED_CHAPTER = /^(?:introduction|conclusions?|epilogue|prologue|appendix.*|附\s*[录錄録].*|引\s*言|导\s*[论言]|導\s*[論言]|绪\s*论|緒\s*論|结\s*[语论]|結\s*[語論]|序\s*[論説]|緒\s*言|付\s*録.*|はじめに|おわりに|[서결]\s*론|부\s*록.*|들어가며|나가며|프롤로그|에필로그)$/i;

const CLOSING_MATTER = /^(?:(?:\p{L}+\s+){0,2}(?:bibliography|index|credits|chronology|notes|glossary|contributors)\b|index\b|list\s+of\s+|[参參]考文[献獻]|索\s*引|[後后]\s*[記记]|跋|あとがき|찾아\s*보기|참고\s*문헌)/iu;

const LEADER_RUN = new RegExp(`(?:[${LEADER_CHARS}]\\s*){3,}`, 'g');
const TRAILING_LEADER = new RegExp(`[\\s${LEADER_CHARS}]+$`);
const ONLY_LEADER = new RegExp(`^[\\s${LEADER_CHARS}]*$`);
// A single dash ends a wrapped line; a run of them leads to a number.
const ENDS_IN_LEADER = /(?:[.·•…‥⋯。﹒・‧∙,:*]\s*){2,}$|(?:[-_—–~=]\s*){4,}$/;

/** OCR reads a row of dots as a nonsense word of a few round letters ("sseosssosse"), and is unsure of it. */
export function isLeader({text, bbox, score = 1}: ContentsBox): boolean {
  if (ONLY_LEADER.test(text)) return true;
  const letters = text.replace(/\s/g, '');
  const isFlat = bbox[2] - bbox[0] > (bbox[3] - bbox[1]) * 2.5;
  return score < 0.8 && isFlat && letters.length >= 4 && !/\p{Lu}{2}/u.test(letters) && letters.replace(/[aceosxrnt\d*+=.]/gi, '').length <= letters.length * 0.25;
}
/** Where the other columns start on a page whose numbers stand in front of or above the titles. */
function findOtherColumns(page: ContentsPage): number[] {
  const numbers = page.boxes.flatMap((box) => {
    const number = readPageNumber(box.text, false) ?? Number(normalize(box.text).match(/^(\d{1,4})\s+\S*\p{L}/u)?.[1] ?? 0);
    return number ? [{number, x: box.bbox[0], y: box.bbox[1]}] : [];
  }).sort((a, b) => a.x - b.x);
  const columns: (typeof numbers)[] = [];
  for (const number of numbers) {
    const column = columns.at(-1);
    if (column && number.x - column[column.length - 1].x < page.width * 0.15) column.push(number);
    else columns.push([number]);
  }
  if (columns.length < 2 || columns.length > 4) return [];

  const starts = columns.map((column) => Math.min(...column.map(({x}) => x)) - page.width * 0.01);
  const [top, bottom] = [Math.min(...numbers.map(({y}) => y)), Math.max(...numbers.map(({y}) => y))];
  const titles = page.boxes.filter(({text, bbox}) => /\p{L}{2}/u.test(text) && bbox[3] > top && bbox[1] < bottom);
  const isColumn = (column: typeof numbers, i: number) => {
    const edge = median(column.map(({x}) => x));
    const pages = [...column].sort((a, b) => a.y - b.y).map(({number}) => number);
    const inside = titles.filter(({bbox}) => bbox[0] >= starts[i] && bbox[2] < (starts[i + 1] ?? Infinity));
    return column.length >= 3 && column.filter(({x}) => Math.abs(x - edge) < page.width * 0.025).length >= column.length * 0.8
      && longestClimb(pages).size >= pages.length * 0.8 && inside.length >= column.length * 0.8;
  };
  return columns.every(isColumn) && !titles.some(({bbox}) => bbox[0] < starts[0] - page.width * 0.02) ? starts.slice(1) : [];
}

/** Splits a page into the columns it is printed in, in reading order. */
function splitColumns(page: ContentsPage): {boxes: ContentsBox[]; width: number}[] {
  const whole = [{boxes: page.boxes, width: page.width}];
  const middleOf = ({bbox}: ContentsBox) => (bbox[1] + bbox[3]) / 2;
  const starts = findOtherColumns(page);
  if (starts.length) {
    const edges = [-Infinity, ...starts, Infinity];
    return edges.slice(1).map((end, i) => ({boxes: page.boxes.filter(({bbox}) => bbox[0] >= edges[i] && bbox[0] < end), width: page.width / (edges.length - 1)}));
  }
  // Two printed columns have two columns of page numbers, far apart.
  const numbers = page.boxes
    .filter((box) => /^[^\d]*\d{1,4}$|[.·…\s]\d{1,4}$/.test(normalize(box.text)) && !/^[A-Z\d]{1,4}(?:[.．]\d+)+$/.test(normalize(box.text)))
    .sort((a, b) => a.bbox[2] - b.bbox[2]);
  if (numbers.length < 8) return whole;

  const gapBefore = (i: number) => numbers[i].bbox[2] - numbers[i - 1].bbox[2];
  let split = -1;
  for (let i = 3; i < numbers.length - 3; i++) {
    const isNearMiddle = Math.abs(numbers[i - 1].bbox[2] / page.width - 0.5) < 0.2;
    if (isNearMiddle && gapBefore(i) > page.width * 0.2 && (split < 0 || gapBefore(i) > gapBefore(split))) split = i;
  }
  if (split < 0) return whole;
  // Chapter numbers on the left and page numbers on the right belong to the same lines.
  const onTheLeft = numbers.slice(0, split).sort((a, b) => a.bbox[1] - b.bbox[1]).map((box) => readPageNumber(box.text, false));
  const steps = onTheLeft.slice(1).filter((number, i) => number !== null && onTheLeft[i] !== null && number - onTheLeft[i]! === 1);
  if (steps.length >= split * 0.6) return whole;

  const inLine = (column: ContentsBox[]) => {
    const edge = median(column.map(({bbox}) => bbox[2]));
    return column.filter(({bbox}) => Math.abs(bbox[2] - edge) < page.width * 0.03).map(middleOf);
  };
  const [left, right] = [inLine(numbers.slice(0, split)), inLine(numbers.slice(split))];
  // Nearly the last of the numbers on the left: the very last can be the number of the page itself, at its foot.
  const gutter = numbers[Math.floor((split - 1) * 0.9)].bbox[2] + page.width * 0.01;
  const isAcross = ({bbox}: ContentsBox) => bbox[0] < gutter - page.width * 0.05 && bbox[2] > gutter + page.width * 0.05;

  // Below the columns there can be running text, or a second list that is as wide as the page.
  const end = Math.min(Math.max(...left), Math.max(...right));
  const firstAcross = Math.min(...page.boxes.filter((box) => isAcross(box) && middleOf(box) > end).map(({bbox}) => bbox[1]));
  const top = Math.min(...left, ...right);
  const list = page.boxes.filter((box) => middleOf(box) > top - heightOf(box) && box.bbox[1] < firstAcross);
  const titlesOnTheRight = list.filter(({text, bbox}) => bbox[0] >= gutter - page.width * 0.01 && /\p{L}{2}/u.test(text));
  if (left.length < 4 || list.filter(isAcross).length > list.length * 0.08 || titlesOnTheRight.length < 4) return whole;

  const beside = page.boxes.filter(({bbox}) => bbox[1] < firstAcross);
  return [
    {boxes: beside.filter(({bbox}) => bbox[0] < gutter), width: page.width / 2},
    {boxes: beside.filter(({bbox}) => bbox[0] >= gutter), width: page.width / 2},
    {boxes: page.boxes.filter(({bbox}) => bbox[1] >= firstAcross), width: page.width},
  ];
}

/** Scans are rarely straight, so a title and its page number can sit on different heights. */
function findSlope(boxes: ContentsBox[]): number {
  const numbers = boxes.filter((box) => readPageNumber(box.text, false) !== null);
  const titles = boxes.filter((box) => /[\p{L}]{2,}/u.test(box.text));
  if (numbers.length < 3 || titles.length < 3) return 0;

  const middle = ({bbox}: ContentsBox, slope: number, x: number) => (bbox[1] + bbox[3]) / 2 - slope * x;
  let best = {slope: 0, score: -1};
  for (let step = 0; step <= 30; step++) {
    for (const slope of step ? [step * 0.001, step * -0.001] : [0]) {
      let score = 0;
      for (const number of numbers) {
        const y = middle(number, slope, number.bbox[0]);
        let closest = 1;
        for (const title of titles) {
          if (title.bbox[0] >= number.bbox[0]) continue;
          // A box runs along the slope itself, so its middle height belongs to its middle x.
          closest = Math.min(closest, Math.abs(y - middle(title, slope, (title.bbox[0] + title.bbox[2]) / 2)) / heightOf(number));
        }
        score += 1 - closest;
      }
      if (score > best.score * 1.02) best = {slope, score};
    }
  }
  return best.slope;
}

function groupIntoRows(boxes: ContentsBox[], leaders: ContentsBox[]): RowOfBoxes[] {
  const slope = findSlope(boxes);
  const straighten = (box: ContentsBox) => ({box, y: (box.bbox[1] + box.bbox[3]) / 2 - slope * ((box.bbox[0] + box.bbox[2]) / 2)});
  const placed = boxes.map(straighten).sort((a, b) => a.y - b.y);
  const placedLeaders = leaders.map(straighten);

  const rows: {y: number; height: number; boxes: ContentsBox[]}[] = [];
  for (const {box, y} of placed) {
    const height = heightOf(box);
    const row = rows.at(-1);
    if (row && Math.abs(y - row.y) < Math.max(Math.min(height, row.height) * 0.5, Math.max(height, row.height) * 0.3)) {
      row.boxes.push(box);
      row.y += (y - row.y) / row.boxes.length;
      row.height = Math.max(row.height, height);
    } else {
      rows.push({y, height, boxes: [box]});
    }
  }
  return rows.map(({y, height, boxes: inRow}) => ({
    boxes: inRow.sort((a, b) => a.bbox[0] - b.bbox[0]),
    hasLeader: placedLeaders.some((leader) => Math.abs(leader.y - y) < height * 0.5 && leader.box.bbox[0] > inRow[0].bbox[0]),
  }));
}

function readRow({boxes, hasLeader: hasLeaderBox}: RowOfBoxes, numberEdge: number | null, numberWidth: number, width: number, pageNum: number): Row {
  const x1 = Math.min(...boxes.map(({bbox}) => bbox[0]));
  const x2 = Math.max(...boxes.map(({bbox}) => bbox[2]));
  const last = boxes[boxes.length - 1];
  const row: Row = {
    text: '', x1, x2, page: null, isFrontMatter: false, hasLeader: hasLeaderBox, cell: null, numberEnd: null, isHeading: last.isHeading,
    y1: Math.min(...boxes.map(({bbox}) => bbox[1])),
    y2: Math.max(...boxes.map(({bbox}) => bbox[3])),
  };
  const isInColumn = numberEdge !== null && Math.abs(x2 - numberEdge) < width * 0.035;
  if (isInColumn && /\d/.test(last.text)) row.numberEnd = x2;
  if (numberEdge !== null) {
    const height = median(boxes.map(heightOf));
    const middle = isInColumn ? (last.bbox[1] + last.bbox[3]) / 2 : (row.y1 + row.y2) / 2;
    row.cell = {pageNum, bbox: [numberEdge - Math.max(height * 2, numberWidth + height * 0.4), middle - height * 0.6, numberEdge + height * 0.4, middle + height * 0.6]};
  }

  const isNearColumn = numberEdge === null || Math.abs(x2 - numberEdge) < width * 0.05;
  // The box of a number that stands close to its title can start with the title's last letter: "Volume", "e129".
  const isTouching = boxes.length > 1 && last.bbox[0] - boxes[boxes.length - 2].bbox[2] < heightOf(last) * 0.3;
  const lastText = isTouching ? normalize(last.text).replace(/^(?:\p{L}|\S\s)(?=\d{2,4}$)/u, '') : last.text;
  const ownNumber = boxes.length > 1 && isNearColumn ? readPageNumber(lastText, isInColumn) : null;
  if (ownNumber !== null) {
    row.page = ownNumber;
    if (numberEdge === null) row.cell = {pageNum, bbox: [last.bbox[0], last.bbox[1], last.bbox[2] + heightOf(last) * 0.3, last.bbox[3]]};
    row.text = joinBoxes(boxes.slice(0, -1));
    return row;
  }

  const text = joinBoxes(boxes);
  const plain = normalize(text);
  const hasLeader = new RegExp(`[${LEADER_CHARS}]\\s*[${LEADER_CHARS}]\\s*[(\\[]?\\s*[\\divxlc]{1,7}[)\\]]?\\s*$`, 'i').test(plain);

  if ((hasLeader || isInColumn || boxes.length > 1) && /(?:^|[\s.·…‥⋯—_-])[ivxlc]{1,7}$/.test(plain)) {
    row.isFrontMatter = true;
    row.text = plain;
    return row;
  }

  const list = numberEdge === null || isInColumn || hasLeader ? readPageList(plain) : null;
  if (list && /\p{L}/u.test(list.title)) return {...row, text: list.title, page: list.page || null};

  const number = ((isInColumn || numberEdge === null) && plain.match(/^(.*?\D)(\d{1,4})\s*[-–—~]\s*\d{1,4}$/)) || plain.match(/^(.*?)[(\[]?(\d{1,4})[)\]]?\.?$/);
  if (number && (hasLeader || isInColumn || (numberEdge === null && /\s$/.test(number[1])))) {
    const title = number[1].trim();
    // "1.1" or "Chapter 2" on its own line is a numbering, not a title and a page.
    if (title && !/^[\d.]*$/.test(title) && !(BARE_NUMBERING.test(plain) && !hasLeader)) {
      row.page = Number(number[2]) || null;
      row.text = title;
      if (numberEdge === null) {
        const height = heightOf(last);
        row.cell = {pageNum, isInText: true, bbox: [last.bbox[2] - height * (0.9 + number[2].length * 0.5), last.bbox[1], last.bbox[2] + height * 0.3, last.bbox[3]]};
      }
      return row;
    }
  }
  row.text = text;
  row.hasLeader ||= ENDS_IN_LEADER.test(plain);
  return row;
}

/** The x where page numbers end, or null when they simply follow the titles. */
function findNumberEdge(rows: RowOfBoxes[], width: number): number | null {
  const ends = rows
    .map(({boxes}) => boxes[boxes.length - 1])
    .filter((box) => /\d[)\]]?\.?\s*$/.test(normalize(box.text)))
    .map((box) => box.bbox[2]);
  if (ends.length < 2) return ends[0] ?? null;
  // The densest spot rather than the median: titles without a page can end in a digit too.
  let edge = ends[0];
  let most = 0;
  for (const end of ends) {
    const near = ends.filter((other) => Math.abs(other - end) < width * 0.03);
    if (near.length > most) {
      most = near.length;
      edge = median(near);
    }
  }
  // Numbers that follow their titles end anywhere. Next to a real column, next to none stand further right.
  const beyond = ends.filter((end) => end > edge + width * 0.035).length;
  return most >= Math.max(2, ends.length * 0.5) && beyond <= ends.length * 0.15 ? edge : null;
}

function classify(title: string): Kind {
  const text = normalize(title);
  if (PART.test(text)) return 'part';
  if (CHAPTER.test(text)) return 'chapter';
  if (SECTION.test(text)) return 'section';
  if (ARTICLE.test(text)) return 'article';
  if (ITEM.test(text)) return 'item';
  const decimal = text.match(DECIMAL);
  if (decimal) return `decimal${decimal[0].split(/[.．·・-]/).length}`;
  if (CN_PAREN.test(text)) return 'cnParen';
  if (CN.test(text)) return 'cn';
  if (NUMBER_PAREN.test(text)) return 'numberParen';
  if (/^[IVXL]/.test(text) && ROMAN.test(text)) return 'roman';
  if (LETTER.test(text)) return 'letter';
  if (NUMBER.test(text)) return 'number';
  return 'plain';
}

function cleanTitle(text: string): string {
  const isQuoted = /^\s*["'“‘].*\p{L}.*["'”’]/u.test(text);
  const endsQuoted = /["'“‘].*\p{L}.*["'”’]\s*$/u.test(text);
  let title = text
    .replace(LEADER_RUN, ' ')
    .replace(/\s+/g, ' ')
    .replace(isQuoted ? /^\s+/ : /^[\s•·■●◆▪□*:,.'"`~|_—–ー-]+(?=\S)/, '')
    .replace(endsQuoted ? /\s+$/ : TRAILING_LEADER, '')
    .replace(/\s*[【《「『([{（]$/, '')
    .trim();
  title = title.replace(/^[§S$&]\s?(?=\d{1,3}\s?[A-Za-z]?\s?\.)/, '§ ');
  title = title.replace(/^(\d{1,3}\.?)(?=\p{Lu}\p{Ll})/u, '$1 ');
  title = title.replace(/^(\d{1,3}\.)(?=\p{Script=Hangul})/u, '$1 ');
  title = title.replace(/^(0\d)(?=\p{L})/u, '$1 ');
  title = title.replace(/^(\d{1,2})((?:\s?[·・]\s?\d{1,2}){1,3})(?!\d)\s*/, (_, first, rest) => `${first}${rest.replace(/[\s·・]+/g, '.')} `);
  // "1 -5의사결정" is section 1-5.
  title = title.replace(/^(\d{1,2}(?:\s?-\s?\d{1,2}){1,3})\s*(?=\p{L})/u, (numbering) => `${numbering.replace(/\s/g, '')} `);
  // Old style figures: "I9I5-I933".
  title = title.replace(/(?<![\p{L}\d])[I1][\dI]{3}(?![\p{L}\d])/gu, (year) => /\d/.test(year) ? year.replace(/I/g, '1') : year);
  // "1,2,3,4" is a list, 1,000 is a number.
  title = title.replace(/(?<!\d)\d{1,2}(?:\s*,\s*\d{1,2}){1,}(?!\d)/g, (list) => list.split(/\s*,\s*/).join(', '));
  // "PART IIEXPERIMENTAL" has lost its dash.
  title = title.replace(/^((?:PART|CHAPTER|BOOK)\s+[IVX]+)(?=[A-Z]{4})/, '$1 ');
  // "前  言" is a two-character title set wide, not two words.
  if (/^(?:\p{Script=Han}(?:\s\p{Script=Han}){1,3}|\p{Script=Hangul}(?:\s\p{Script=Hangul}){1,3})$/u.test(title)) title = title.replace(/\s/g, '');
  const numbering = title.match(new RegExp(`^(?:第\\s*${CN_NUMBER}\\s*(?:部分|单元|單元|[部篇编編卷辑輯章讲講课課回话話节節条條款項项])(?!の)|\\d{1,3}(?:[.．]\\d{1,3})+)(?=[^\\s\\d.．:：、])`));
  return numbering ? `${numbering[0]} ${title.slice(numbering[0].length)}` : title;
}

/** "conrenrs", "ontents": display type is hard to read. */
function isMisreadHeading(text: string): boolean {
  const word = text.toLowerCase();
  return 'contents'.endsWith(word) ? word.length > 5 : word.length === 8 && [...'contents'].filter((letter, i) => letter !== word[i]).length <= 2;
}

/** Drops what isn't part of the list: library stamps above the heading, "Page" above the numbers, marks in the margin. */
function dropSurroundings(page: ContentsPage): ContentsPage {
  const headings = page.boxes.filter((box) => CONTENTS_HEADING.test(normalize(box.text)));
  // At the foot of a page it is printed next to the number of the page.
  const heading = headings.find(({bbox}) => page.boxes.filter((box) => box.bbox[3] < bbox[1]).length < page.boxes.length / 2);
  const boxes = page.boxes.filter((box) => {
    const text = normalize(box.text).replace(TRAILING_LEADER, '');
    const isSideways = text.length > 2 && heightOf(box) > (box.bbox[2] - box.bbox[0]) * 1.5;
    const isAbove = heading !== undefined && box.bbox[3] < (heading.bbox[1] + heading.bbox[3]) / 2;
    // "TABLE", "OF" and "CONTENTS" set wide apart.
    const isOfHeading = heading !== undefined && /^(?:table(?:\s+of)?|of)$/i.test(text) && box.bbox[1] < heading.bbox[3] && box.bbox[3] > heading.bbox[1];
    return !isSideways && !isAbove && !COLUMN_HEADING.test(text) && !headings.includes(box) && !isOfHeading && !isMisreadHeading(text);
  });
  return {...page, boxes};
}

/** Pencil notes stand to the left of where the lines begin, and OCR is unsure of them. */
function dropMarginNotes(boxes: ContentsBox[]): ContentsBox[] {
  if (!boxes.some((box) => box.score !== undefined)) return boxes;
  const height = median(boxes.map(heightOf));
  const starts = boxes.filter((box) => /\p{L}{2}/u.test(box.text) && (box.score ?? 1) > 0.9).map(({bbox}) => bbox[0]);
  const left = Math.min(...starts.filter((start) => starts.filter((other) => Math.abs(other - start) < height * 0.4).length >= 3));
  if (!Number.isFinite(left)) return boxes;
  // Numbers below each other are a column of the list, however unsure each one is.
  const numberings = boxes.filter(({text}) => /^\d[\d\s.．·・:-]*$/.test(normalize(text)));
  return boxes.flatMap((box) => {
    const text = normalize(box.text);
    const isNumbering = /^[IVXLC\d]+[.．、]?$/.test(text) || classify(`${text} x`) !== 'plain';
    if (isNumbering && /\d/.test(text) && numberings.filter(({bbox}) => Math.abs(bbox[0] - box.bbox[0]) < height * 0.4).length >= 3) return [box];
    if (box.bbox[0] > left - height * 0.7 || (isNumbering && (box.score ?? 1) > 0.8)) return [box];
    const middle = (box.bbox[1] + box.bbox[3]) / 2;
    const isBeforeTitle = boxes.some((other) =>
      other.bbox[0] > left - height * 0.7 && other.bbox[0] < left + height * 6 && other.bbox[1] < middle && other.bbox[3] > middle && /\p{L}{2}/u.test(other.text));
    if (isBeforeTitle && box.bbox[2] < left + height * 2) return [];
    // A note that touches the line was read together with it, but the line still starts at the edge.
    return (box.score ?? 1) < 0.93 ? [{...box, bbox: [left, box.bbox[1], box.bbox[2], box.bbox[3]] as Box}] : [box];
  });
}

/** A list can end halfway down the page. Lines of running text are as wide as the column, titles leave room for a number. */
function dropTextBelow(rows: Row[], edge: number | null, lineHeight: number): Row[] {
  const last = rows.findLastIndex((row) => row.numberEnd !== null || row.hasLeader);
  if (edge === null || last < 2) return rows;
  const isText = rows.slice(last + 1).filter((row) => row.x2 > edge - lineHeight * 1.5).length >= 3;
  return isText ? rows.slice(0, last + 1) : rows;
}

function readEntries(original: ContentsPage, sheet: number, usualLineHeight: number): Entry[] {
  const page = dropSurroundings(original);
  return splitColumns(page).flatMap(({boxes, width: columnWidth}) => {
    const printed = boxes.filter((box) => !isLeader(box) && (box.score ?? 1) >= MIN_SCORE);
    const words = dropMarginNotes(printed);
    const grouped = groupIntoRows(words, boxes.filter(isLeader));
    if (!grouped.length) return [];
    const ownLineHeight = median(words.map(heightOf)) || 1;
    // Capitals and small letters measure differently, so only a clearly different page needs its own.
    const lineHeight = Math.abs(ownLineHeight / usualLineHeight - 1) < 0.35 ? usualLineHeight : ownLineHeight;
    const listed = groupIntoRows(printed, []).filter((row) => !CONTENTS_HEADING.test(normalize(joinBoxes(row.boxes))));
    const loose = readLooseEntries(listed, lineHeight, page.pageNum, isOuterMatter);
    if (loose) return fromLoose(loose, sheet, lineHeight);

    const numberEdge = findNumberEdge(grouped, columnWidth);
    if (numberEdge !== null) {
      // Nothing is printed to the right of the page numbers.
      for (const row of grouped) row.boxes = row.boxes.filter(({bbox}) => bbox[0] < numberEdge + lineHeight * 0.6);
    }
    for (const row of grouped) {
      const [first, second] = row.boxes;
      // A speck in the margin, read as a letter or two.
      const isSpeck = second && first.text.trim().length <= 3 && (first.score ?? 1) < 0.75 && second.bbox[0] - first.bbox[2] > lineHeight;
      const isBeforeNumbering = second && first.text.trim().length <= 2 && !/[.．、)）]$/.test(first.text.trim())
        && ['roman', 'chapter', 'section', 'part'].includes(classify(`${normalize(second.text)} x`));
      if (isSpeck || isBeforeNumbering) row.boxes = row.boxes.slice(1);
    }
    const numberWidth = median(words
      .filter((box) => numberEdge !== null && Math.abs(box.bbox[2] - numberEdge) < lineHeight && readPageNumber(box.text, false) !== null)
      .map(({bbox}) => bbox[2] - bbox[0]));
    const rows = dropTextBelow(
      grouped.filter((row) => row.boxes.length).map((row) => readRow(row, numberEdge, numberWidth, columnWidth, page.pageNum)),
      numberEdge, lineHeight);
    const spaced = readSpacedEntries(
      rows.filter(({text}) => !CONTENTS_HEADING.test(normalize(text))).map((row) => ({...row, y: (row.y1 + row.y2) / 2})),
      lineHeight, (text) => classify(text) !== 'plain', isOuterMatter);
    if (spaced) return fromLoose(spaced, sheet, lineHeight);
    const isFlushRight = areFlushRight(grouped.filter(({boxes: inRow}) => inRow.length > 1).map(({boxes: inRow}) => inRow.slice(0, -1)), lineHeight);
    return joinRows(rows, numberEdge ?? Math.max(...rows.map((row) => row.x2)), lineHeight)
      .map((entry) => ({...entry, sheet, isRagged: numberEdge === null, ...(isFlushRight && {reach: 0})}));
  });
}

const isOuterMatter = (title: string) => OUTER_MATTER.test(normalize(title));

/** "3 Files ● Opening a file": what stands behind the mark is a list next to the titles. */
const dropListBeside = (line: string) => line.replace(/^(.*?\p{L}{2}.*?)\s*[●◆■▼]\s*\S.*$/u, '$1');

const joinLines = (lines: string[]) => cleanTitle(lines.map(dropListBeside).reduce((title, line) => {
  const next = line.trim();
  if (!/\p{L}-$/u.test(title)) return `${title} ${next}`;
  return /^\p{Ll}/u.test(next) && !/^(?:and|or|und|oder|et|y)\b/.test(next) ? title.slice(0, -1) + next : title + (/^\p{Lu}/u.test(next) ? '' : ' ') + next;
}, '').trim());

function fromLoose(loose: LooseEntry[], sheet: number, lineHeight: number): Entry[] {
  const right = Math.max(...loose.map(({x1}) => x1 ?? 0));
  return loose.flatMap(({lines, page, cell, x1, isGroup}): Entry[] => {
    const title = joinLines(lines);
    if (!/[\p{L}\d]/u.test(title)) return [];
    const reach = x1 === null ? 0 : (right - x1) / lineHeight;
    return [{title, page, cell, sheet, reach, isRagged: true, kind: classify(title), hasLeader: page === null && !isGroup, ...(isGroup && {isGroup})}];
  });
}

/** Titles that end at the same place and start anywhere: where they start says nothing about their level. */
function areFlushRight(titles: ContentsBox[][], lineHeight: number): boolean {
  const aligned = (edges: number[]) => edges.filter((x) => Math.abs(x - median(edges)) < lineHeight * 0.5).length / edges.length;
  return titles.length >= 3 && aligned(titles.map((boxes) => boxes[boxes.length - 1].bbox[2])) > 0.8 && aligned(titles.map((boxes) => boxes[0].bbox[0])) < 0.5;
}

/** "22. Things to Do" is not a heading over the next line, however much room there is on both sides. */
const isNumberedTitle = (title: string) => !title.startsWith('§') && /^(?:decimal|number$)/.test(classify(title));

/** Puts titles that run over several lines back together, and drops what isn't an entry. */
function joinRows(rows: Row[], edge: number, lineHeight: number): Omit<Entry, 'sheet' | 'isRagged'>[] {
  const entries: Omit<Entry, 'sheet' | 'isRagged'>[] = [];
  let open: Row[] = [];
  const left = Math.min(...rows.map((row) => row.x1));
  // Pages are scanned at a slight angle, so the edge to measure from is the one next to the row.
  const edgeNear = (row: Row) => {
    const near = rows
      .filter((other) => other.numberEnd !== null)
      .sort((a, b) => Math.abs(a.y1 - row.y1) - Math.abs(b.y1 - row.y1))
      .slice(0, 7);
    return near.length >= 3 ? median(near.map((other) => other.numberEnd!)) : edge;
  };

  const add = (lines: Row[], isGroup = false) => {
    const title = joinLines(lines.map(({text}) => text));
    if (!/[\p{L}\d]/u.test(title) || CONTENTS_HEADING.test(normalize(title)) || COLUMN_HEADING.test(normalize(title))) return;
    const {page, cell, hasLeader, isHeading} = lines[lines.length - 1];
    entries.push({title, page, cell, hasLeader, ...(isHeading && {isHeading}), ...(isGroup && {isGroup}), kind: classify(title), reach: (edgeNear(lines[0]) - lines[0].x1) / lineHeight});
  };
  const isCentred = (row: Row) => {
    const before = row.x1 - left;
    const after = edge - row.x2;
    return before > lineHeight * 2 && Math.abs(before - after) < Math.max(lineHeight * 3, (before + after) * 0.25);
  };
  const close = () => {
    // Headings such as "Part II" can lack a page, and OCR can miss one. A plain line without a page is a stray line.
    const title = cleanTitle(open.map((line) => line.text.trim()).join(' '));
    const isHeading = classify(title) !== 'plain' && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2}|\p{L}{3}/u.test(title);
    const isGroup = /[:：]$/.test(normalize(open.at(-1)?.text ?? ''));
    if (open.length && (isHeading || isGroup || open[open.length - 1].hasLeader || UNNUMBERED_CHAPTER.test(normalize(title)))) add(open);
    open = [];
  };

  // The numbers start again under every heading: "Games", "1. Chess", "2. Go", "Business", "1. Accounts".
  const isLoose = (row?: Row) => row !== undefined && row.page === null && !row.hasLeader
    && classify(cleanTitle(row.text)) === 'plain' && /\p{L}{2}/u.test(cleanTitle(row.text)) && !CONTENTS_HEADING.test(normalize(cleanTitle(row.text)));
  const groups = rows.flatMap((row, i) => {
    if (!/^(?:1\s*[.．)]|0\s?1)\s*\D/.test(normalize(row.text)) || !isLoose(rows[i - 1])) return [];
    let start = i - 1;
    const isSameHeading = (upper: Row, lower: Row) => lower.y1 - upper.y2 < lineHeight && Math.abs((upper.y2 - upper.y1) / (lower.y2 - lower.y1) - 1) < 0.25;
    while (start > 0 && i - start < 3 && isLoose(rows[start - 1]) && isSameHeading(rows[start - 1], rows[start])) start--;
    return rows[start - 1]?.page !== null || rows.slice(0, start).every(({page}) => page === null) ? [rows.slice(start, i)] : [];
  });

  // Where sections have pages, a section without one goes on in the next line.
  const kinds = rows.map(({text}) => classify(cleanTitle(text)));
  const havePages = (kind: Kind) => {
    const pages = rows.filter((_, i) => kinds[i] === kind).map(({page}) => page);
    return pages.filter((page) => page !== null).length >= Math.max(3, pages.length * 0.6);
  };

  for (const row of rows) {
    const title = cleanTitle(row.text);
    if (row.isHeading && !CONTENTS_HEADING.test(normalize(title))) {
      close();
      add([row]);
      continue;
    }
    if (row.isFrontMatter || !/[\p{L}\d]/u.test(title) || CONTENTS_HEADING.test(normalize(title))) {
      close();
      continue;
    }
    const group = groups.length >= 2 && groups.find((lines) => lines.includes(row));
    if (group) {
      close();
      if (row === group[0]) add(group, true);
      continue;
    }
    const previous = open.at(-1);
    if (previous) {
      const isClose = row.y1 - previous.y2 < lineHeight * 1.1;
      const isWide = previous.x2 - left > (edge - left) * 0.6 && previous.x2 - previous.x1 > (edge - left) * 0.45;
      const isBare = BARE_NUMBERING.test(normalize(cleanTitle(previous.text)));
      // "S. Maria" is a name unless an R. came before it.
      const letter = classify(title) === 'letter' && normalize(title)[0];
      const isName = letter && letter !== 'A' && !rows.some(({text}) => normalize(text).startsWith(`${String.fromCharCode(letter.charCodeAt(0) - 1)}.`));
      const isNumbered = (classify(title) !== 'plain' && !isName) || (/\d/.test(title) && MISREAD_NUMBERING.test(title) && /^\S*\d\S*\./.test(title));
      const isBelowHeading = !isBare && !isNumberedTitle(cleanTitle(open[0].text)) && open.every(isCentred) && !isCentred(row);
      const isBelowGroup = /[:：]$/.test(normalize(previous.text)) && row.x1 - previous.x1 > lineHeight * 0.5;
      const firstKind = classify(cleanTitle(open[0].text));
      const isHanging = firstKind.startsWith('decimal') && row.x1 - open[0].x1 > lineHeight && havePages(firstKind);
      if (!isClose && !isBare || isNumbered || isBelowHeading || isBelowGroup || !(isWide || isBare || isHanging)) close();
    }
    open.push(row);
    if (row.page !== null) {
      add(open);
      open = [];
    } else if (row.hasLeader) {
      close();
    }
  }
  close();
  return entries;
}

/** Order of the numbering styles in this book, outermost first. Equal numbers share a level. */
function rankKinds(entries: Entry[]): Map<Kind, number> {
  const kinds = new Set(entries.map((entry) => entry.kind));
  const has = (kind: Kind) => kinds.has(kind);
  const ranks = new Map<Kind, number>([['part', 0], ['chapter', 10], ['section', 20], ['article', 22], ['item', 24]]);
  for (let depth = 2; depth <= 6; depth++) ranks.set(`decimal${depth}`, depth * 10);
  // Some books divide sections into chapters.
  const indexOf = (kind: Kind) => entries.findIndex((entry) => entry.kind === kind);
  if (has('section') && has('chapter') && indexOf('section') < indexOf('chapter')) ranks.set('section', 5);
  const hasDecimals = [...kinds].some((kind) => kind.startsWith('decimal'));
  // "第 2 节" stands over "2.1" in a book without chapters, but next to it in "第二章", "2.1".
  if (has('section') && has('decimal2') && !has('chapter')) ranks.set('section', 10);

  // What a style hangs under depends on which outer styles the book uses.
  let next = has('section') || has('article') || has('item') ? 30 : has('chapter') ? 20 : 10;
  if (has('roman')) {
    const outer = !has('chapter') && (has('number') || has('letter') || hasDecimals);
    ranks.set('roman', outer ? 5 : next);
    if (!outer) next += 10;
  }
  if (has('cn')) {
    ranks.set('cn', next);
    next += 10;
  }
  if (has('cnParen')) {
    ranks.set('cnParen', next);
    next += 10;
  }
  if (has('number')) {
    // "1 Title" next to "1.1 Title" is the chapter itself.
    ranks.set('number', hasDecimals && !has('chapter') ? 10 : next);
    next += 10;
  }
  if (has('letter')) {
    ranks.set('letter', hasDecimals && !has('chapter') ? 10 : next);
    next += 10;
  }
  ranks.set('numberParen', next);
  return ranks;
}

/** Groups left edges that are close together; returns the middle of each group, outermost first. */
function findIndents(reaches: number[]): number[] {
  const sorted = [...reaches].sort((a, b) => b - a);
  const groups: number[][] = [];
  for (const reach of sorted) {
    const group = groups.at(-1);
    const spread = group ? group[0] - reach : Infinity;
    if (group && (spread < 0.4 || (spread < 0.7 && group[group.length - 1] - reach < 0.2))) group.push(reach);
    else groups.push([reach]);
  }
  const indents: number[] = [];
  for (const group of groups) {
    const isStray = group.length === 1 && sorted.length >= (indents.length ? 6 : 12);
    const indent = median(group);
    if (!isStray && (!indents.length || indents[indents.length - 1] - indent >= 0.5)) indents.push(indent);
  }
  return indents;
}

const closestTo = (values: number[], value: number) =>
  values.reduce((best, other, i) => Math.abs(other - value) < Math.abs(values[best] - value) ? i : best, 0);

const HEADINGS: Kind[] = ['part', 'chapter'];
const isHeading = (entry: Entry) =>
  HEADINGS.includes(entry.kind) || (entry.page === null && UNNUMBERED_CHAPTER.test(normalize(entry.title)));

/** Without a number column each page has its own zero. Puts the numberings of the same style at the same place. */
function alignRagged(entries: Entry[]): Entry[] {
  const numbered = entries.filter((entry) => entry.isRagged && entry.kind !== 'plain' && !HEADINGS.includes(entry.kind));
  const positionOn = (sheet: number, kind: Kind) => {
    const reaches = numbered.filter((entry) => entry.sheet === sheet && entry.kind === kind).map(({reach}) => reach);
    return reaches.length >= 2 ? median(reaches) : null;
  };
  const shifts = new Map<number, number>();
  for (const sheet of new Set(numbered.map((entry) => entry.sheet))) {
    const first = numbered[0].sheet;
    const kind = [...new Set(numbered.map((entry) => entry.kind))].find((candidate) => positionOn(first, candidate) !== null && positionOn(sheet, candidate) !== null);
    if (kind) shifts.set(sheet, positionOn(first, kind)! - positionOn(sheet, kind)!);
  }
  return entries.map((entry) => entry.isRagged ? {...entry, reach: entry.reach + (shifts.get(entry.sheet) ?? 0)} : entry);
}

/**
 * The same indent is a little off from one contents page to the next. Moves each page onto the one with the most
 * indents. Where two positions fit, the first line after a heading decides: it is never indented further.
 */
function alignSheets(unaligned: Entry[]): Entry[] {
  const entries = alignRagged(unaligned);
  const isPlain = (entry: Entry) => entry.kind === 'plain' && !isHeading(entry);
  const sheets = [...new Set(entries.map((entry) => entry.sheet))].map((sheet) => {
    const reaches = entries.filter((entry) => entry.sheet === sheet && isPlain(entry)).map((entry) => entry.reach);
    const firsts = entries
      .filter((entry, i) => entry.sheet === sheet && isPlain(entry) && (i === 0 || isHeading(entries[i - 1])))
      .map((entry) => entry.reach);
    return {sheet, reaches, firsts, indents: reaches.length >= 3 ? findIndents(reaches) : []};
  });
  const model = sheets.reduce((best, other) => other.indents.length > best.indents.length ? other : best);
  if (sheets.length < 2 || model.indents.length < 2) return entries;

  const shifts = new Map(sheets.map(({sheet, reaches, firsts, indents}) => {
    const fit = (shift: number) => {
      const nearest = (reach: number) => closestTo(model.indents, reach + shift);
      const matched = reaches.filter((reach) => Math.abs(model.indents[nearest(reach)] - reach - shift) < 0.25).length / reaches.length;
      return matched - Math.abs(shift) * 0.3 - firsts.filter((reach) => nearest(reach) > 0).length * 0.4;
    };
    const candidates = indents.flatMap((indent) => model.indents.map((other) => other - indent)).filter((shift) => Math.abs(shift) < 1);
    return [sheet, sheet === model.sheet ? 0 : candidates.reduce((best, shift) => fit(shift) > fit(best) ? shift : best, 0)];
  }));
  return entries.map((entry) => ({...entry, reach: entry.reach + shifts.get(entry.sheet)!}));
}

function assignLevels(unaligned: Entry[]): number[] {
  if (!unaligned.length) return [];
  if (unaligned.some(({isGroup}) => isGroup)) {
    const inner = assignLevels(unaligned.filter(({isGroup}) => !isGroup));
    const lastGroup = unaligned.findLastIndex(({isGroup}) => isGroup);
    const lastInside = unaligned.findLastIndex(({title}) => !CLOSING_MATTER.test(title));
    // The index at the end doesn't belong to the last part, unless that part has nothing else in it.
    const end = lastInside > lastGroup + 1 ? lastInside : unaligned.length;
    let depth = 0;
    return unaligned.map(({isGroup}, i) => {
      if (isGroup) depth = 1;
      const level = isGroup ? 1 : depth + inner.shift()!;
      return i > end ? 1 : level;
    });
  }
  const original = alignSheets(unaligned);
  // A numbering style seen once among many entries is a title that happens to start like one.
  const count = (kind: Kind) => original.filter((entry) => entry.kind === kind).length;
  const entries = original.map((entry): Entry =>
    HEADINGS.includes(entry.kind) || entry.kind === 'plain' || original.length < 8 || count(entry.kind) > 1 ? entry : {...entry, kind: 'plain'})
    .map((entry, _, all): Entry => entry.kind === 'letter' && !all.some((other) => /^[A가]\s*[.．、)]/.test(other.title)) ? {...entry, kind: 'plain'} : entry);
  const numbered = entries.filter((entry) => entry.kind !== 'plain');
  const plain = entries.filter((entry) => entry.kind === 'plain');
  const indents = findIndents(plain.map((entry) => entry.reach));
  const indentOf = ({reach}: Entry) => closestTo(indents, reach);

  if (numbered.length < 2) return toLevels(entries.map((entry) => entry.kind === 'plain' ? indentOf(entry) : 0));

  const ranks = rankKinds(entries);
  const rankOf = (entry: Entry) => ranks.get(entry.kind)!;
  const widest = Math.max(...entries.map(({reach}) => reach));
  const reachOfRank = new Map<number, number>();
  for (const rank of new Set(numbered.map(rankOf))) {
    const reaches = numbered.filter((entry) => rankOf(entry) === rank).map((entry) => entry.reach);
    // Centred headings start anywhere, so their left edge says nothing.
    const isAligned = reaches.filter((reach) => Math.abs(reach - median(reaches)) < 0.5).length >= reaches.length * 0.6;
    const isCentred = !isAligned || median(reaches) < widest - 4;
    const isHeading = numbered.filter((entry) => rankOf(entry) === rank && entry.page === null).length >= reaches.length * 0.5;
    reachOfRank.set(rank, isCentred && isHeading ? NaN : median(reaches));
  }
  const outerToInner = [...reachOfRank].sort((a, b) => a[0] - b[0]);
  const top = outerToInner[0][0];
  const [deepestRank, deepestReach] = outerToInner[outerToInner.length - 1];
  const isOuter = (entry: Entry) => OUTER_MATTER.test(normalize(entry.title));

  // Every numbered line is a heading over other lines: the lines below belong to it, however they are indented.
  if (numbered.every((entry) => HEADINGS.includes(entry.kind) || Number.isNaN(reachOfRank.get(rankOf(entry))))) {
    const first = entries.findIndex(isHeading);
    const last = entries.findLastIndex((entry) => entry.kind !== 'plain');
    const between = entries.slice(first, last).filter((entry) => !isHeading(entry) && entry.kind === 'plain');
    const isFlush = (entry: Entry) => Math.abs(entry.reach - deepestReach) < 0.8;
    const flushAreChapters = between.filter(isFlush).length < numbered.length * 0.5;
    return toLevels(entries.map((entry, i) => {
      if (entry.kind !== 'plain') return rankOf(entry);
      if (isOuter(entry) && (isHeading(entry) || i < first || (i > last && indentOf(entry) === 0))) return top;
      if (i < first) return deepestRank + indentOf(entry);
      if (isFlush(entry) && flushAreChapters) return deepestRank;
      return deepestRank + 1 + indentOf(entry);
    }));
  }

  // Headings without a number stand further out than the numbered chapters under them: "Technique", "6. Timing".
  const topReach = Math.max(...[...reachOfRank.values()].filter((reach) => !Number.isNaN(reach)));
  const isFurtherOut = (entry?: Entry) => entry?.kind === 'plain' && entry.reach > topReach + 0.7;
  const isOverNumbered = (entry: Entry, i: number) => isFurtherOut(entry) && !isOuter(entry) && entries[i + 1] && rankOf(entries[i + 1]) === top;
  const hasOuterHeadings = entries.filter(isOverNumbered).length >= 2;

  const lastNumbered = entries.findLastIndex((entry) => entry.kind !== 'plain');
  const hasPlainInside = entries.slice(entries.findIndex((entry) => entry.kind !== 'plain'), lastNumbered).some((entry) => entry.kind === 'plain');
  const deeper = indents.filter((indent) => !(indent > deepestReach - 0.55));
  let previous = top;
  return toLevels(entries.map((entry, i) => {
    let rank = hasOuterHeadings && isFurtherOut(entry) ? top - 1 : ranks.get(entry.kind);
    if (rank === undefined && i > lastNumbered && !hasPlainInside) rank = top + indentOf(entry) / 10;
    if (rank === undefined) {
      const near = outerToInner.filter(([, reach]) => Math.abs(reach - entry.reach) < 0.8);
      if (isOuter(entry) && (!near.length || near.some(([value]) => value <= 10))) rank = top;
      else if (near.length === 1) rank = near[0][0];
      // Everything starts at the same edge, so the indent says nothing: keep to the level above.
      else if (near.length > 1) rank = near.some(([value]) => value === previous) ? previous : near[near.length - 1][0];
      else if (entry.reach < deepestReach && deeper.length) rank = deepestRank + 1 + closestTo(deeper, entry.reach);
      else rank = top;
    }
    previous = rank;
    return rank;
  }));
}

/** An entry sits one level below the closest entry before it with a lower rank. */
function toLevels(ranks: number[]): number[] {
  const parents: number[] = [];
  return ranks.map((rank) => {
    while (parents.length && parents[parents.length - 1] >= rank) parents.pop();
    return parents.push(rank);
  });
}

/** Old books follow a chapter's title with a paragraph of its topics. It carries the page; the title is enough. */
function dropTopicParagraphs(entries: Entry[]): Entry[] {
  const isParagraph = (entry?: Entry) => entry?.kind === 'plain' && (entry.title.match(/[—–]|--/g)?.length ?? 0) >= 2;
  return entries.flatMap((entry, i) => {
    const hasTitle = (other: Entry) => other.page === null && isHeading(other) && !BARE_NUMBERING.test(normalize(other.title));
    if (isParagraph(entry) && i > 0 && hasTitle(entries[i - 1])) return [];
    const next = entries[i + 1];
    return hasTitle(entry) && isParagraph(next) ? [{...entry, page: next.page, cell: next.cell, hasLeader: next.hasLeader}] : [entry];
  });
}

const MISREAD_NUMBERING = /^([\dIl|roOgqSZ]{1,3})\s*[.．]\s*(?=\S)/;

/** "I.", "ro." and "3o." are what OCR makes of 1., 10. and 30. in old type. The numbers around them tell. */
function repairNumbering(entries: Entry[]): Entry[] {
  const read = (title: string) => {
    const token = normalize(title).match(MISREAD_NUMBERING)?.[1];
    if (!token) return null;
    const number = Number(token.replace(/[Il|r]/g, '1').replace(/[oO]/g, '0').replace(/[gq]/g, '9').replace(/S/g, '5').replace(/Z/g, '2'));
    return Number.isNaN(number) ? null : number;
  };
  const numbers = entries.map((entry) => read(entry.title));
  return entries.map((entry, i) => {
    const number = numbers[i];
    if (number === null || /^\d+\s*[.．]/.test(entry.title)) return entry;
    const before = numbers.slice(Math.max(0, i - 2), i).includes(number - 1);
    const after = numbers.slice(i + 1, i + 3).includes(number + 1);
    const hasDigitsNearby = [i - 2, i - 1, i + 1, i + 2].some((j) => entries[j]?.kind === 'number');
    if (!(before || after) || !hasDigitsNearby) return entry;
    return {...entry, title: normalize(entry.title).replace(MISREAD_NUMBERING, `${number}. `), kind: 'number'};
  });
}

const ROMAN_VALUES: Record<string, number> = {I: 1, V: 5, X: 10, L: 50, C: 100};
const toRoman = (value: number) => ([['C', 100], ['XC', 90], ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]] as const)
  .reduce(([text, rest], [letters, size]) => [text + letters.repeat(Math.floor(rest / size)), rest % size] as [string, number], ['', value] as [string, number])[0];
const MISREAD_ROMAN = /^([IVXLCivxlc1|]{1,8})\s*([.,:．、])?\s+(?=\S)/;

/** "Ix.", "IX" without its dot and "lII." are Roman numerals when the numerals around them say so. */
function repairRomanNumbering(entries: Entry[]): Entry[] {
  const numbers = entries.map((entry) => {
    const token = normalize(entry.title).match(MISREAD_ROMAN)?.[1];
    if (!token) return null;
    const values = [...token.replace(/[1|l]/g, 'I').toUpperCase()].map((letter) => ROMAN_VALUES[letter]);
    return values.reduce((sum, value, i) => sum + (value < (values[i + 1] ?? 0) ? -value : value), 0);
  });
  return entries.map((entry, i) => {
    const number = numbers[i];
    if (number === null || (entry.kind !== 'plain' && entry.kind !== 'roman')) return entry;
    const before = numbers.slice(Math.max(0, i - 2), i).includes(number - 1);
    const after = numbers.slice(i + 1, i + 3).includes(number + 1);
    const hasRomanNearby = [i - 2, i - 1, i + 1, i + 2].some((j) => entries[j]?.kind === 'roman');
    if (!(before && after) && !((before || after) && hasRomanNearby)) return entry;
    return {...entry, title: normalize(entry.title).replace(MISREAD_ROMAN, `${toRoman(number)}. `), kind: 'roman'};
  });
}

const CN_DIGITS: Record<string, number> = {〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10};
/** In vertical print IV and VI fill one square, which looks like an N and a W. */
const ROMANS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const readRoman = (token: string) => ({N: 4, W: 6})[token] ?? (ROMANS.indexOf(token) + 1 || null);
const ATTACHED = [
  {kind: 'roman', token: /^([IVX]{1,4}|[NW])\s*(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}『「〈《])/u, read: readRoman, write: (value: number) => ROMANS[value - 1]},
  {kind: 'cn', token: /^([〇一二三四五六七八九十]{1,3})(?<!一(?=[切般部方定]))\s*(?=[\p{L}『「〈《])/u, read: (token: string) => readNumerals([...token].map((digit) => CN_DIGITS[digit])), write: null},
] as const;

/** "一序", "二初期の論理学", "三知識論" are numbered, although nothing stands between the number and the title. */
function splitAttachedNumbering(entries: Entry[]): Entry[] {
  return ATTACHED.reduce((current, {kind, token, read, write}) => {
    const numbered = current.flatMap((entry, i) => {
      const match = entry.kind === 'plain' ? entry.title.match(token) : null;
      const value = match && read(match[1]);
      return match && value ? [{i, value, match}] : [];
    });
    const inOrder = numbered.filter(({value}, n) => numbered[n - 1]?.value === value - 1 || numbered[n + 1]?.value === value + 1);
    if (inOrder.length < 3) return current;
    const result = [...current];
    for (const {i, value, match} of inOrder) {
      result[i] = {...current[i], kind, title: `${write?.(value) ?? match[1]} ${current[i].title.slice(match[0].length)}`};
    }
    return result;
  }, entries);
}

/** "1.868000シリーズ" after 1.7 is section 1.8 about the 68000, and "3: 12" after 3.11 is section 3.12. */
function repairDecimals(entries: Entry[]): Entry[] {
  let last = [0, 0];
  return entries.map((entry) => {
    const match = entry.title.match(/^(\d{1,2})(\s?[.．:]\s?)(\d+)(?!\d)\s*/);
    if (!match) return entry;
    const [numbering, chapter, separator, digits] = match;
    const before = Number(chapter) === last[0] ? last[1] : 0;
    const next = String(before + 1);
    const isAttached = digits.length > 2 && digits.startsWith(next);
    const isSpaced = separator.length > 1 || separator === ':';
    if (isSpaced && !(Number(digits) > before && Number(digits) <= before + 3)) return entry;
    last = [Number(chapter), Number(isAttached ? next : digits)];
    if (!isAttached && !isSpaced) return entry;
    const title = `${isAttached ? digits.slice(next.length) : ''}${entry.title.slice(numbering.length)}`;
    return {...entry, kind: 'decimal2', title: `${chapter}.${isAttached ? next : digits} ${title}`};
  });
}

/** Between 6 and 8 stands 7, and between 6.3 and 6.6 stand 6.4 and 6.5, even when their numbers could not be read. */
function fillNumbering(entries: Entry[]): Entry[] {
  const read = ({kind, title}: Entry) => {
    const match = title.match(kind === 'number' ? /^()(\d{1,3})/ : kind === 'decimal2' ? /^(\d{1,2}[.．-])(\d{1,2})/ : /(?!)/);
    return match && {kind, prefix: match[1], number: Number(match[2])};
  };
  const result = [...entries];
  for (let i = 0; i < entries.length; i++) {
    const from = read(result[i]);
    const end = from ? result.findIndex((entry, j) => j > i && entry.kind === from.kind) : -1;
    const to = end > i + 1 ? read(result[end]) : null;
    const between = result.slice(i + 1, end);
    if (!from || !to || to.prefix !== from.prefix || to.number - from.number !== between.length + 1) continue;
    if (!between.every(({kind}) => kind === 'plain' || (from.kind === 'decimal2' && kind === 'number'))) continue;
    between.forEach((entry, n) => {
      const number = from.number + n + 1;
      const hasNumber = entry.kind === 'number' && Number(entry.title.match(/^\d+/)?.[0]) === number;
      result[i + 1 + n] = {...entry, kind: from.kind, title: hasNumber ? from.prefix + entry.title : entry.title};
    });
  }
  return result;
}

/** The line above "5.1" is chapter 5, even when its number is printed in a box and could not be read. */
function findChapters(entries: Entry[]): Entry[] {
  const isFirst = ({kind, title}: Entry) => kind === 'decimal2' && /^\d{1,2}[.．-]1(?!\d)/.test(title);
  const isAbove = (entry: Entry, i: number) => ['plain', 'number'].includes(entry.kind) && Boolean(entries[i + 1]) && isFirst(entries[i + 1]);
  // "2 Time" without a page over "1 Past", "2 Present".
  const isOverList = (entry: Entry, i: number) =>
    entry.kind === 'number' && entry.page === null && entries[i + 1]?.kind === 'number' && /^1(?!\d)/.test(entries[i + 1].title);
  const isSummary = ({title}: Entry) => /^第.{1,4}章\s*(?:の|[总總][结結]|小[结結]|[习習][题題])/.test(title);
  const rules = [...(entries.filter(isFirst).length >= 3 ? [isAbove] : []), isOverList].filter((rule) => entries.filter(rule).length >= 2);
  return entries.map((entry, i) => rules.some((rule) => rule(entry, i)) ? {...entry, kind: 'chapter'} : isSummary(entry) ? {...entry, kind: 'plain'} : entry);
}

/** The top of a page can repeat the title of a chapter, with the number of the contents page itself. */
function dropRunningHeads(entries: Entry[]): Entry[] {
  return entries.filter((entry, i) => {
    const before = entries[i - 1];
    if (!before || before.sheet === entry.sheet || (entry.page ?? 0) >= (before.page ?? Infinity)) return true;
    return !entries.slice(0, i).some((earlier) => earlier.title === entry.title);
  });
}

/** A small picture before a title is read as one Chinese character or so, which stands out in a list in Latin letters. */
function dropPictures(pages: ContentsPage[]): ContentsPage[] {
  const text = pages.flatMap((page) => page.boxes.map((box) => box.text)).join('');
  const han = text.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (!han || han > latin * 0.05) return pages;
  return pages.map((page) => ({...page, boxes: page.boxes.map((box) => ({...box, text: box.text.replace(/^\p{Script=Han}\s*(?=[\p{Script=Latin}\d])/u, '')}))}));
}

export function parseContents(original: ContentsPage[]): ParsedContents {
  const pages = dropPictures(original);
  const lineHeight = median(pages.flatMap((page) => page.boxes.filter((box) => (box.score ?? 1) >= MIN_SCORE && !isLeader(box)).map(heightOf))) || 1;
  const read = dropRunningHeads(pages.flatMap((page, sheet) => readEntries(page, sheet, lineHeight)));
  const numberedEntries = [repairNumbering, repairRomanNumbering, splitAttachedNumbering, repairDecimals, fillNumbering, findChapters]
    .reduce((current, repair) => repair(current), read);
  const entries = dropTopicParagraphs(numberedEntries);
  const levels = assignLevels(entries);
  const numbered = entries.flatMap((entry, i) => entry.page === null ? [] : [i]);
  const pageAt = (n: number) => entries[numbered[n]].page!;
  const climb = longestClimb(numbered.map((_, n) => pageAt(n)));
  // A collection can start again at page 1. Several numbers in a row that climb on their own are not misread.
  const isOwnRun = (n: number) => {
    let start = n;
    let end = n;
    while (start > 0 && !climb.has(start - 1) && pageAt(start - 1) <= pageAt(start)) start--;
    while (end < numbered.length - 1 && !climb.has(end + 1) && pageAt(end + 1) >= pageAt(end)) end++;
    return end - start >= 3;
  };
  const trusted = new Set(numbered.filter((_, n) => climb.has(n) || isOwnRun(n)));

  const guessedPages: string[] = [];
  const doubtfulCells = entries.flatMap(({cell}, i) => cell && !trusted.has(i) ? [cell] : []);
  const items = entries.flatMap((entry, i): AiTocItem[] => {
    let page = trusted.has(i) ? entry.page : null;
    let isPageGuessed = false;
    if (page === null) {
      const next = entries.findIndex((_, j) => j > i && trusted.has(j));
      const earlier = entries.findLastIndex((_, j) => j < i && trusted.has(j));
      // A heading without a page starts where its first entry does; a misread one is at least here.
      const from = entries[earlier]?.page ?? 1;
      const to = entries[next]?.page ?? Infinity;
      // A mark next to the number can add a digit: 1021 between 45 and 232 is 102.
      const digits = String(entry.page ?? '');
      const atEnd = entry.page === null && entry.title.match(/^(.*\p{L}.*?)\s+(\d{1,4})$/u);
      if (atEnd && Number(atEnd[2]) >= from && Number(atEnd[2]) <= to && Number.isFinite(to)) {
        return [{title: atEnd[1], level: levels[i], page: Number(atEnd[2])}];
      }
      const fitting = digits.length < 2 ? [] : [digits.slice(0, -1), digits.slice(1)].map(Number).filter((number) => number >= from && number <= to);
      // Or the first digit got lost: 17 between 110 and 120 is 117.
      const longer = digits.length < 2 || !Number.isFinite(to) ? [] : Array.from({length: 9}, (_, n) => Number(`${n + 1}${digits}`)).filter((number) => number >= from && number <= to);
      if (!fitting.length && longer.length === 1) fitting.push(longer[0]);
      page = (entry.page === null ? entries[next]?.page : fitting[0]) ?? entries[earlier]?.page ?? entries[next]?.page ?? null;
      if (page === null) return [];
      if (entry.page !== null || entry.hasLeader || !(entry.isGroup || entry.isHeading || ['part', 'chapter', 'section'].includes(entry.kind))) {
        guessedPages.push(entry.title);
        isPageGuessed = true;
      }
    }
    return [{title: entry.title, level: levels[i], page, ...(isPageGuessed && {isPageGuessed})}];
  });
  return {items, guessedPages, doubtfulCells};
}
