import type {OcrRecognizer} from '$lib/ocr/types';

import {median, normalize, type ContentsBox} from './contents-boxes';
import {isLeader} from './parse-contents';

// The small model of every visitor reads English, simplified Chinese and the like. Japanese, traditional Chinese and
// Korean need larger ones, downloaded only when a page asks for them.

export type Recognizer = 'default' | OcrRecognizer;

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
const HAN = /\p{Script=Han}/gu;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const HANGUL = /\p{Script=Hangul}/gu;
/** Common characters that simplified Chinese writes differently. */
const TRADITIONAL = /[學國會實體發與從無點關應數據驗論讀語說話記計變義對時間門題頁書業長東車電開現機經濟歷統組織結構傳設過進運選適還連鄉戰爭勢權歸歲漢漁灣熱營獨產畫當盡盤監眾確禮種稱穩窮競筆節範簡級紀約紅純紙細終給絡綠維網緊緒線緣編練縣縱總繪繼續罰職聯聲聽腦臺興舉艙莊萬葉蘇藝藥處號虛規視覺觀訂訊訓許訴診評詞試詩詳誌認誤誰課調談請諸謀謝識譜警譯議護讓負財責貨貿費資賓質賴購贈趙軍輕輪輸轉辦農遠遷釋針鐵銀銅錄鋼錯鍵鎮鏡閉閱陣陰陳陸陽隊階際隨險難雙雜離雲靈靜響項順預領頭顯風飛飯館馬驅髮魚鳥黃齊龍園壇劇團圖圓圍牆壓壞壯壽夢奪奮娛婦孫寧寫寬將專尋屆層屬島崗嶺幣幫幹幾庫廚廟廠廢廣彈彎徑復徵惡惱愛慘慣慶憂憑憲懷懸戲戶拋採揚換揮損搖搶撥撫擁擇擊擋擔擴擺擾攝攜攤敗敘敵斷晉晝暢曆曉條來楊極槍樂樓標樣樹橋檔檢櫃歐歡殘殺毀氣況沒澤潔潤潛濃濕濱災為煉煙煩燈燒燦爐爛狀獄獎獲獸瑪環畢異盜盧碼磚礎礙礦禍禪穀積竊築籃籌籠糧糾繞繩羅習聖聞肅脅脈腎腫膚膠臨艦艱華薩藍蘭蝦蟲蠻衛衝補裝製複見親觸訪証詐誇誠誕誘誼諒諾謂謠謹豐貝貞販貧貪貫貴買貸賀賊賞賢賤賭賺趕跡踐躍軌載較輔輝輩轟遞遙遜遲遼郵鄧鄭醫醬釘鈔鉛銳鋒鋪鎖鑄鑒鑑鑰陝陞隸雞霧韓韻頃須頑頓頗頻額顏類顧飢飲飼飽飾餘餓駐駕駛騎騙騰驚髒鬆鬧鮮鯨鳴鴨鷹麗麥黨齒戀贊證]/gu;

const titlesOf = (boxes: ContentsBox[]) => boxes.filter((box) => /\p{L}{2}/u.test(box.text) && !isLeader(box));
const sureness = (boxes: ContentsBox[]) => median(titlesOf(boxes).map(({score = 1}) => score));

/**
 * A model still returns something for writing it doesn't know: characters it is unsure of, or Latin look-alikes with
 * capitals in the middle of words ("TeopéA" for Russian).
 */
export function isKnownScript(boxes: ContentsBox[]): boolean {
  const words = titlesOf(boxes).flatMap(({text}) => text.match(/\p{L}{4,}/gu) ?? []);
  const mixed = words.filter((word) => /\p{Ll}\p{Lu}/u.test(word));
  return sureness(boxes) > 0.85 && mixed.length <= words.length * 0.5;
}

/** The recognizers worth trying, in this order. The text is what is known of the book without reading its pages. */
export function recognizersFor(language: string, text: string): Recognizer[] {
  if (count(text, HANGUL) > 10) return ['korean', 'japanese', 'default'];
  if (count(text, KANA) > 10 || /^(?:ja|zh-(?:hant|tw|hk|mo))\b/i.test(language)) return ['japanese', 'korean'];
  return /^ko\b/i.test(language) ? ['default', 'korean', 'japanese'] : ['default', 'japanese', 'korean'];
}

/** What it read is surely right, or surely not to be read by any of the others. */
export function isSettled(recognizer: Recognizer, boxes: ContentsBox[]): boolean {
  const text = titlesOf(boxes).map((box) => normalize(box.text)).join('\n');
  const [han, kana, hangul] = [HAN, KANA, HANGUL].map((pattern) => count(text, pattern));
  if (recognizer === 'korean') return isKnownScript(boxes) && hangul > count(text, /\p{L}/gu) * 0.2;
  if (recognizer === 'japanese') return isKnownScript(boxes) && (kana > (kana + han) * 0.1 || sureness(boxes) >= 0.95);
  if (han < 10) return true;
  // The most frequent kana, の, comes out as D or 〇: "道德D源泉".
  const no = count(text, /(?<![A-Za-z\d])D(?![A-Za-z\d])|(?<![〇一二三四五六七八九])〇(?![〇一二三四五六七八九])/gu);
  return sureness(boxes) >= 0.95 && count(text, TRADITIONAL) < han * 0.08 && no < 2;
}

/** The best of several readings of one page, or null when none of them makes sense. Later ones know more characters. */
export function pickReading<T extends {recognizer: Recognizer; boxes: ContentsBox[]}>(readings: T[]): T | null {
  const sense = readings.filter(({recognizer, boxes}) => isKnownScript(boxes) && (recognizer !== 'korean' || isSettled(recognizer, boxes)));
  return sense.reduce<T | null>((best, other) => !best || sureness(other.boxes) >= sureness(best.boxes) - 0.03 ? other : best, null);
}
