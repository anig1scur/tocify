import {heightOf, LEADER_CHARS, longestClimb, median, MIN_SCORE, normalize, readNumerals, readPageNumber, type Box, type ContentsBox} from './contents-boxes';

// Contents pages in Japanese and older Chinese and Korean books run from top to bottom and from right to left, with the
// page number at the foot of each line in Chinese numerals, digit by digit: 一〇五 is 105. This turns such a page on its
// side, into the rows that the other rules know, and reads the numbers.

/** Recognizes parts of the page. Returns what each says, and how sure that is. */
export type ReadParts = (parts: Box[]) => Promise<{text: string; score: number}[]>;

interface Picture {
  width: number;
  height: number;
  /** Brightness of a part of the page, row by row. */
  light: (left: number, top: number, width: number, height: number) => Uint8ClampedArray | number[];
  /** For single characters, whatever their proportions. */
  readGlyphs: ReadParts;
  /** For a few characters side by side. */
  readAcross: ReadParts;
}

interface Title {
  text: string;
  x: number;
  y1: number;
  y2: number;
  tier: number;
  /** The page number is printed below this. */
  end: number;
}

/** Rows of ink one below the other without a gap between them: a stroke like 一, or a whole character. */
interface Ink {
  y1: number;
  y2: number;
  x1: number;
  x2: number;
  /** How much of each row is ink. */
  rows: number[];
}

interface Candidate {
  page: number;
  /** How sure the recognition of its digits is, and how well the ink sits where they would have it. 1 is perfect. */
  sure: number;
  fit: number;
  /** Height of one digit, if it can be told. */
  size: number | null;
  score?: number;
}

const DIGITS: Record<string, number> = {
  '〇': 0, '○': 0, '◯': 0, '０': 0, O: 0, o: 0, '0': 0, Q: 0, 一: 1, 二: 2, ニ: 2, 三: 3, ミ: 3, B: 3, 四: 4, 皿: 4, 五: 5, 丑: 5, 六: 6, 大: 6, 穴: 6, 天: 6,
  玉: 5, 王: 5, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
  七: 7, セ: 7, 八: 8, ハ: 8, 入: 8, 人: 8, 九: 9, 丸: 9, 十: 10, '+': 10, 百: 100,
};
const NUMERALS = /^[(（\[]?[〇○◯一二三四五六七八九十百0-9OoIl|ニハミ=\-—]{1,6}[)）\]]?$/;
const LEADERS = new RegExp(`[\\s${LEADER_CHARS}]{2,}.{0,6}$|[\\s${LEADER_CHARS}]+$`);
/** A page number that was read together with the title. */
const ENDS_IN_NUMBER = new RegExp(`[\\s${LEADER_CHARS}]*[〇○一二三四五六七八九十百0-9OoIl|()\\[\\]]{1,6}$`);
const LIST_TITLE = /(?:目\s*[次录錄録]|차\s*례|목\s*차)[\s\d〇一二三四五六七八九十]*$/;
const GROUP = /^(?:第.{1,4}[編编篇部章卷]|제.{1,4}[편부장]|[上中下前後后]\s*[編编篇卷])/;
const STARTS_IN_LEADERS = new RegExp(`^[\\s${LEADER_CHARS}]{2,}`);
const widthOf = ({bbox}: ContentsBox) => bbox[2] - bbox[0];
const middleOf = ({bbox}: ContentsBox) => (bbox[0] + bbox[2]) / 2;

/** Most lines stand upright and hold Chinese, Japanese or Korean characters. */
export function isVertical(boxes: ContentsBox[]): boolean {
  const lines = boxes.filter(({text, score = 1}) => score >= MIN_SCORE && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{3}/u.test(text));
  const upright = lines.filter((box) => heightOf(box) > widthOf(box) * 2);
  return upright.length >= 4 && upright.length > lines.length * 0.6;
}

