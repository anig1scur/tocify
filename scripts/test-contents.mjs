// @ts-nocheck
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

// Lays out contents pages as text boxes and checks the outline made from them. No model and no browser needed.
const compile = (path, replace = (source) => source) => {
  const source = replace(fs.readFileSync(new URL(`../src/lib/toc/${path}`, import.meta.url), 'utf8'));
  const {outputText} = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}});
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
};
const boxes = compile('contents-boxes.ts');
const withBoxes = (source) => source.replace("'./contents-boxes'", `'${boxes}'`);
const loose = compile('loose-contents.ts', withBoxes);
const parser = compile('parse-contents.ts', (source) => withBoxes(source).replace("'./loose-contents'", `'${loose}'`));
const {parseContents} = await import(parser);
const {readPageNumber} = await import(boxes);
const {isKnownScript, isSettled, pickReading, recognizersFor} = await import(compile('choose-recognizer.ts', (source) => withBoxes(source)
  .replace("'./parse-contents'", `'${parser}'`)));
const {isVertical, turnVertical} = await import(compile('vertical-contents.ts', withBoxes));

const SIZE = 10;
const widthOf = (text) => [...text].reduce((sum, character) => sum + (/\p{Script=Han}/u.test(character) ? SIZE : SIZE / 2), 0);
const box = (text, x, y, score) => ({text, bbox: [x, y, x + widthOf(text), y + SIZE], ...(score && {score})});
/** One line: where the title starts, the title, and what is printed in the number column. */
const line = ([x, title, number], y, edge, score) => [box(title, x, y, score), ...(number ? [box(number, edge - widthOf(number), y, score)] : [])];
const page = (lines, {pageNum = 1, edge = 500, top = 100, left = 0, score} = {}) =>
  ({pageNum, width: 600, boxes: lines.flatMap(([x, ...rest], i) => line([left + x, ...rest], top + i * 16, edge, score))});
const outline = ({items}) => items.map(({title, level, page: number}) => `${'-'.repeat(level)}${title} ${number}`);

await test('numbering gives the levels', () => {
  assert.deepEqual(outline(parseContents([page([
    [200, 'Contents'],
    [60, 'Preface', 'vii'],
    [60, 'Chapter 1 Basics', '1'], [80, '1.1 Words', '3'], [100, '1.1.1 Short words', '4'], [80, '1.2 Lines', '9'],
    [60, 'Chapter 2 Pages', '15'], [80, '2.1 Margins', '16'],
    [60, 'Index', '40'],
  ])])), ['-Chapter 1 Basics 1', '--1.1 Words 3', '---1.1.1 Short words 4', '--1.2 Lines 9', '-Chapter 2 Pages 15', '--2.1 Margins 16', '-Index 40']);
});

await test('indents give the levels when nothing is numbered', () => {
  assert.deepEqual(outline(parseContents([page([
    [60, 'The Hive', '5'], [85, 'Queens and workers', '8'], [85, 'Building the comb', '11'],
    [60, 'The Swarm', '23'], [85, 'Leaving home', '24'], [85, 'Finding a tree', '31'],
  ])])), ['-The Hive 5', '--Queens and workers 8', '--Building the comb 11', '-The Swarm 23', '--Leaving home 24', '--Finding a tree 31']);
});

