import {sveltekit} from '@sveltejs/kit/vite';
import {SvelteKitPWA} from '@vite-pwa/sveltekit';
import {defineConfig} from 'vite';

export default defineConfig({
  plugins: [
    sveltekit(),
    SvelteKitPWA({
      registerType: 'prompt',
      showMaximumFileSizeToCacheInBytesWarning: true,
      includeAssets: ['favicon.ico', 'favicon.svg', 'favicon.png', 'robots.txt', 'manifest.webmanifest'],
      manifest: false,
      workbox: {
        cleanupOutdatedCaches: true,
        importScripts: ['/sw-landing.js'],
        globPatterns: [
          'client/**/*.{js,css,ico,png,svg,webp,webmanifest,mjs}',
          'prerendered/**/*.{html,json}'
        ],
        // For link previews, app stores and old browsers: nothing a normal visit needs up front.
        globIgnores: ['**/og-image.png', '**/screenshots/**', '**/pdf.worker.legacy.min.mjs'],
        // Everyone downloads what is precached, so the OCR engine (11 MB, twice) stays out.
        // It is kept from its first use on instead, which still lets OCR run offline afterwards.
        maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        runtimeCaching: [{
          urlPattern: ({sameOrigin, url}) =>
            sameOrigin && (url.pathname.startsWith('/_app/immutable/') || url.pathname === '/pdf.worker.legacy.min.mjs'),
          handler: 'CacheFirst',
          options: {cacheName: 'tocify-engine', expiration: {maxEntries: 6, purgeOnQuotaError: true}, cacheableResponse: {statuses: [200]}}
        }]
      }
    })
  ],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1000
  }
});