/** Turns the page on its side. The result is laid out in rows from left to right, with Arabic page numbers at the end. */
export async function turnVertical(boxes: ContentsBox[], picture: Picture): Promise<{width: number; boxes: ContentsBox[]}> {
  const known = boxes.filter(({score = 1}) => score >= MIN_SCORE);
  const em = median(known.filter((box) => heightOf(box) > widthOf(box) * 2).map(widthOf));
  const {titles, numbers, hasInk, feet, place} = await readArabic(known, em, picture) ?? await readChinese(boxes, known, em, picture);
  const inOrder = [...titles.keys()].sort((a, b) => place(titles[a]) - place(titles[b]));
  const isSummary = findSummaries(inOrder.map((i) => ({...titles[i], foot: feet[titles[i].tier], hasNumber: numbers[i] !== null})), em);
  const rows = inOrder.filter((i, at, all) => {
    if (isSummary[at]) return false;
    if (hasInk[i]) return true;
    const isDeeper = (other: number | undefined, by: number) => other === undefined || titles[i].y1 > titles[other].y1 + em * by;
    const isSubtitle = at > 0 && isDeeper(all[at - 1], 1) && isDeeper(all[at + 1], 0.5);
    if (isSubtitle) return false;
    if (NUMERALS.test(titles[i].text)) return false;
    // The name of the book and of the list stand in the margins.
    const isInMargin = at === all.length - 1 && hasInk.filter(Boolean).length > titles.length * 0.7 && !GROUP.test(titles[i].text);
    return !isInMargin && !LIST_TITLE.test(titles[i].text);
  });
  // How far down a line begins tells its level, so this stays as it is on every page. A lower tier is put next to the first.
  const starts = feet.map((_, tier) => median(titles.filter((title) => title.tier === tier).map(({y1}) => y1)));
  const startOf = ({y1, tier}: Title) => y1 - starts[tier] + starts[0];
  const width = picture.height + em * 6;
  const turned = rows.flatMap((i): ContentsBox[] => {
    const title = titles[i];
    const [x, top] = [startOf(title), place(title)];
    const number = numbers[i];
    // Without a reading, the dots still tell the other rules that a number belongs here.
    const line: ContentsBox = {text: number === null && hasInk[i] ? `${title.text} ……` : title.text, bbox: [x, top, x + Math.max(title.y2 - title.y1, em), top + em], isHeading: !hasInk[i] && title.y2 < feet[title.tier] - em * 2};
    return number ? [line, {text: String(number), bbox: [width - em * 1.5, top, width, top + em]}] : [line];
  });
  return {width: width + em * 2, boxes: turned};
}

interface Reading {
  titles: Title[];
  numbers: (number | null)[];
  /** Whether anything is printed where the number should be. */
  hasInk: boolean[];
  feet: number[];
  place: (title: Title) => number;
}