await test('two printed columns are read one after the other, and a list below them last', () => {
  const left = [[50, '第一章 开始', '1'], [70, '1.1 安装', '2'], [70, '1.2 运行', '5'], [70, '1.3 配置', '8'], [50, '第二章 使用', '12'], [70, '2.1 打开', '13']];
  const right = [[310, '第三章 导出', '21'], [330, '3.1 书签', '22'], [330, '3.2 目录页', '25'], [310, '第四章 其他', '30'], [330, '4.1 快捷键', '31'], [330, '4.2 常见问题', '33']];
  const both = page(left, {edge: 270});
  both.boxes.push(...page(right, {edge: 540}).boxes);
  both.boxes.push(...page([[50, '图 1 一张横跨整个页面宽度的图片以及它相当长的说明文字还要再长一点', '2']], {edge: 540, top: 240}).boxes);
  assert.deepEqual(outline(parseContents([both])).slice(0, 12), [
    '-第一章 开始 1', '--1.1 安装 2', '--1.2 运行 5', '--1.3 配置 8', '-第二章 使用 12', '--2.1 打开 13',
    '-第三章 导出 21', '--3.1 书签 22', '--3.2 目录页 25', '-第四章 其他 30', '--4.1 快捷键 31', '--4.2 常见问题 33',
  ]);
});

await test('a title over two lines becomes one entry', () => {
  assert.deepEqual(outline(parseContents([page([
    [60, '1. Early maps', '1'], [60, '2. What sailors knew about the coast of the islands and how they'], [75, 'wrote it down', '9'], [60, '3. Printed maps', '20'],
  ])])), ['-1. Early maps 1', '-2. What sailors knew about the coast of the islands and how they wrote it down 9', '-3. Printed maps 20']);
});

await test('a page number that breaks the order is replaced and reported', () => {
  const {items, guessedPages, doubtfulCells} = parseContents([page([
    [60, '1. Clay', '3'], [60, '2. Glass', '17'], [60, '3. Iron', '8'], [60, '4. Paper', '32'], [60, '5. Silk', '45'],
  ])]);
  assert.deepEqual(guessedPages, ['3. Iron']);
  assert.ok(items[2].page >= 17 && items[2].page <= 32);
  assert.equal(doubtfulCells.length, 1);
});

await test('the heading repeated at the top of the next page is not an entry', () => {
  const first = page([[60, '第 1 节 介绍', '2'], [80, '1.1 来历', '3'], [80, '1.2 安装', '5'], [60, '第 2 节 用法', '9']]);
  const second = page([[60, '第 1 节 介绍', '2'], [80, '2.1 选项', '11'], [80, '2.2 命令', '14'], [60, '第 3 节 附注', '20']], {pageNum: 2});
  assert.deepEqual(outline(parseContents([first, second])), ['-第 1 节 介绍 2', '--1.1 来历 3', '--1.2 安装 5', '-第 2 节 用法 9', '--2.1 选项 11', '--2.2 命令 14', '-第 3 节 附注 20']);
});

await test('letters that look like digits count only in the number column', () => {
  assert.equal(readPageNumber('1O3', true), 103);
  assert.equal(readPageNumber('l2', false), 12);
  assert.equal(readPageNumber('IO', false), null);
  assert.equal(readPageNumber('49-82', true), 49);
});

await test('writing the model does not know is refused instead of guessed', () => {
  const read = (titles, score) => page(titles.map((title, i) => [60, title, String(i * 5 + 1)]), {score}).boxes;
  assert.equal(isKnownScript(read(['Early maps', 'Printed maps', 'Coast and islands'], 0.97)), true);
  assert.equal(isKnownScript(read(['列1咎对是', '1子9|号型', '列2否0|是型'], 0.7)), false);
  assert.equal(isKnownScript(read(['TeopéA', 'MeTOAbI', 'AHaJII3 AaHHbIX'], 0.93)), false);
});

