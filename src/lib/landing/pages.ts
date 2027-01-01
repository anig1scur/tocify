import type {LandingLang, LandingSlug} from './slugs';

// Copy for the search landing pages. Rules it follows, so later edits can too:
// - "Not uploaded" is only true of opening, editing, OCR and saving. AI outlines send the chosen
//   pages to the visitor's own provider.
// - The 700-page timing is one reader's report (issue #69), so it is always labelled as one.
// - No accuracy percentages: nothing here has been measured.

type Drop = {title: string; or: string; button: string; note: string; opening: string; notPdf: string};
type Entry = {text: string; page: number; level: 0 | 1};

export type OutlineDemoCopy = {
  label: string;
  contents: string;
  entries: Entry[];
  outline: string;
  offsetBefore: string;
  offsetAfter: string;
  earlier: string;
  later: string;
};

export type SearchDemoCopy = {
  label: string;
  scan: string;
  searchable: string;
  field: string;
  query: string;
  heading: string;
  text: string;
  matches: (count: number) => string;
};

export type LandingPage = {
  title: string;
  description: string;
  h1: string;
  lead: string;
  drop: Drop;
  stepsTitle: string;
  steps: {title: string; text: string}[];
  whereTitle: string;
  where: {what: string; place: string; local: boolean}[];
  faqTitle: string;
  faq: {q: string; a: string}[];
  closing: string;
  related: {slug: LandingSlug; text: string};
} & (
  | {tool: 'toc'; demo: OutlineDemoCopy; key: {title: string; text: string[]; pasteTitle: string; pasteText: string; sample: string}}
  | {
      tool: 'ocr';
      demo: SearchDemoCopy;
      speed: {title: string; text: string; rows: {name: string; time: string; minutes: number; ours?: boolean}[]; note: string};
    }
);

export const NAV: Record<LandingLang, {toc: string; ocr: string; other: string; about: string; home: string}> = {
  en: {toc: 'ToC', ocr: 'OCR', other: '中文', about: 'About', home: 'Tocify home'},
  zh: {toc: '目录', ocr: 'OCR', other: 'English', about: '关于', home: 'Tocify 首页'},
};

const link = (href: string, text: string) => `<a href="${href}">${text}</a>`;
const ISSUE = 'https://github.com/anig1scur/tocify/issues/69';

const dropEn: Drop = {
  title: 'Drop your scanned PDF here',
  or: 'or',
  button: 'Choose a PDF',
  note: 'Free and open source. No account.',
  opening: 'Opening your PDF…',
  notPdf: 'That file is not a PDF. Choose a file that ends in .pdf.',
};
const dropZh: Drop = {
  title: '把扫描版 PDF 拖到这里',
  or: '或者',
  button: '选择 PDF',
  note: '免费开源，不用注册。',
  opening: '正在打开 PDF…',
  notPdf: '这不是 PDF 文件，请选择 .pdf 结尾的文件。',
};