/** Newer books print the page number in Arabic digits that lie across the line: at the foot, or close to the title. */
async function readArabic(boxes: ContentsBox[], em: number, picture: Picture): Promise<Reading | null> {
  const upright = boxes.filter((box) => heightOf(box) > em * 2 && heightOf(box) > widthOf(box) * 2);
  const [top, bottom] = [Math.min(...upright.map(({bbox}) => bbox[1])) - em, Math.max(...upright.map(({bbox}) => bbox[3]))];
  const isDigits = ({text}: ContentsBox) => /^(?:[\d\s]+|[Il])$/.test(normalize(text));
  // The number of the contents page itself stands alone.
  const isInRow = (box: ContentsBox) => boxes.filter((other) => isDigits(other) && Math.abs(other.bbox[1] - box.bbox[1]) < em * 0.5).length >= 3;
  const inside = boxes.filter((box) => /[\p{L}\d]/u.test(box.text) && box.bbox[1] > top
    && (box.bbox[1] < bottom || (isDigits(box) && (box.bbox[1] < bottom + em * 4 || isInRow(box)))));
  const columns = findColumns(inside.filter((box) => !isDigits(box)), em);
  const xs = columns.map(({x}) => x).sort((a, b) => a - b);
  const reach = Math.min(em * 0.85, (median(xs.slice(1).map((x, i) => x - xs[i])) || em * 2) / 2);

  // Numbers next to each other are found in one piece, so each column takes what stands in it.
  const spots = columns.map((): {text: string; bbox: Box} | null => null);
  for (const box of inside.filter(isDigits)) {
    const [x1, y1, x2, y2] = box.bbox;
    const over = columns.filter(({x}) => x > x1 - em * 0.2 && x < x2 + em * 0.2).sort((a, b) => a.x - b.x);
    const tokens = normalize(box.text).split(' ');
    over.forEach((column, n) => {
      const text = over.length === 1 ? tokens.join('') : tokens.length === over.length ? tokens[n] : '';
      const part = {text, bbox: [column.x - reach, y1, column.x + reach, y2] as Box};
      const lowest = column.boxes[column.boxes.length - 1].bbox;
      const i = columns.indexOf(column);
      if (y1 > lowest[3] - em * 0.5) {
        if (!spots[i] || y1 < spots[i]!.bbox[1]) spots[i] = part;
      } else if (text && y2 < column.boxes[0].bbox[1] + em * 0.3) {
        column.boxes.unshift(part);
      }
    });
  }
  // A number close to its title is found together with it, and read lying on its side like the other characters.
  const ENDS_IN_DIGITS = /^(.*[^\d\s.,])\s*(\d[\d.,]{0,4})$/;
  const joined = columns.map(({boxes: parts}, i) => spots[i] ? null : normalize(parts[parts.length - 1].text).match(ENDS_IN_DIGITS));
  const numbers = spots.map((spot, i) => spot ? readPageNumber(spot.text, true) : readPageNumber(joined[i]?.[2] ?? '', true));
  const found = columns.filter((_, i) => spots[i] || joined[i]).length;
  if (found < 3 || found < columns.length * 0.4) return null;

  const isRagged = joined.filter(Boolean).length >= 3;
  const unsure = columns.flatMap(({x, boxes: parts}, i) => {
    const {bbox} = parts[parts.length - 1];
    const spot: Box | null = spots[i] ? [x - reach, spots[i]!.bbox[1] - em * 0.1, x + reach, spots[i]!.bbox[3] + em * 0.1]
      : heightOf(parts[parts.length - 1]) > em * 1.5 ? [x - reach, bbox[3] - em * 1.05, x + reach, bbox[3] + em * 0.15] : null;
    return spot && (isRagged || (spots[i] && numbers[i] === null)) ? [{i, spot}] : [];
  });
  const again = unsure.length ? await picture.readAcross(unsure.map(({spot}) => spot)) : [];
  again.forEach(({text}, n) => {
    const {i} = unsure[n];
    if (/\d/.test(text)) numbers[i] = readPageNumber(text, true) ?? numbers[i];
  });
  const pages = [...columns.keys()].filter((i) => numbers[i] !== null).sort((a, b) => columns[b].x - columns[a].x).map((i) => numbers[i]!);
  if (pages.length < 3 || longestClimb(pages).size < pages.length * 0.7) return null;

  const isListed = columns.filter(({boxes: parts}) => /^\d/.test(normalize(parts[0].text))).length >= 3;
  const titles = columns.map(({x, boxes: parts}, i) => {
    const last = parts[parts.length - 1];
    const words = joined[i] && numbers[i] !== null ? [...parts.slice(0, -1), {...last, text: joined[i]![1]}] : parts;
    const title = joinParts(words, x, 0, em);
    return {...title, text: isListed ? title.text.replace(/^(\d{1,2})(?=[\p{L}『「〈《(])/u, '$1 ') : title.text};
  });
  return {titles, numbers, hasInk: columns.map((_, i) => Boolean(spots[i] || numbers[i])), feet: [bottom + em * 4], place: listPlaces(titles, em)[0]};
}

async function readChinese(boxes: ContentsBox[], known: ContentsBox[], em: number, picture: Picture): Promise<Reading> {
  const isNumber = (box: ContentsBox) => NUMERALS.test(normalize(box.text).replace(new RegExp(`^[\\s${LEADER_CHARS}]+`), ''));
  const isSmall = (box: ContentsBox) => widthOf(box) < em * 1.8 && heightOf(box) < em * 1.8;
  const numerals = boxes.filter((box) => isNumber(box) && widthOf(box) < em * 1.8 && heightOf(box) < em * 5);
  const feet = findFeet([...numerals, ...boxes.filter((box) => isSmall(box) && !isNumber(box))], known, em);
  const hasBrackets = numerals.filter(({text}) => /[()（）]/.test(text)).length > numerals.length * 0.4;
  const isAtFoot = (box: ContentsBox) => (isSmall(box) || (isNumber(box) && heightOf(box) < em * 5)) && feet.some((foot) => Math.abs(box.bbox[3] - foot) < em * 0.7);
  const titles = findTitles(known.filter((box) => /[\p{L}\d]/u.test(box.text) && !isAtFoot(box)), feet, em);

  const {candidates, hasInk} = await readNumbers(titles, feet, em, hasBrackets, picture);
  const {numbers, place} = chooseClimbing(titles, candidates, em);
  return {titles, numbers, hasInk, feet, place};
}

/** Old books tell under a chapter what is in it, in lines that fill the page down to the foot and have no number. */
function findSummaries(lines: (Title & {foot: number; hasNumber: boolean})[], em: number): boolean[] {
  const isFull = ({y2, foot, hasNumber}: typeof lines[number]) => !hasNumber && y2 > foot - em * 2;
  // "第一總說 第二體格 第三顏容" has the titles of a whole chapter in one line.
  const isList = ({text, hasNumber}: typeof lines[number]) => !hasNumber && (text.match(/第\s*[一二三四五六七八九十]+(?!\s*[編编篇章節节款項项])/g)?.length ?? 0) >= 2;
  const summaries = lines.map(isList);
  for (let i = lines.length - 1; i >= 0; i--) {
    const next = lines[i + 1];
    // A long title goes on in the next line, further down.
    const goesOn = next?.hasNumber && next.y1 > lines[i].y1 - em * 0.5;
    summaries[i] ||= isFull(lines[i]) && !goesOn;
  }
  // The last line of such a text is shorter.
  return summaries.map((isSummary, i) => isSummary || (i > 0 && summaries[i - 1] && !lines[i].hasNumber && Math.abs(lines[i].y1 - lines[i - 1].y1) < em * 0.5));
}

/** Lower ends of the page numbers: one for the whole page, or one for each tier. */
function findFeet(numbers: ContentsBox[], known: ContentsBox[], em: number): number[] {
  const groups: ContentsBox[][] = [];
  for (const box of [...numbers].sort((a, b) => a.bbox[3] - b.bbox[3])) {
    const group = groups.at(-1);
    if (group && box.bbox[3] - group[group.length - 1].bbox[3] < em * 0.4) group.push(box);
    else groups.push([box]);
  }
  // Two digits squeezed into one square are misread as some character. In a title set wide, most are read well.
  const isTitle = ({text, score = 1}: ContentsBox) => score > 0.95 && !NUMERALS.test(normalize(text));
  const feet = groups
    .filter((group) => group.length >= Math.max(3, numbers.length * 0.15) && group.filter(isTitle).length <= group.length * 0.5)
    .map((group) => median(group.map(({bbox}) => bbox[3])));
  // The lines of a tier are above its foot, and those of the next tier begin below it.
  const linesBetween = (top: number, bottom: number) => known.filter((box) =>
    heightOf(box) > em * 2 && box.bbox[1] > top - em * 0.5 && box.bbox[1] < bottom - em * 3 && !NUMERALS.test(normalize(box.text))).length;
  const isFoot = (foot: number, i: number) => i === feet.length - 1 || (linesBetween(feet[i - 1] ?? 0, foot) >= 3 && linesBetween(foot, feet[i + 1]) >= 3);
  return feet.length ? feet.filter(isFoot) : [Math.max(...known.map(({bbox}) => bbox[3]))];
}

function findTitles(boxes: ContentsBox[], feet: number[], em: number): Title[] {
  const tierOf = ({bbox}: ContentsBox) => Math.max(0, feet.findIndex((foot) => bbox[1] < foot - em * 0.5));
  const above = boxes.filter((box) => box.bbox[1] <= Math.max(...feet) - em * 0.5);
  return feet.flatMap((foot, tier) => findColumns(above.filter((box) => tierOf(box) === tier), em).flatMap(({x, boxes: parts}) => {
    const lowest = parts[parts.length - 1].bbox;
    const gapAbove = lowest[1] - (parts[parts.length - 2]?.bbox[3] ?? -Infinity);
    const isNumber = Math.abs(lowest[3] - foot) < em * 0.7 && lowest[3] - lowest[1] < em * 4.5 && gapAbove > em * 2;
    if (isNumber) parts.pop();
    if (!parts.length) return [];
    const last = parts[parts.length - 1];
    const isWhole = last.bbox[3] < foot - em * 2 && !LEADERS.test(normalize(last.text)) && !/[一二三四五六七八九〇)）]$/.test(normalize(last.text));
    const title = joinParts(parts.map((part) => {
      const isToFoot = heightOf(part) > em * 3 && part.bbox[3] > foot - em * 0.6;
      return isToFoot ? {...part, text: normalize(part.text).replace(ENDS_IN_NUMBER, '')} : part;
    }), x, tier, em);
    return /\p{L}/u.test(title.text) ? [{...title, end: isWhole ? last.bbox[3] : last.bbox[1] + em}] : [];
  }));
}