await test('page numbers can follow their titles, with lists and headings that have no number', () => {
  const rows = (lines, pageNum) => ({pageNum, width: 600, boxes: lines.map(([x, text], i) => box(text, x, 100 + i * 16, 0.95))});
  const {items, guessedPages} = parseContents([rows([
    [40, 'Foreword ix'], [40, 'Beginnings 1'],
    [60, '1. Warm Light 3'], [75, 'WL 1, 2, 3 8, 9, 11'], [60, '2. A Much Longer Title About Shade 16'],
    [40, 'Practice 65'], [60, '3.Cold Light 67'], [75, 'CL 1,2 70-74'],
  ], 1), rows([
    [160, '4. Mixing 17'], [160, '5. Small Things to Try Out at Home When'], [175, 'the Weather Is Bad 122'], [140, 'Last Words 130'],
  ], 2)]);
  assert.deepEqual(outline({items}), [
    '-Beginnings 1', '--1. Warm Light 3', '---WL 1, 2, 3 8', '--2. A Much Longer Title About Shade 16',
    '-Practice 65', '--3. Cold Light 67', '---CL 1, 2 70',
    '--4. Mixing 117', '--5. Small Things to Try Out at Home When the Weather Is Bad 122', '-Last Words 130']);
  assert.deepEqual(guessedPages, ['4. Mixing']);
});