export const LANDING_PAGES: Record<LandingSlug, LandingPage> = {
  'add-table-of-contents-to-scanned-pdf': {
    tool: 'toc',
    title: 'Add a Table of Contents to a Scanned PDF Online | Tocify',
    description:
      'Turn the printed contents page of a scanned book into clickable PDF bookmarks. Fix titles, levels and page numbers before you save. Free and open source.',
    h1: 'Add a table of contents to a scanned PDF',
    lead: 'A scanned book already has a contents page. You just can’t click it. Tocify reads that page, turns it into nested bookmarks, and saves them into your PDF.',
    drop: dropEn,
    demo: {
      label: 'A printed contents page and the bookmarks made from it',
      contents: 'Contents',
      entries: [
        {text: 'Introductory', page: 5, level: 0},
        {text: 'Elementary Rules of Usage', page: 7, level: 0},
        {text: 'Do not break sentences in two', page: 12, level: 1},
        {text: 'Principles of Composition', page: 15, level: 0},
        {text: 'Use the active voice', page: 19, level: 1},
        {text: 'Omit needless words', page: 24, level: 1},
        {text: 'A Few Matters of Form', page: 33, level: 0},
      ],
      outline: 'Bookmarks',
      offsetBefore: 'Printed page 5 is PDF page',
      offsetAfter: '',
      earlier: 'One page earlier',
      later: 'One page later',
    },
    stepsTitle: 'From contents page to bookmarks',
    steps: [
      {title: 'Open the PDF', text: 'It opens on your own device, so there is no upload to wait for, even with a very large scan.'},
      {title: 'Pick the contents pages', text: 'Drag across the thumbnails that show the printed contents. Usually that is one to five pages.'},
      {title: 'Generate the outline', text: 'Tocify reads the titles, levels and page numbers on your device. It points out any page number it had to estimate.'},
      {title: 'Line up the page numbers', text: 'Covers and prefaces push everything back, so printed page 5 is rarely page 5 of the file. Show Tocify where the first chapter starts and the rest shift with it.'},
      {title: 'Check it and save', text: 'Drag entries, change their level, correct a title. You download a new PDF with the bookmarks inside, plus a typeset contents page if you want one.'},
    ],
    key: {
      title: 'Do I need an AI key?',
      text: [
        'No. Most contents pages can be read on your device. For an unusual layout, you can add a key from Google Gemini, Qwen, Zhipu, Doubao or any OpenAI-compatible service, and an AI model reads the page instead. The key is saved only in your browser.',
        `Google gives out ${link('https://aistudio.google.com/app/apikey', 'Gemini keys')} with a free tier. On that tier, Google may use what you send to improve its products.`,
      ],
      pasteTitle: 'Have the contents as text? Paste it',
      pasteText: 'Open the Text tab and write one entry per line: number, title, page. An entry numbered 2.1 goes under 2.',
      sample: '1 Introductory 5\n2 Elementary Rules of Usage 7\n2.1 Do not break sentences in two 12\n3 Principles of Composition 15\n3.1 Use the active voice 19',
    },
    whereTitle: 'Where your pages go',
    where: [
      {what: 'Opening, editing and saving the PDF', place: 'Stays in your browser', local: true},
      {what: 'Generating the outline', place: 'Stays in your browser', local: true},
      {what: 'Generating it with your AI key', place: 'Only the contents pages you pick go to the AI provider you chose', local: false},
      {what: 'Usage counts', place: 'Anonymous totals, such as “a PDF was exported”. Never file names, titles or page contents', local: false},
    ],
    faqTitle: 'Questions',
    faq: [
      {
        q: 'Do I need to run OCR first?',
        a: `No. Tocify reads the contents pages by itself. OCR is for searching and copying the text of the whole book. If you want that too, ${link('/make-scanned-pdf-searchable', 'make the scan searchable')}; the bookmarks stay in the file.`,
      },
      {q: 'Can it handle chapters, sections and subsections?', a: 'Yes. They become nested bookmarks, and you can move any entry up or down a level before saving.'},
      {q: 'What if the PDF already has some bookmarks?', a: 'They load as your starting outline, so you can fix or extend them instead of starting over.'},
      {q: 'Does it change my original file?', a: 'No. You download a new copy and the original stays as it was.'},
      {q: 'Which PDF readers show the bookmarks?', a: 'They are standard PDF bookmarks, so they show up in the sidebar of Acrobat, Preview, Edge, Chrome and most other readers.'},
    ],
    closing: 'Have a scan without bookmarks?',
    related: {slug: 'make-scanned-pdf-searchable', text: 'Make a scanned PDF searchable'},
  },

  'make-scanned-pdf-searchable': {
    tool: 'ocr',
    title: 'Make a Scanned PDF Searchable, No Upload | Tocify',
    description:
      'OCR a scanned PDF inside your browser: no upload, no account, no API key. Check the recognized text, fix it, and save a searchable PDF that looks the same.',
    h1: 'Make a scanned PDF searchable without uploading it',
    lead: 'A scan is a stack of pictures, so searching it finds nothing. Tocify reads the pages inside your browser and adds a hidden text layer. The book looks the same, and now you can search and copy it.',
    drop: {...dropEn, note: 'Free and open source. No account, no API key.'},
    demo: {
      label: 'Try it: the same page before and after OCR',
      scan: 'Scan',
      searchable: 'After OCR',
      field: 'Find in page',
      query: 'unnecessary',
      heading: '13. Omit needless words.',
      text: 'Vigorous writing is concise. A sentence should contain no unnecessary words, a paragraph no unnecessary sentences, for the same reason that a drawing should have no unnecessary lines and a machine no unnecessary parts.',
      matches: (count) => (count === 1 ? '1 match' : `${count} matches`),
    },
    stepsTitle: 'From pictures to text',
    steps: [
      {title: 'Open the PDF', text: 'It opens on your own device. Pick the whole book or only the pages you need.'},
      {title: 'Choose a model', text: 'Tiny (6 MB) is the fastest and a good first try. Small (30 MB) is better on dense text. Medium (132 MB) is for hard scans. Each one downloads once and is kept in your browser.'},
      {title: 'Run OCR', text: 'Several pages are read at a time, on your graphics card where the browser allows it. An option clears gray watermarks before reading.'},
      {title: 'Check the doubtful lines', text: 'Sort by score to see the least certain lines first. Fix the text, or move its box, right on the page.'},
      {title: 'Save the searchable PDF', text: 'The pages keep their look, and any bookmarks in the file stay in place.'},
    ],
    speed: {
      title: 'One reader’s 700-page test',
      text: `A reader ran a 448 MB book of text, tables and figures through three tools on the same PC and ${link(ISSUE, 'posted the times')}. Tocify’s time includes downloading the model.`,
      rows: [
        {name: 'Tocify, Tiny model', time: 'under 10 min', minutes: 10, ours: true},
        {name: 'Umi-OCR', time: 'about 15 min', minutes: 15},
        {name: 'Adobe Acrobat Pro', time: '30+ min', minutes: 32},
      ],
      note: 'One person’s computer (Core i7-13700KF with a graphics card), not a benchmark. The Acrobat time is worked out from 220 pages in 10 minutes. Yours will differ.',
    },
    whereTitle: 'Where your pages go',
    where: [
      {what: 'Opening the PDF and running OCR', place: 'Stays in your browser', local: true},
      {what: 'Checking the text and saving', place: 'Stays in your browser', local: true},
      {what: 'The OCR model', place: 'Downloaded to you once; nothing is sent back', local: true},
      {what: 'Usage counts', place: 'Anonymous totals, such as “OCR finished”. Never file names or page contents', local: false},
    ],
    faqTitle: 'Questions',
    faq: [
      {
        q: 'Which languages can it read?',
        a: 'Chinese (Simplified and Traditional), English and 46 other languages written in the Latin alphabet, such as Spanish, French, German and Portuguese. Japanese works with the Small and Medium models.',
      },
      {q: 'Which browser should I use?', a: 'Chrome or Edge on a computer is the fastest, because they can use your graphics card. Firefox and iPhone work too, but much more slowly.'},
      {q: 'How accurate is it?', a: 'That depends on the scan, so we don’t quote a number. Every line comes with a score, and you can correct any of them before saving.'},
      {q: 'Will my bookmarks survive?', a: `Yes. If the book has none, you can ${link('/add-table-of-contents-to-scanned-pdf', 'turn its printed contents page into bookmarks')}.`},
      {q: 'Is there a page limit?', a: 'No fixed limit. Your computer’s memory is what counts. If a long book is too much at once, run it in page ranges or lower the number of workers.'},
    ],
    closing: 'Have a scan you can’t search?',
    related: {slug: 'add-table-of-contents-to-scanned-pdf', text: 'Add a table of contents to a scanned PDF'},
  },

  'zh/add-table-of-contents-to-scanned-pdf': {
    tool: 'toc',
    title: '扫描版 PDF 加目录、加书签，免费在线 | Tocify',
    description: '识别扫描书里印着的目录页，自动生成能点击的 PDF 书签。标题、层级、页码都可以先改好再导出。免费开源，不用注册。',
    h1: '给扫描版 PDF 加上\n能点的目录',
    lead: '书里明明印着目录，却点不动。Tocify 读懂那几页目录，整理成带层级的书签，再写回你的 PDF。',
    drop: dropZh,
    demo: {
      label: '印着的目录页，和由它生成的书签',
      contents: '目录',
      entries: [
        {text: '乃粒第一', page: 5, level: 0},
        {text: '稻工', page: 8, level: 1},
        {text: '水利', page: 11, level: 1},
        {text: '乃服第二', page: 23, level: 0},
        {text: '蚕种', page: 24, level: 1},
        {text: '结茧', page: 31, level: 1},
        {text: '彰施第三', page: 52, level: 0},
      ],
      outline: '书签',
      offsetBefore: '书上第 5 页是文件第',
      offsetAfter: '页',
      earlier: '往前一页',
      later: '往后一页',
    },
    stepsTitle: '从目录页到书签',
    steps: [
      {title: '打开 PDF', text: '文件直接在你的电脑上打开，再大也不用等上传。'},
      {title: '选中目录页', text: '在缩略图上拖一下，框住印着目录的那几页，一般是一到五页。'},
      {title: '生成目录', text: 'Tocify 在你的设备上读出标题、层级和页码。有哪个页码是估计的，会告诉你。'},
      {title: '对齐页码', text: '书前面有封面和前言，书上的第 5 页往往不是文件的第 5 页。告诉 Tocify 第一章从哪里开始，后面的页码会一起改好。'},
      {title: '检查并导出', text: '拖动排序、调整层级、改错字。下载到的是带书签的新 PDF，还可以加一页排好版的目录。'},
    ],
    key: {
      title: '要不要 AI key',
      text: [
        '不用。大多数目录页在你的设备上就能读出来。版式特别的，可以填 Gemini、通义千问、智谱、豆包或任何兼容 OpenAI 接口的 key，改由 AI 模型来读。key 只保存在你的浏览器里。',
        `Google 的 ${link('https://aistudio.google.com/app/apikey', 'Gemini key')} 有免费额度。用免费额度时，Google 可能会用你发送的内容改进它的产品。`,
      ],
      pasteTitle: '手头有目录文字？直接粘贴',
      pasteText: '打开“文本”，一行写一条：编号、标题、页码。编号 1.1 会放在 1 的下面。',
      sample: '1 乃粒第一 5\n1.1 稻工 8\n1.2 水利 11\n2 乃服第二 23\n2.1 蚕种 24',
    },
    whereTitle: '你的文件会去哪里',
    where: [
      {what: '打开、编辑、导出 PDF', place: '只在你的浏览器里', local: true},
      {what: '生成目录', place: '只在你的浏览器里', local: true},
      {what: '用自己的 AI key 生成目录', place: '只有你选中的目录页会发给你自己填的那家 AI 服务商', local: false},
      {what: '使用统计', place: '只有匿名计数，比如“导出了一个 PDF”。不含文件名、标题和页面内容', local: false},
    ],
    faqTitle: '常见问题',
    faq: [
      {
        q: '要先做 OCR 吗？',
        a: `不用，目录页 Tocify 自己会读。OCR 是为了让整本书能搜索、能复制。需要的话，可以再${link('/zh/make-scanned-pdf-searchable', '把扫描版变成可搜索 PDF')}，书签会保留。`,
      },
      {q: '章、节、小节能分层级吗？', a: '能。它们会变成一层套一层的书签，导出前每一条都可以升级或降级。'},
      {q: 'PDF 里已经有一部分书签怎么办？', a: '打开时会自动读进来，你可以接着改、接着补，不用从头来。'},
      {q: '会改动我的原文件吗？', a: '不会。你下载的是一份新文件，原文件保持原样。'},
      {q: '哪些阅读器能看到书签？', a: '生成的是标准 PDF 书签，在 Acrobat、预览、Edge、Chrome 等常见阅读器的侧栏里都能看到。'},
    ],
    closing: '手上有没书签的扫描书？',
    related: {slug: 'zh/make-scanned-pdf-searchable', text: '把扫描版 PDF 变成可搜索'},
  },

  'zh/make-scanned-pdf-searchable': {
    tool: 'ocr',
    title: '扫描版 PDF 转可搜索 PDF，本地 OCR 不上传 | Tocify',
    description: '在浏览器里给扫描版 PDF 做 OCR，生成可搜索、可复制的双层 PDF。文件不上传，不用注册，不用 key，识别结果可以先校对再导出。',
    h1: '扫描版 PDF 变成可搜索，\n文件不用上传',
    lead: '扫描版的每一页都是图片，搜不到字，也复制不了。Tocify 在你的浏览器里识别文字，给每一页加上一层看不见的文字，做成双层 PDF。样子不变，从此能搜能复制。',
    drop: {...dropZh, note: '免费开源，不用注册，也不用 key。'},
    demo: {
      label: '试一试：同一页，识别前和识别后',
      scan: '扫描件',
      searchable: '识别后',
      field: '在本页查找',
      query: '这里',
      heading: '从百草园到三味书屋',
      text: '单是周围的短短的泥墙根一带，就有无限趣味。油蛉在这里低唱，蟋蟀们在这里弹琴。翻开断砖来，有时会遇见蜈蚣；还有斑蝥，倘若用手指按住它的脊梁，便会拍的一声，从后窍喷出一阵烟雾。',
      matches: (count) => `${count} 处`,
    },
    stepsTitle: '从图片到文字',
    steps: [
      {title: '打开 PDF', text: '文件直接在你的电脑上打开。可以识别整本，也可以只选需要的几页。'},
      {title: '选模型', text: 'Tiny（6 MB）最快，可以先试它。Small（30 MB）更适合字多的页面。Medium（132 MB）留给难认的扫描件。每个模型只下载一次，之后存在浏览器里。'},
      {title: '开始识别', text: '几页同时进行，浏览器支持时会用上显卡。有灰色水印的话，可以先去掉再识别。'},
      {title: '校对没把握的行', text: '按得分排序，先看最没把握的几行。文字和文字框都能在页面上直接改。'},
      {title: '导出可搜索 PDF', text: '页面样子不变，文件里原有的书签也会保留。'},
    ],
    speed: {
      title: '一位用户的 700 页实测',
      text: `一位用户用同一台电脑、同一本 448 MB 的图文混排书试了三个工具，并${link(ISSUE, '贴出了用时')}。Tocify 的时间包含下载模型。`,
      rows: [
        {name: 'Tocify（Tiny 模型）', time: '不到 10 分钟', minutes: 10, ours: true},
        {name: 'Umi-OCR', time: '约 15 分钟', minutes: 15},
        {name: 'Adobe Acrobat Pro', time: '30 分钟以上', minutes: 32},
      ],
      note: '这是一个人在一台电脑（i7-13700KF，有独立显卡）上的结果，不是严格评测。Acrobat 的时间按“10 分钟约 220 页”推算。你的电脑会有所不同。',
    },
    whereTitle: '你的文件会去哪里',
    where: [
      {what: '打开 PDF、识别文字', place: '只在你的浏览器里', local: true},
      {what: '校对、导出', place: '只在你的浏览器里', local: true},
      {what: 'OCR 模型', place: '下载到你的电脑，只下一次，不会往回传东西', local: true},
      {what: '使用统计', place: '只有匿名计数，比如“识别完成”。不含文件名和页面内容', local: false},
    ],
    faqTitle: '常见问题',
    faq: [
      {q: '能识别哪些语言？', a: '简体中文、繁体中文、英文，以及西班牙文、法文、德文、葡萄牙文等 46 种用拉丁字母书写的语言。日文请选 Small 或 Medium 模型。'},
      {q: '用什么浏览器最好？', a: '电脑上的 Chrome 或 Edge 最快，因为能用上显卡。Firefox 和 iPhone 也能用，但会慢很多。'},
      {q: '准确率有多高？', a: '这取决于扫描质量，所以我们不写数字。每一行都有得分，导出前都可以改。'},
      {q: '原来的书签会丢吗？', a: `不会。如果这本书还没有书签，可以${link('/zh/add-table-of-contents-to-scanned-pdf', '用印着的目录页生成书签')}。`},
      {q: '有页数限制吗？', a: '没有固定限制，主要看电脑内存。书太长的话，可以分段识别，或者把 Worker 数量调低。'},
    ],
    closing: '手上有搜不了字的扫描书？',
    related: {slug: 'zh/add-table-of-contents-to-scanned-pdf', text: '给扫描版 PDF 加上能点的目录'},
  },
};