/** The boxes of each line, from top to bottom: a title set wide is found character by character. */
function findColumns(boxes: ContentsBox[], em: number): {x: number; boxes: ContentsBox[]}[] {
  const columns: {x: number; boxes: ContentsBox[]}[] = [];
  for (const box of [...boxes].sort((a, b) => heightOf(b) - heightOf(a))) {
    const column = columns.find((other) => Math.abs(other.x - middleOf(box)) < em * 0.5);
    if (column) column.boxes.push(box);
    else columns.push({x: middleOf(box), boxes: [box]});
  }
  for (const column of columns) column.boxes.sort((a, b) => a.bbox[1] - b.bbox[1]);
  return columns;
}

/** The title of a line. What stands apart from it, behind dots or a wide gap, is the author. */
function joinParts(parts: ContentsBox[], x: number, tier: number, em: number): Title {
  let text = '';
  let last = parts[0];
  for (const [i, part] of parts.entries()) {
    const words = normalize(part.text).replace(LEADERS, '');
    const gap = i ? part.bbox[1] - last.bbox[3] : 0;
    const isAuthor = i > 0 && /\p{L}{2}/u.test(text) && (gap > em * 3 || LEADERS.test(normalize(last.text)) || STARTS_IN_LEADERS.test(normalize(part.text)));
    if (isAuthor) break;
    text += (gap > em * 0.6 && words.length > 2 && text.length > 2 ? ' ' : '') + words;
    last = part;
  }
  return {text, x, tier, y1: parts[0].bbox[1], y2: last.bbox[3], end: last.bbox[3]};
}