const OPS = {save: 1, restore: 2, transform: 3, setTextRenderingMode: 4, showText: 5, paintImageXObject: 6, paintInlineImageXObject: 7, paintImageMaskXObject: 8, paintFormXObjectBegin: 9, paintFormXObjectEnd: 10};
const {isTextHidden} = await import(compile('text-layer.ts', (source) => source
  .replace(/^import \{OPS.*$/m, `const OPS = ${JSON.stringify(OPS)};`)));

await test('text that another OCR program left behind a scan is not taken for printed text', async () => {
  const pageOf = (...operations) => ({
    getViewport: () => ({width: 400, height: 600}),
    getOperatorList: async () => ({fnArray: operations.map(([name]) => OPS[name]), argsArray: operations.map(([, ...args]) => args)}),
  });
  const text = ['showText', [...'Contents']];
  const scan = [['save'], ['transform', 400, 0, 0, 600, 0, 0], ['paintImageXObject', 'img'], ['restore']];
  const logo = [['save'], ['transform', 40, 0, 0, 40, 0, 0], ['paintImageXObject', 'img'], ['restore']];
  assert.equal(await isTextHidden(pageOf(...scan, ['setTextRenderingMode', 3], text)), true, 'invisible');
  assert.equal(await isTextHidden(pageOf(text, ...scan)), true, 'behind the picture');
  assert.equal(await isTextHidden(pageOf(...scan, text)), false, 'printed over a background');
  assert.equal(await isTextHidden(pageOf(text, ...logo)), false, 'next to a logo');
  assert.equal(await isTextHidden(pageOf(['save'], ['setTextRenderingMode', 3], ['restore'], text)), false, 'visible again');
});

/** Lines at free heights: [x, y, text]. */
const sheet = (lines, width = 600) => ({pageNum: 1, width, boxes: lines.map(([x, y, text]) => box(text, x, y))});

await test('page numbers can stand in front of titles that are followed by their authors', () => {
  const lines = [
    [100, 40, 'Contents'],
    [60, 100, '7'], [100, 100, 'Preface'],
    [60, 130, '13'], [100, 130, 'Rivers, Roads, and Maps'], [100, 143, 'Nora A. Field'],
    [60, 175, '39'], [100, 175, 'The Last Ferry:'], [100, 188, 'A Journey Home'], [100, 201, 'ROBERT HALE'],
    [60, 235, '55'], [100, 235, 'Lanterns of the North'], [100, 248, 'Essay by Lydia Crane'],
    [130, 290, 'TOWNS AND HARBOURS'],
    [60, 303, '81'], [100, 303, 'Where the Boats Went'], [100, 316, 'Brigitte Moor and Jan de Vries'],
    [60, 350, '122'], [100, 350, 'Salt and Timber'],
    [60, 380, '205'], [100, 380, 'Index'],
  ];
  assert.deepEqual(outline(parseContents([sheet(lines)])), [
    '-Preface 7', '-Rivers, Roads, and Maps 13', '-The Last Ferry: A Journey Home 39', '-Lanterns of the North 55',
    '-TOWNS AND HARBOURS 81', '--Where the Boats Went 81', '--Salt and Timber 122', '-Index 205',
  ]);
});

await test('page numbers can stand above the titles, in two columns', () => {
  const column = (x, entries) => entries.flatMap(([y, number, ...titles]) => [[x, y, number], ...titles.map((title, i) => [x, y + 13 * (i + 1), title])]);
  const lines = [
    ...column(40, [[100, '9', 'Early Kilns', 'ANNA BERG'], [150, '24', 'Glazes and the', 'Colour of Ash', 'PETER LUND'], [213, '61', 'Village Potters', 'ANNA BERG'], [263, '80', 'Three Wheels', 'RUTH OSTER']]),
    ...column(340, [[100, '97', 'Clay from the River', 'PETER LUND'], [150, '118', 'A Broken Jar', 'RUTH OSTER'], [200, '140', 'Market Days', 'ANNA BERG'], [250, '171', 'Bibliography']]),
  ];
  assert.deepEqual(outline(parseContents([sheet(lines)])), [
    '-Early Kilns 9', '-Glazes and the Colour of Ash 24', '-Village Potters 61', '-Three Wheels 80',
    '-Clay from the River 97', '-A Broken Jar 118', '-Market Days 140', '-Bibliography 171',
  ]);
});

await test('page numbers can stand under centred titles', () => {
  const entries = [['Foreword', '8'], ['Painters of the Long Winter', '11'], ['Two Brothers', '23'], ['Snow and the Art of Waiting', '47'], ['List of Works', '90']];
  const lines = entries.flatMap(([title, number], i) => [[300 - widthOf(title) / 2, 100 + i * 50, title], [300 - widthOf(number) / 2, 113 + i * 50, number]]);
  assert.deepEqual(outline(parseContents([sheet(lines)])), entries.map(([title, number]) => `-${title} ${number}`));
});

await test('white space tells which lines belong to one title', () => {
  const lines = [
    [100, 100, 'Small Machines:'], [500, 100, '14'], [100, 113, 'Clocks, Locks, and Toys'], [100, 126, 'Clara Bell'],
    [100, 160, 'The Quiet Workshop'], [500, 160, '24'], [100, 173, 'Jonas Reed'],
    [100, 207, 'Springs and Levers:'], [500, 207, '32'], [100, 220, 'A Beginning'], [100, 233, 'Clara Bell'],
    [100, 267, 'Chronology'], [500, 267, '90'], [100, 280, 'Jonas Reed'],
    [100, 314, 'Index'], [500, 314, '98'],
  ];
  assert.deepEqual(outline(parseContents([sheet(lines)])), [
    '-Small Machines: Clocks, Locks, and Toys 14', '-The Quiet Workshop 24', '-Springs and Levers: A Beginning 32', '-Chronology 90', '-Index 98',
  ]);
});

await test('the writing on the page decides which model reads it', () => {
  const read = (titles, score) => page(titles.map((title, i) => [60, title, String(i * 5 + 1)]), {score}).boxes;
  assert.deepEqual(recognizersFor('en', ''), ['default', 'japanese', 'korean']);
  assert.equal(recognizersFor('zh-Hant', '')[0], 'japanese');
  assert.equal(recognizersFor('zh', '')[0], 'default');
  assert.equal(recognizersFor('en', '우리 마을의 작은 도서관 이야기')[0], 'korean');
  assert.equal(isSettled('default', read(['Early maps', 'Printed maps'], 0.96)), true);
  assert.equal(isSettled('default', read(['第一章 山中的小路', '第二章 河边的房子', '第三章 冬天的早晨'], 0.99)), true);
  assert.equal(isSettled('default', read(['第一章 鄉間書業', '第二章 舊時學堂', '第三章 戰後經濟'], 0.99)), false, 'traditional');
  assert.equal(isSettled('default', read(['第一章 山D小路', '第二章 川D家屋', '第三章 冬D朝食'], 0.97)), false, 'の read as D');
  const korean = {recognizer: 'korean', boxes: read(['마을의 도서관', '겨울 이야기', '강가의 작은 집'], 0.96)};
  assert.equal(pickReading([{recognizer: 'default', boxes: read(['日|舍 三川', '川|号 中三'], 0.84)}, korean]), korean);
});

await test('chapters in Japanese and Korean have their places, with or without a mark behind the number', () => {
  assert.deepEqual(outline(parseContents([page([
    [60, 'はじめに', '3'],
    [60, '第1章 庭の道具', '5'], [80, '1.1 鋏', '6'], [80, '1.2 鍬', '9'],
    [60, '水やり', '14'], [80, '2.1 朝の水', '15'], [80, '2.2 夕方の水', '18'],
    [60, '土づくり', '24'], [80, '3.1 落ち葉', '25'], [80, '3.212月の土', '29'],
    [60, 'おわりに', '40'],
  ])])), ['-はじめに 3', '-第1章 庭の道具 5', '--1.1 鋏 6', '--1.2 鍬 9', '-水やり 14', '--2.1 朝の水 15', '--2.2 夕方の水 18',
    '-土づくり 24', '--3.1 落ち葉 25', '--3.2 12月の土 29', '-おわりに 40']);
  assert.deepEqual(outline(parseContents([page([
    [60, '머리말', '3'], [60, '제1장 나무', '5'], [80, '1-1 뿌리', '6'], [80, '1 - 2 줄기', '9'], [60, '제2장 바다', '14'], [80, '2-1 파도', '15'], [80, '2·2 섬', '18'], [60, '찾아보기', '30'],
  ])])), ['-머리말 3', '-제1장 나무 5', '--1-1 뿌리 6', '--1-2 줄기 9', '-제2장 바다 14', '--2-1 파도 15', '--2.2 섬 18', '-찾아보기 30']);
  assert.deepEqual(outline(parseContents([page([
    [60, '一はじめに', '2'], [60, '二川の名前', '4'], [80, '1 北の川', '5'], [80, '2 南の川', '9'], [60, '三橋', '13'], [60, '四一切の終わり', '20'],
  ])])), ['-一 はじめに 2', '-二 川の名前 4', '--1 北の川 5', '--2 南の川 9', '-三 橋 13', '-四 一切の終わり 20']);
});

await test('numbers that start again belong to the headings above them', () => {
  assert.deepEqual(outline(parseContents([page([
    [40, '놀이'], [60, '1. 연날리기', '2'], [60, '2. 팽이', '6'], [60, '3. 그네', '9'],
    [40, '음식'], [60, '1. 떡', '12'], [60, '2. 국수', '15'], [60, '3. 김치', '21'],
  ])])), ['-놀이 2', '--1. 연날리기 2', '--2. 팽이 6', '--3. 그네 9', '-음식 12', '--1. 떡 12', '--2. 국수 15', '--3. 김치 21']);
});

await test('a section without a page goes on in the next line when the others have pages', () => {
  assert.deepEqual(outline(parseContents([page([
    [40, '1. 우리 집'], [60, '1.1 지붕', '3'], [60, '1.2 창문', '6'], [60, '1.3 마당과'], [95, '우물', '8'], [60, '1.4 대문', '11'],
  ])])), ['-1. 우리 집 3', '--1.1 지붕 3', '--1.2 창문 6', '--1.3 마당과 우물 8', '--1.4 대문 11']);
});

await test('the contents title at the foot of a page does not end the list', () => {
  const lines = [[60, '川', '3'], [60, '山', '8'], [60, '海辺の町', '12'], [60, '島', '19'], [300, 'もくじ']];
  assert.equal(parseContents([page(lines)]).items.length, 4);
});

/** A vertical page: [x, y, title, page number], with the numbers printed in Chinese numerals from top to bottom. */
function verticalPage(lines, {foot = 700, em = 20} = {}) {
  const [width, height] = [600, 760];
  const light = new Uint8Array(width * height).fill(255);
  const glyphs = [];
  const draw = (x1, y1, x2, y2) => { for (let y = y1; y < y2; y++) light.fill(0, y * width + x1, y * width + x2); };
  for (const [x, , , number = ''] of lines) {
    [...number].reverse().forEach((digit, i) => {
      const top = foot - (i + 1) * em + 2;
      const strokes = '一二三'.indexOf(digit) + 1;
      for (let n = 0; n < strokes; n++) draw(x - 8, top + Math.round((n + 1) * 16 / (strokes + 1)) - 1, x + 8, top + Math.round((n + 1) * 16 / (strokes + 1)) + 1);
      if (!strokes) draw(x - 8, top, x + 8, top + 16);
      glyphs.push({x, y: top + 8, digit});
    });
  }
  return {
    boxes: lines.flatMap(([x, y, title, number]) => [
      {text: title, score: 0.98, bbox: [x - em / 2, y, x + em / 2, y + [...title].length * em]},
      // Read as one line, numerals come out wrong, but they are found.
      ...(number ? [{text: '二', score: 0.6, bbox: [x - em / 2, foot - number.length * em, x + em / 2, foot]}] : []),
    ]),
    picture: {
      width, height,
      light: (left, top, w, h) => Array.from({length: w * h}, (_, i) => light[(top + Math.floor(i / w)) * width + left + i % w]),
      readGlyphs: async (parts) => parts.map(([x1, y1, x2, y2]) => {
        const inside = glyphs.filter(({x, y}) => x > x1 && x < x2 && y > y1 && y < y2);
        return inside.length === 1 && y2 - y1 < em * 1.2 ? {text: inside[0].digit.repeat(3), score: 0.95} : {text: '', score: 0};
      }),
      readAcross: async (parts) => parts.map(() => ({text: '', score: 0})),
    },
  };
}

await test('vertical pages are read from right to left, with Chinese numerals at the foot', async () => {
  const {boxes: printed, picture} = verticalPage([
    [560, 60, '第一章北方的河流', '一'], [520, 100, '春天的水', '四'], [480, 100, '渡口與船', '一二'],
    [440, 60, '第二章山中的路', '二五'], [400, 100, '採茶的人', '三〇'], [360, 100, '石橋', '四七'],
    [320, 60, '第三章冬日', '一〇三'], [280, 100, '雪後的村莊', '一一八'],
  ]);
  assert.equal(isVertical(printed), true);
  assert.equal(isVertical(page([[60, '第一章 北方的河流', '1'], [60, '第二章 山中的路', '25'], [60, '第三章 冬日', '103']]).boxes), false);
  const turned = await turnVertical(printed, picture);
  assert.deepEqual(outline(parseContents([{pageNum: 1, ...turned}])), [
    '-第一章 北方的河流 1', '--春天的水 4', '--渡口與船 12', '-第二章 山中的路 25', '--採茶的人 30', '--石橋 47', '-第三章 冬日 103', '--雪後的村莊 118',
  ]);
});

await test('vertical pages can have Arabic page numbers that lie across the lines', async () => {
  const titles = [[560, 60, '海の話', '3'], [520, 60, '古い港町', '18'], [480, 60, '灯台', '42'], [440, 60, '船の名前', '77'], [400, 60, '冬の魚', '105']];
  const {boxes: printed, picture} = verticalPage(titles.map(([x, y, title]) => [x, y, title]));
  const numbers = titles.map(([x, , , number]) => ({text: number, score: 0.99, bbox: [x - number.length * 5, 600, x + number.length * 5, 616]}));
  const turned = await turnVertical([...printed, ...numbers], picture);
  assert.deepEqual(outline(parseContents([{pageNum: 1, ...turned}])), ['-海の話 3', '-古い港町 18', '-灯台 42', '-船の名前 77', '-冬の魚 105']);
});
