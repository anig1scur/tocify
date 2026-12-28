import {SITE} from '$lib/constants';
import {LANDING_SLUGS} from '$lib/landing/slugs';

// The date each page's content last changed. Bing and Google use it to decide what to read again,
// and stop trusting it when it moves on its own, so change it only together with the page.
const pages = [
  {path: '/', updated: '2026-11-24'},
  {path: '/?lang=zh', updated: '2026-11-24'},
  {path: '/ocr', updated: '2026-12-10'},
  {path: '/ocr?lang=zh', updated: '2026-12-10'},
  {path: '/about', updated: '2026-12-28'},
  {path: '/about?lang=zh', updated: '2026-12-28'},
  ...LANDING_SLUGS.map((slug) => ({path: `/${slug}`, updated: '2026-12-28'})),
];

export const GET = () => new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(({path, updated}) => `  <url>
    <loc>${SITE}${path}</loc>
    <lastmod>${updated}</lastmod>
  </url>`).join('\n')}
</urlset>`, {
  headers: {
    'Content-Type': 'application/xml',
    'Cache-Control': 'max-age=0, s-maxage=3600',
  },
});