/** Where each line goes when the page lies on its side: a tier can follow the one above it, or go on with every line of it. */
function listPlaces(titles: Title[], em: number): ((title: Title) => number)[] {
  const columns: number[] = [];
  for (const x of titles.map((title) => title.x).sort((a, b) => b - a)) {
    if (!columns.length || columns[columns.length - 1] - x > em * 0.5) columns.push(x);
  }
  const columnOf = ({x}: Title) => columns.find((column) => column - x <= em * 0.5)!;
  const pitch = Math.max(em, median(columns.slice(1).map((x, i) => columns[i] - x)));
  const tiers = Math.max(...titles.map(({tier}) => tier)) + 1;
  const [right, span] = [columns[0], columns[0] - columns[columns.length - 1] + pitch * 4];
  return [
    (title) => right - columnOf(title) + title.tier * span,
    ...(tiers > 1 ? [(title: Title) => (right - columnOf(title)) * tiers + title.tier * pitch] : []),
  ];
}

/** What the page number of each line could be, best first. */
async function readNumbers(titles: Title[], feet: number[], em: number, hasBrackets: boolean, picture: Picture): Promise<{candidates: Candidate[][]; hasInk: boolean[]}> {
  const inkAbove = (title: Title, tier: number) => {
    const ink = findNumber(picture, title.x, Math.max(title.end, feet[tier] - em * 5), feet[tier], em);
    const isAtFoot = ink.length > 0 && ink[ink.length - 1].y2 > feet[tier] - em * 0.7;
    return !isAtFoot ? [] : hasBrackets ? withoutBrackets(ink) : ink;
  };
  const inks = titles.map((title) => {
    const {x, tier} = title;
    const own = inkAbove(title, tier);
    const isAlone = !titles.some((other) => other.tier > tier && Math.abs(other.x - x) < em * 0.5);
    // A line that runs through all tiers has its number at the lowest foot.
    return own.length || !isAlone ? own : feet.slice(tier + 1).map((_, i) => inkAbove(title, tier + 1 + i)).find((ink) => ink.length) ?? [];
  });
  // Strokes are counted, other characters recognized. What belongs to one character is not known yet, so try what fits.
  const glyphs = new Map<string, {digit: number; score: number} | null>();
  const keyOf = (group: Ink[]) => [group[0].y1, group[group.length - 1].y2, group[0].x1].join();
  const recognize = async (groups: Ink[][]) => {
    const parts = new Map(groups.filter((group) => !group.every(isStroke) && !glyphs.has(keyOf(group))).map((group) => [keyOf(group), boundsOf(group)]));
    const read = parts.size ? await picture.readGlyphs([...parts.values()]) : [];
    [...parts.keys()].forEach((key, i) => {
      const letters = [...normalize(read[i]?.text ?? '')];
      const digits = letters.map((letter) => DIGITS[letter]);
      const common = digits.find((digit) => digit !== undefined && digits.filter((other) => other === digit).length > letters.length / 2);
      // A ring is read as all kinds of round letters, none of them for sure.
      glyphs.set(key, common === undefined ? null : {digit: common, score: common === 0 ? Math.max(0.8, read[i].score) : read[i].score});
    });
  };
  const rate = (ways: Ink[][][]) => ways.flatMap((groups): Candidate[] => {
    const digits = groups.map((group) => group.every(isStroke) ? {digit: group.length, score: 1} : glyphs.get(keyOf(group)));
    if (digits.some((digit) => !digit)) return [];
    const page = readNumerals(digits.map((digit) => digit!.digit));
    const sure = digits.reduce((product, digit) => product * digit!.score, 1);
    return page ? [{page, sure, ...fitOf(groups, digits.map((digit) => digit!.digit), em)}] : [];
  });

  const ways = inks.map((ink) => splitIntoDigits(ink, em * 1.3));
  await recognize(ways.flat(2));
  const rated = ways.map(rate);
  // All numbers on a page are set in one size.
  const size = findSize(rated, em);
  const scoreOf = ({sure, fit, size: own}: Candidate) => sure * fit * (own === null ? 1 : Math.exp(-(((own / size - 1) / 0.12) ** 2) / 2));
  const isSure = (candidates: Candidate[]) => candidates.some((candidate) => scoreOf(candidate) > 0.5);
  // Digits that touch each other are cut apart where there is least ink.
  const touching = inks.map((ink, i) => ink.length && !isSure(rated[i]) ? splitIntoDigits(ink.flatMap((part) => cutApart(part, size)), size * 1.2) : []);
  await recognize(touching.flat(2));
  const candidates = rated.map((found, i) => [...found, ...rate(touching[i])]
    .map((candidate) => ({...candidate, score: scoreOf(candidate)}))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6));
  return {candidates, hasInk: inks.map((ink) => ink.length > 0)};
}

