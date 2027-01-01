import {heightOf, joinBoxes, longestClimb, median, normalize, readPageNumber, type Box, type PageNumberCell, type RowOfBoxes} from './contents-boxes';

// Reads contents pages that are set with white space instead of a number column and dots, as in art books:
// the page number stands in front of the title, above it or below it, and the title is often followed by its author.

export interface LooseEntry {
  lines: string[];
  page: number | null;
  cell: PageNumberCell | null;
  /** Left edge of the title, or null when the titles are centred and the edge says nothing. */
  x1: number | null;
  /** A heading over the entries that follow. */
  isGroup: boolean;
}

export interface Line {
  text: string;
  x1: number;
  x2: number;
  /** Middle of the line. */
  y: number;
  page: number | null;
  /** The page number is a Roman one, which can't be used. */
  isFrontMatter: boolean;
  cell: PageNumberCell | null;
}

/** A line as printed, before it is known what a number at its start means. */
interface RawLine extends Line {
  place: 'before' | 'alone' | null;
  numberX: [number, number] | null;
  /** What stands apart at the end of the line, such as the author in italics. */
  aside: string;
  /** How far the line was moved to the left to make up for a tilted scan. */
  shift: number;
  /** Where the line starts, with its number. */
  startX: number;
  height: number;
}

type Block = LooseEntry & {source: Line[]};

const MIN_NUMBERS = 4;
/** Lines of one title are at most this much further apart than the closest lines on the page. */
const LOOSE = 1.35;

const UNLIKE_NAME = /\b(?:the|of|in|on|for|to|from|as|is|arts?|works?|paintings?|drawings?|photograph\w*|sculptures?|museum|gallery|history|ind(?:ex|ices)|(?:\w+\s)?bibliograph\w*|biograph\w*|exhibitions?|collections?|catalogu?e?s?|chronology|notes?|plates?|lists?|introduction|preface|foreword|acknowledge?ments|afterword|epilogue|conclusion|appendix|glossary|credits|references|resources|contributors|part|chapter|section|modern|american|european|new|war|world|century|school|city|design|architecture|music|film|theory|culture|society|politics|science|nature|life|love|death|time|reproductions)\b/i;
const PARTICLE = /^(?:de|la|las|los|van|von|der|den|di|da|du|do|dos|del|della|le|el|bin|al|y|ten|ter|zu|st\.?)$/i;
const NAME_PART = /^(?:\p{Lu}\.?(?:-?\p{Lu}\.)*|\p{Lu}[\p{L}'’.-]+)$/u;
/** "Essay by", "Compiled by", "with entries by". */
const CREDIT = /^(?:\p{L}+\s+){0,2}(?:by|with|von|par|por)\s+(?=\p{Lu})/iu;

/** "Jane A. Sharp", "Essay by Jane A. Sharp" or "W.J.T. MITCHELL and Jane Sharp". */
export function isNameLine(text: string): boolean {
  const plain = normalize(text).replace(/\.(?=\p{L}{2})/gu, '. ').replace(/,(?=\S)/g, ', ');
  const names = plain.replace(CREDIT, '').replace(/[,;]\s*$/, '');
  if (/\d/.test(names) || UNLIKE_NAME.test(names)) return false;
  return names.split(/\s*[,;/&]\s*(?:and\s+)?|\s+(?:and|AND|und|UND|et|ET|y|e|with|WITH)\s+/).every((name) => {
    const parts = name.split(' ').filter((part) => !PARTICLE.test(part));
    return parts.length >= 2 && parts.length <= 4 && parts.every((part) => NAME_PART.test(part)) && parts.some((part) => /\p{L}{3}/u.test(part));
  });
}

/** The title goes on after such a word. */
const OPEN_END = /(?:[-–—:,&]|\b(?:an?|and|the|of|in|on|for|to|with|by|from|at|as|or|und|der|die|das|von|et|de|la|le|les|des|du|y|del|di|e))$/i;

const quarter = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 4)] ?? 0;

/** Page numbers climb in steps. A numbering goes up by one, and years are not pages. */
function arePages(numbers: number[]): boolean {
  if (numbers.length < MIN_NUMBERS) return false;
  const climb = [...longestClimb(numbers)].map((i) => numbers[i]);
  const span = Math.max(...climb) - Math.min(...climb);
  return climb.length >= numbers.length * 0.8 && span >= climb.length * 2 && !climb.every((number) => number >= 1400 && number <= 2100);
}

