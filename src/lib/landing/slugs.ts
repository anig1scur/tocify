// Search landing pages. Each one lives at its slug, in English and in Chinese under /zh/.
export const LANDING_SLUGS = [
  'add-table-of-contents-to-scanned-pdf',
  'make-scanned-pdf-searchable',
  'zh/add-table-of-contents-to-scanned-pdf',
  'zh/make-scanned-pdf-searchable',
] as const;

export type LandingSlug = (typeof LANDING_SLUGS)[number];
export type LandingLang = 'en' | 'zh';

export const isLandingSlug = (path: string): path is LandingSlug => (LANDING_SLUGS as readonly string[]).includes(path);

/** The language a landing page is written in; null for every other page, which follows the visitor's choice. */
export function landingLang(pathname: string): LandingLang | null {
  const path = pathname.replace(/^\/|\/$/g, '');
  if (!isLandingSlug(path)) return null;
  return path.startsWith('zh/') ? 'zh' : 'en';
}