/** Low, and ink from end to end. */
const isStroke = ({x1, x2, y1, y2, rows}: Ink) =>
  y2 - y1 < (x2 - x1) * 0.3 && rows.filter((ink) => ink > (x2 - x1) * 0.8).length >= rows.length * 0.25;
const boundsOf = (group: Ink[]): Box =>
  [Math.min(...group.map(({x1}) => x1)), group[0].y1, Math.max(...group.map(({x2}) => x2)), group[group.length - 1].y2];

/** Height of one digit: the one that lets most numbers on the page fit. */
function findSize(rated: Candidate[][], em: number): number {
  const sizes = Array.from({length: 24}, (_, i) => em * (0.3 + i * 0.04));
  const totals = sizes.map((size) => rated.reduce((total, candidates) => total + Math.max(0, ...candidates.map(({sure, fit, size: own}) =>
    own === null ? 0 : sure * fit * Math.exp(-(((own / size - 1) / 0.08) ** 2) / 2))), 0));
  const best = totals.indexOf(Math.max(...totals));
  return totals[best] > 0.5 ? sizes[best] : em;
}

/** What is printed above the foot of a line, without the dots that lead to it and the brackets around it. */
function findNumber(picture: Picture, x: number, top: number, foot: number, em: number): Ink[] {
  const left = Math.max(0, Math.round(x - em * 0.75));
  const width = Math.min(picture.width - left, Math.round(em * 1.5));
  const start = Math.max(0, Math.round(top));
  const height = Math.min(picture.height - start, Math.round(foot + em * 0.4 - top));
  if (height < em * 0.5 || width < em * 0.5) return [];
  const light = picture.light(left, start, width, height);
  const sorted = [...light].sort((a, b) => a - b);
  const paper = sorted[sorted.length >> 1];
  const darkness = (share: number) => paper - sorted[Math.floor(sorted.length * share)];
  // A single 一 covers less than a hundredth of it.
  const contrast = darkness(0.01) < 40 ? darkness(0.004) : darkness(0.01);
  if (contrast < 40) return [];
  const limit = paper - contrast * 0.45;

  const found: Ink[] = [];
  let open: Ink | null = null;
  const across = (y: number, limit: number) => {
    const columns = Array.from({length: width}, (_, i) => i).filter((i) => light[y * width + i] < limit);
    const runs: number[][] = [];
    for (const i of columns) {
      const run = runs.at(-1);
      if (run && i - run[run.length - 1] < em * 0.08) run.push(i);
      else runs.push([i]);
    }
    // A speck beside the line is not part of it.
    const isSpeck = (run: number[]) => run.length < em * 0.08 && columns.length > em * 0.15;
    while (runs.length > 1 && isSpeck(runs[0])) runs.shift();
    while (runs.length > 1 && isSpeck(runs[runs.length - 1])) runs.pop();
    return runs.flat();
  };
  const darkest = Array.from({length: height}, (_, y) => Math.min(...Array.from({length: width}, (_, i) => light[y * width + i])));
  /** Strokes close to each other are joined by a grey blur, or by the triangle at their right end. */
  const isBlur = (y: number) => {
    const reach = Math.max(2, Math.round(em * 0.1));
    const around = [[y - reach, y], [y + 1, y + 1 + reach]].map(([from, to]) => {
      const rows = Array.from({length: to - from}, (_, i) => from + i).filter((row) => row >= 0 && row < height);
      const row = rows.reduce((best, other) => darkest[other] < darkest[best] ? other : best, rows[0] ?? y);
      return {dark: paper - darkest[row], rows};
    });
    const columns = across(y, paper - Math.min(...around.map(({dark}) => dark)) * 0.65);
    if (!columns.length) return true;
    const extents = around.map(({rows}) => rows.map((row) => across(row, limit)).sort((a, b) => b.length - a.length)[0] ?? []);
    return extents.every((wide) => wide.length > em * 0.35 && columns.length < wide.length * 0.35 && columns[0] > wide[0] + (wide[wide.length - 1] - wide[0]) * 0.6);
  };
  for (let y = 0; y < height; y++) {
    const columns = across(y, limit);
    if (!columns.length || isBlur(y)) {
      open = null;
      continue;
    }
    const [x1, x2] = [left + columns[0], left + columns[columns.length - 1] + 1];
    if (open) {
      Object.assign(open, {y2: start + y + 1, x1: Math.min(open.x1, x1), x2: Math.max(open.x2, x2)});
      open.rows.push(columns.length);
    } else {
      open = {y1: start + y, y2: start + y + 1, x1, x2, rows: [columns.length]};
      found.push(open);
    }
  }
  // What is left of a stroke after the blur was cut off belongs to the stroke.
  const thin = Math.max(2, em * 0.04);
  for (let i = found.length - 1; i >= 0; i--) {
    const part = found[i];
    if (part.y2 - part.y1 > thin) continue;
    const near = [found[i - 1], found[i + 1]].filter((other) => other && Math.max(other.y1 - part.y2, part.y1 - other.y2) <= thin)[0];
    if (!near) continue;
    Object.assign(near, {y1: Math.min(near.y1, part.y1), y2: Math.max(near.y2, part.y2), x1: Math.min(near.x1, part.x1), x2: Math.max(near.x2, part.x2)});
    near.rows = near.y1 === part.y1 ? [...part.rows, ...near.rows] : [...near.rows, ...part.rows];
    found.splice(i, 1);
  }
  // From the foot upwards, until the dots begin.
  const isDot = (part: Ink) => part.x2 - part.x1 < em * 0.2 && part.y2 - part.y1 < em * 0.2 && part.x2 - part.x1 < (part.y2 - part.y1) * 2;
  const number: Ink[] = [];
  for (const part of found.reverse()) {
    const isSpeck = part.x2 - part.x1 < em * 0.12 && part.y2 - part.y1 < em * 0.12;
    if (isSpeck) continue;
    if (number.length && (isDot(part) || number[0].y1 - part.y2 > em * 0.9)) break;
    if (!isDot(part)) number.unshift(part);
  }
  return number;
}

