import {register, init, locale} from 'svelte-i18n';

// Every language Tocify speaks, each named in itself. `tools` is the matching folder on OMO Tools.
export const LOCALES = [
  {code: 'en', name: 'English', tools: ''},
  {code: 'zh', name: '简体中文', tools: 'zh/'},
  {code: 'zh-Hant', name: '繁體中文', tools: 'zh-hant/'},
  {code: 'ja', name: '日本語', tools: 'ja/'},
  {code: 'ko', name: '한국어', tools: 'ko/'},
  {code: 'es', name: 'Español', tools: 'es/'},
  {code: 'fr', name: 'Français', tools: 'fr/'},
  {code: 'de', name: 'Deutsch', tools: 'de/'},
  {code: 'pt', name: 'Português', tools: 'pt/'},
] as const;

export type LocaleCode = (typeof LOCALES)[number]['code'];

register('en', () => import('./locales/en.json'));
register('zh', () => import('./locales/zh.json'));
register('zh-Hant', () => import('./locales/zh-Hant.json'));
register('ja', () => import('./locales/ja.json'));
register('ko', () => import('./locales/ko.json'));
register('es', () => import('./locales/es.json'));
register('fr', () => import('./locales/fr.json'));
register('de', () => import('./locales/de.json'));
register('pt', () => import('./locales/pt.json'));

const KEY = 'tocify-locale';
const isBrowser = typeof window !== 'undefined';

/** The supported language closest to a tag such as "zh-TW", "pt-BR" or "ja"; null if none is. */
export function matchLocale(tag: string | null | undefined): LocaleCode | null {
  if (!tag) return null;
  const t = tag.toLowerCase();
  if (t.startsWith('zh')) return /hant|tw|hk|mo/.test(t) ? 'zh-Hant' : 'zh';
  const exact = LOCALES.find((l) => l.code.toLowerCase() === t);
  if (exact) return exact.code;
  const base = t.split('-')[0];
  return LOCALES.find((l) => l.code === base)?.code ?? null;
}

/** The language to start in: ?lang= in the address, then the one picked before, then the browser's. */
export function startLocale(param?: string | null): LocaleCode {
  if (!isBrowser) return 'en';
  const fromParam = matchLocale(param);
  if (fromParam) return fromParam;
  try {
    const saved = matchLocale(localStorage.getItem(KEY));
    if (saved) return saved;
  } catch {}
  for (const tag of navigator.languages ?? [navigator.language]) {
    const m = matchLocale(tag);
    if (m) return m;
  }
  return 'en';
}

/** Switch language and remember it for the next visit. */
export function pickLocale(code: LocaleCode) {
  locale.set(code);
  try {
    localStorage.setItem(KEY, code);
  } catch {}
}

/** OMO Tools' home page in the same language. */
export function toolsUrl(code: string | null | undefined) {
  const l = LOCALES.find((x) => x.code === matchLocale(code));
  return `https://tools.ooooomo.com/${l?.tools ?? ''}`;
}

init({
  fallbackLocale: 'en',
  initialLocale: startLocale(isBrowser ? new URL(location.href).searchParams.get('lang') : null),
});

// keep <html lang> in step, for screen readers and the right Chinese / Japanese glyphs
if (isBrowser) {
  locale.subscribe((l) => {
    if (l) document.documentElement.lang = l;
  });
}