function readLine(row: RowOfBoxes, lineHeight: number): RawLine {
  // The author can stand in front of the number: "Nancy Spector  226  Rauschenberg and Performance".
  const startsWithName = row.boxes.length > 2 && isNameLine(row.boxes[0].text) && readPageNumber(row.boxes[1].text, false) !== null;
  const withName = row.boxes.length > 1 && normalize(row.boxes[0].text).match(/^(.*\D)\s(\d{1,4})$/);
  const [named, ...others] = row.boxes;
  const boxes = startsWithName ? others
    : withName && isNameLine(withName[1]) ? [{...named, text: withName[2], bbox: [named.bbox[2] - lineHeight, named.bbox[1], named.bbox[2], named.bbox[3]] as Box}, ...others]
      : row.boxes;
  const [first, ...rest] = boxes;
  const y = median(boxes.map(({bbox}) => (bbox[1] + bbox[3]) / 2));
  const base = {y, shift: 0, startX: first.bbox[0], height: median(boxes.map(heightOf)), cell: null, isFrontMatter: false, aside: '', x2: Math.max(...boxes.map(({bbox}) => bbox[2]))};
  const firstText = normalize(first.text);
  const isRoman = /^[ivxl]{1,7}$/.test(firstText);
  const number = readPageNumber(firstText, !rest.length);
  if (!rest.length && (number !== null || isRoman)) {
    return {...base, text: '', x1: first.bbox[0], page: number, isFrontMatter: number === null, place: 'alone', numberX: [first.bbox[0], first.bbox[2]]};
  }

  const last = boxes[boxes.length - 1];
  const hasAside = boxes.length > (number !== null || isRoman ? 2 : 1) && last.bbox[0] - boxes[boxes.length - 2].bbox[2] > lineHeight * 0.6 && isNameLine(last.text);
  const aside = hasAside ? last.text : '';
  const titled = hasAside ? boxes.slice(0, -1) : boxes;
  if (number !== null || isRoman) {
    return {...base, text: joinBoxes(titled.slice(1)), aside, x1: rest[0].bbox[0], page: number, isFrontMatter: number === null, place: 'before', numberX: [first.bbox[0], first.bbox[2]]};
  }
  const text = joinBoxes(titled);
  // Number and title can be read in one piece: "1o9 Creative Women".
  const match = normalize(text).match(/^([\dOoIl]{1,4}|[ivxl]{2,7})\s+(?=\S*\p{L})(.+)$/u);
  const page = match && readPageNumber(match[1], false);
  if (match && (page !== null || /^[ivxl]+$/.test(match[1]))) {
    const end = first.bbox[0] + (first.bbox[2] - first.bbox[0]) * (match[1].length / normalize(first.text).length);
    return {...base, text: match[2], aside, x1: end + lineHeight * 0.5, page, isFrontMatter: page === null, place: 'before', numberX: null};
  }
  return {...base, text, aside, x1: first.bbox[0], page: null, place: null, numberX: null};
}

/** Reads a column whose page numbers stand in front of, above or below the titles. Null when they don't. */
export function readLooseEntries(rows: RowOfBoxes[], lineHeight: number, pageNum: number, isOuterMatter: (title: string) => boolean): LooseEntry[] | null {
  const lines = straighten(rows.filter(({boxes}) => boxes.length).map((row) => readLine(row, lineHeight)), lineHeight);
  const before = lines.filter((line) => line.place === 'before');
  const alone = lines.filter((line) => line.place === 'alone');
  const pagesOf = (some: Line[]) => some.flatMap(({page}) => page ?? []);
  const titles = lines.filter((line) => line.place !== 'alone');
  const atTheEnd = titles.flatMap(({text}) => Number(normalize(text).match(/\s(\d{1,4})$/)?.[1]) || []);
  if (arePages(atTheEnd) && atTheEnd.length > Math.max(before.length, alone.length) * 0.6) return null;

  let blocks: Block[] | null = null;
  if (before.length >= alone.length * 2 && arePages(pagesOf(before))) {
    blocks = readNumbersBefore(lines, lineHeight, pageNum, isOuterMatter);
  } else if (alone.length >= before.length * 2 && arePages(pagesOf(alone)) && areOverTitles(alone, titles, lineHeight)) {
    const gapTo = (line: RawLine, step: number) => {
      const other = lines[lines.indexOf(line) + step];
      return other && other.place !== 'alone' ? [Math.abs(other.y - line.y)] : [];
    };
    const isBelow = median(alone.flatMap((line) => gapTo(line, -1))) < median(alone.flatMap((line) => gapTo(line, 1)));
    blocks = isBelow ? readNumbersBelow(lines) : readNumbersAbove(lines);
  }
  if (!blocks) return null;

  // The name of the list itself, in larger type.
  const usualHeight = median(lines.map(({height}) => height));
  if (blocks[0]?.isGroup && blocks[0].source.every((line) => (line as RawLine).height > usualHeight * 1.25)) blocks.shift();

  const withoutAsides = lines.filter(({aside}) => aside).length >= 2;
  const textOf = (line: Line) => withoutAsides ? line.text : [line.text, (line as RawLine).aside].filter(Boolean).join(' ');
  const centres = titles.map(({x1, x2}) => (x1 + x2) / 2);
  const isCentred = centres.filter((x) => Math.abs(x - median(centres)) < lineHeight * 0.6).length >= centres.length * 0.7;
  return dropAuthors(blocks).map(({source, ...block}) => ({...block, lines: source.map(textOf), x1: isCentred ? null : block.x1}));
}