/** Takes away the first and the last mark, with all that touches them. */
function withoutBrackets(ink: Ink[]): Ink[] {
  const isJoined = (i: number) => ink[i].y1 - ink[i - 1].y2 < 3;
  let [from, to] = [1, ink.length - 1];
  while (from < to && isJoined(from)) from++;
  while (to > from && isJoined(to)) to--;
  return ink.slice(from, to);
}

/** Cuts ink that is higher than one digit at the rows with least ink. */
function cutApart(part: Ink, size: number): Ink[] {
  const height = part.y2 - part.y1;
  const count = Math.round(height / size);
  if (count < 2) return [part];
  const cuts = Array.from({length: count - 1}, (_, i) => {
    const near = Array.from({length: height}, (_, y) => y).filter((y) => Math.abs(y - height * (i + 1) / count) < size * 0.3);
    return near.reduce((best, y) => part.rows[y] < part.rows[best] ? y : best);
  });
  return [0, ...cuts].map((from, i) => {
    const to = cuts[i] ?? height;
    return {...part, y1: part.y1 + from, y2: part.y1 + to, rows: part.rows.slice(from, to)};
  });
}

/** All ways to share the ink out among one to four digits. */
function splitIntoDigits(ink: Ink[], highest: number): Ink[][][] {
  if (!ink.length || ink.length > 12) return [];
  const ways: Ink[][][] = [];
  const extend = (from: number, groups: Ink[][]) => {
    if (from === ink.length) {
      ways.push(groups);
      return;
    }
    if (groups.length === 4) return;
    for (let to = from + 1; to <= Math.min(from + 4, ink.length); to++) {
      const group = ink.slice(from, to);
      if (group[group.length - 1].y2 - group[0].y1 > highest) break;
      if (group.every(isStroke) && group.length > 3) continue;
      extend(to, [...groups, group]);
    }
  };
  extend(0, []);
  return ways;
}