/** On a tilted scan the left edge moves sideways from line to line. Puts as many lines as possible on one edge again. */
function straighten(lines: RawLine[], lineHeight: number): RawLine[] {
  const starts = lines.filter((line) => line.place !== 'alone');
  const onOneEdge = (tilt: number) => {
    const edges = starts.map(({x1, y}) => x1 - tilt * y);
    return Math.max(0, ...edges.map((edge) => edges.filter((other) => Math.abs(other - edge) < lineHeight * 0.2).length));
  };
  let best = {tilt: 0, count: onOneEdge(0) * 1.2};
  for (let step = 1; step <= 20; step++) {
    for (const tilt of [step * 0.0025, step * -0.0025]) {
      const count = onOneEdge(tilt);
      if (count > best.count) best = {tilt, count};
    }
  }
  const move = (x: number, y: number) => x - best.tilt * y;
  return lines.map((line) => ({
    ...line, shift: best.tilt * line.y, startX: move(line.startX, line.y), x1: move(line.x1, line.y), x2: move(line.x2, line.y),
    numberX: line.numberX && [move(line.numberX[0], line.y), move(line.numberX[1], line.y)],
  }));
}

/** In a list whose numbers stand in a column to the right, they can end up alone too. */
function areOverTitles(alone: RawLine[], titles: RawLine[], lineHeight: number): boolean {
  const left = median(titles.map(({x1}) => x1));
  const middle = median(titles.map(({x1, x2}) => (x1 + x2) / 2));
  const isOver = ({x1, x2}: RawLine) => Math.abs(x1 - left) < lineHeight * 2 || Math.abs((x1 + x2) / 2 - middle) < lineHeight * 2;
  return titles.length >= alone.length && alone.filter(isOver).length >= alone.length * 0.8;
}

const startBlock = (line: Line, more: Partial<Block> = {}): Block => ({lines: [], source: [line], page: line.page, cell: line.cell, x1: line.x1, isGroup: false, ...more});