/** Where the strokes of a numeral are in its square, and how long they are. */
const STROKES: Record<number, {at: number[]; length: number[]}> = {
  1: {at: [0.5], length: [0.9]},
  2: {at: [0.2, 0.82], length: [0.68, 0.92]},
  3: {at: [0.14, 0.48, 0.86], length: [0.78, 0.66, 0.92]},
};

/** How well the ink sits where these digits would have it, and how high they are then. */
function fitOf(groups: Ink[][], digits: number[], em: number): {fit: number; size: number | null} {
  const points = groups.flatMap((group, n) => {
    if (!group.every(isStroke)) {
      const [, y1, , y2] = boundsOf(group);
      return [{want: n + 0.5, have: (y1 + y2) / 2, off: 0}, {want: n + 0.06, have: y1, off: 0}, {want: n + 0.94, have: y2, off: 0}];
    }
    const {at, length} = STROKES[digits[n]];
    return group.map(({x1, x2, y1, y2}, i) => ({want: n + at[i], have: (y1 + y2) / 2, off: (x2 - x1) / em - length[i]}));
  });
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [want, have] = [mean(points.map((point) => point.want)), mean(points.map((point) => point.have))];
  const spread = points.reduce((sum, point) => sum + (point.want - want) ** 2, 0);
  const size = spread ? points.reduce((sum, point) => sum + (point.want - want) * (point.have - have), 0) / spread : em;
  if (size < em * 0.25 || size > em * 1.4) return {fit: 0.01, size};
  const places = mean(points.map((point) => ((point.have - have) / size - (point.want - want)) ** 2));
  // Lengths are compared with each other: fonts differ in how wide all of them are.
  const strokes = points.filter(({off}) => off !== 0);
  const usual = strokes.length ? mean(strokes.map(({off}) => off)) : 0;
  const lengths = strokes.length ? mean(strokes.map(({off}) => (off - usual) ** 2)) : 0;
  return {fit: Math.exp(-places * 60 - lengths * 60), size: spread ? size : null};
}

/** Of everything the numbers could be, the readings that climb from line to line and fit best. */
function chooseClimbing(titles: Title[], candidates: Candidate[][], em: number): {numbers: (number | null)[]; place: (title: Title) => number} {
  const climbs = listPlaces(titles, em).map((place) => {
    const lines = titles.map((_, i) => i).filter((i) => candidates[i].length).sort((a, b) => place(titles[a]) - place(titles[b]));
    const steps = lines.flatMap((line, at) => candidates[line].map(({page, score = 0}) => ({line, at, page, score, total: score, before: -1})));
    let best = -1;
    steps.forEach((step, i) => {
      for (let j = 0; j < i; j++) {
        const earlier = steps[j];
        if (earlier.at < step.at && earlier.page <= step.page && earlier.total + step.score > step.total) {
          step.total = earlier.total + step.score;
          step.before = j;
        }
      }
      if (best < 0 || step.total > steps[best].total) best = i;
    });
    const chosen = new Map<number, number>();
    for (let i = best; i >= 0; i = steps[i].before) chosen.set(steps[i].line, steps[i].page);
    return {total: best < 0 ? 0 : steps[best].total, chosen, place};
  });
  const {chosen, place} = climbs.reduce((best, climb) => climb.total > best.total + 0.01 ? climb : best);
  // What doesn't fit in is passed on as read; the rules for the whole list decide about it.
  return {numbers: titles.map((_, i) => chosen.get(i) ?? candidates[i][0]?.page ?? null), place};
}