function readNumbersBefore(lines: RawLine[], lineHeight: number, pageNum: number, isOuterMatter: (title: string) => boolean): Block[] {
  const numbered = lines.filter((line) => line.place === 'before');
  const apart = numbered.filter(({numberX}) => numberX);
  const titleX = median((apart.length ? apart : numbered).map(({x1}) => x1));
  // Where a title goes on: under its first word, or under the number when that is part of the line.
  const edge = apart.length ? titleX : median(numbered.map(({startX}) => startX));
  const widest = Math.max(...lines.map(({x2}) => x2));
  const columns = apart.map(({numberX}) => numberX!);
  /** The column of numbers next to a line, on the page as it was scanned. */
  const cellAt = ({y, shift}: RawLine): PageNumberCell | null => columns.length ? {
    pageNum,
    bbox: [
      Math.min(...columns.map(([x]) => x)) + shift - lineHeight * 0.4, y - lineHeight * 0.6,
      Math.min(titleX, Math.max(...columns.map(([, x]) => x)) + lineHeight * 0.4) + shift, y + lineHeight * 0.6,
    ],
  } : null;

  const gaps = lines.map((line, i) => i ? line.y - lines[i - 1].y : Infinity);
  const isPlain = (line: RawLine) => line.place === null;
  const gapsBefore = (wanted: (line: RawLine) => boolean) => gaps.filter((gap, i) => Number.isFinite(gap) && wanted(lines[i]));
  const tight = quarter(gapsBefore(isPlain));
  const usual = quarter(gapsBefore((line) => !isPlain(line)));
  const goesOn = (line: RawLine, previous: RawLine, gap: number) => {
    if (gap > tight * LOOSE || gap > lineHeight * 3 || line.x1 < edge - lineHeight * 0.6) return false;
    return gap < usual * 0.8 || isNameLine(line.text) || /^\p{Ll}/u.test(line.text) || OPEN_END.test(normalize(previous.text))
      || previous.x2 - titleX > (widest - titleX) * 0.75;
  };

  const blocks: Block[] = [];
  let open: Block | null = null;
  const lastNumbered = lines.findLastIndex((line) => !isPlain(line));
  lines.forEach((line, i) => {
    const x1 = line.numberX || Math.abs(line.x1 - titleX) > lineHeight * 1.5 ? line.x1 : titleX;
    if (line.place === 'alone' || line.isFrontMatter) {
      // The first line of the title was not read.
      const next = lines[i + 1];
      const isTitleMissing = !line.isFrontMatter && next && isPlain(next) && next.y - line.y < lineHeight * 1.5;
      open = isTitleMissing ? startBlock(line, {source: [], x1: titleX}) : null;
      if (open) blocks.push(open);
    } else if (open && !open.source.length) {
      open.source.push(line);
    } else if (line.place === 'before') {
      open = startBlock(line, {x1, cell: line.numberX && cellAt(line)});
      blocks.push(open);
    } else if (i && (open || lines[i - 1].isFrontMatter || isPlain(lines[i - 1])) && goesOn(line, lines[i - 1], gaps[i])) {
      open?.source.push(line);
    } else if (i < lastNumbered || gaps[i] < usual * 2) {
      // Either a heading, or an entry whose number was not read.
      const isHeading = i < lastNumbered && (Math.abs(line.x1 - edge) > lineHeight * 0.5 || !isOuterMatter(line.text));
      open = startBlock(line, {isGroup: isHeading, cell: cellAt(line)});
      blocks.push(open);
    } else {
      open = null;
    }
  });

  // What starts where the headings do, and not where the titles do, stands on their level.
  const groupX = median(blocks.filter(({isGroup}) => isGroup).map(({x1}) => x1!));
  const isOutside = groupX > 0 && Math.abs(groupX - titleX) > lineHeight * 0.5;
  return blocks.map((block) => isOutside && Math.abs(block.x1! - groupX) < lineHeight * 0.4 ? {...block, isGroup: true} : block);
}

const gapsBetweenTitles = (lines: RawLine[]) => lines.flatMap((line, i) => i && line.place !== 'alone' && lines[i - 1].place !== 'alone' ? [line.y - lines[i - 1].y] : []);

/** "12", and under it the title and the author. A heading over several entries stands above the number. */
function readNumbersAbove(lines: RawLine[]): Block[] {
  const tight = quarter(gapsBetweenTitles(lines)) * LOOSE;
  const blocks: Block[] = [];
  let open: Block | null = null;
  /** The last number stands right under a heading. */
  let isOfHeading = false;
  lines.forEach((line, i) => {
    const isClose = i > 0 && line.y - lines[i - 1].y <= tight;
    // "109" and then "1912": the second one is a title.
    const isTitle = line.place === 'alone' && open !== null && !open.source.length;
    if (isTitle) {
      open!.x1 = line.x1;
      open!.source.push({...line, text: String(line.page)});
    } else if (line.place === 'alone') {
      const heading = blocks.at(-1);
      isOfHeading = Boolean(heading?.isGroup && heading.page === null && isClose);
      if (isOfHeading) heading!.page = line.page;
      open = line.isFrontMatter ? null : {lines: [], source: [], page: line.page, cell: null, x1: null, isGroup: false};
      if (open) blocks.push(open);
    } else if (open && (isClose || (!open.source.length && !isOfHeading))) {
      open.x1 ??= line.x1;
      open.source.push(line);
    } else if (!isClose || open) {
      open = startBlock(line, {isGroup: true});
      blocks.push(open);
    }
  });
  // "Introduction", "26", "Felipe Solís": the heading is the entry itself.
  return blocks.filter((block, i) => {
    const isUnderHeading = i > 0 && blocks[i - 1].isGroup && blocks[i - 1].page === block.page;
    return block.source.length > 0 && !(isUnderHeading && block.source.length === 1 && isNameLine(block.source[0].text));
  });
}

/** The author, the title, and under them "12". */
function readNumbersBelow(lines: RawLine[]): Block[] {
  const tight = quarter(gapsBetweenTitles(lines)) * LOOSE;
  const blocks: Block[] = [];
  let open: RawLine[] = [];
  lines.forEach((line, i) => {
    if (line.place !== 'alone') {
      const isHeadingAbove = open.length > 0 && line.y - lines[i - 1].y > tight && !/^\p{Ll}/u.test(line.text);
      if (isHeadingAbove) {
        if (!open.every(({text}) => isNameLine(text))) blocks.push(startBlock(open[0], {source: open, isGroup: true}));
        open = [];
      }
      open.push(line);
      return;
    }
    if (open.length && line.page !== null) blocks.push(startBlock(open[0], {source: open, page: line.page}));
    open = [];
  });
  return blocks;
}

/** Takes the authors off the titles, if most titles of two lines or more have one, above or below. */
function dropAuthors<T extends {source: Line[]}>(blocks: T[]): T[] {
  const longer = blocks.filter(({source}) => source.length > 1);
  // The same line under several titles is an author too: "ARAKAWA AND GINS".
  const below = blocks.flatMap(({source}) => source.slice(1).map(({text}) => normalize(text)));
  const isAuthor = ({text}: Line) => isNameLine(text) || below.filter((other) => other === normalize(text)).length >= 3;
  const first = longer.filter(({source}) => isNameLine(source[0].text)).length;
  const last = longer.filter(({source}) => isAuthor(source[source.length - 1])).length;
  // A title can look like a name ("Reversible Destiny Cities"), so the last line comes first.
  const isNameFirst = last < longer.length * 0.5 && first > last;
  if (Math.max(first, last) < 3 || (isNameFirst ? first : last) < longer.length * 0.5) return blocks;
  return blocks.map((block) => {
    let source = block.source;
    while (source.length > 1 && (isNameFirst ? isNameLine(source[0].text) : isAuthor(source[source.length - 1]))) {
      const previous = source[source.length - 2];
      if (!isNameFirst && OPEN_END.test(normalize(previous.text)) && !isNameLine(previous.text)) break;
      source = isNameFirst ? source.slice(1) : source.slice(0, -1);
    }
    return {...block, source};
  });
}

/**
 * Reads a list whose entries are set apart by white space, each with one page number at the end of one of its lines.
 * Null when the page isn't set that way, or has more than one number in a block.
 */
export function readSpacedEntries(lines: Line[], lineHeight: number, isNumbered: (text: string) => boolean, isOuterMatter: (title: string) => boolean): LooseEntry[] | null {
  const gaps = lines.slice(1).map((line, i) => line.y - lines[i].y);
  // Numbered titles need no white space to be told apart.
  if (gaps.length < 8 || lines.filter(({text}) => isNumbered(text)).length > lines.length * 0.2) return null;
  const closest = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length * 0.1)];
  const isApart = (gap: number) => gap > closest * LOOSE && gap - closest > lineHeight * 0.3;
  const blocks: Line[][] = [[lines[0]]];
  gaps.forEach((gap, i) => isApart(gap) ? blocks.push([lines[i + 1]]) : blocks.at(-1)!.push(lines[i + 1]));

  const numbersIn = (block: Line[]) => block.filter((line) => line.page !== null || line.isFrontMatter).length;
  const isParagraph = ({text}: Line) => (text.match(/[—–]|--/g)?.length ?? 0) >= 2;
  const isList = (block: Line[]) => numbersIn(block) > 1 || block.length > 5 || block.slice(1).some(({text}) => isNumbered(text)) || block.some(isParagraph);
  const isOne = (block: Line[]) => numbersIn(block) === 1;
  if (blocks.length < 5 || blocks.some(isList) || blocks.filter(isOne).length < blocks.length * 0.75) return null;
  if (blocks.filter((block) => block.length > 1).length < 3) return null;

  const last = blocks.findLastIndex(isOne);
  // The number can stand next to the first line, with the title going on below it.
  const longer = blocks.filter((block) => block.length > 1 && isOne(block));
  const isOnFirstLine = longer.filter((block) => block[0].page !== null).length >= longer.length * 0.8;
  const entries = blocks.flatMap((block, i): (Omit<LooseEntry, 'lines'> & {source: Line[]})[] => {
    if (block.some((line) => line.isFrontMatter)) return [];
    const numberAt = block.findIndex((line) => line.page !== null);
    if (numberAt < 0 && i > last) return [];
    const source = block.slice(0, numberAt < 0 || isOnFirstLine ? block.length : numberAt + 1);
    const {page, cell} = block[numberAt < 0 ? block.length - 1 : numberAt];
    return [{source, page, cell, x1: source[0].x1, isGroup: numberAt < 0 && !isOuterMatter(source[0].text)}];
  });
  return dropAuthors(entries).map(({source, ...entry}) => ({...entry, lines: source.map(({text}) => text)}));
}
