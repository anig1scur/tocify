// Loaded by the service worker. Versions from before the landing pages answer every address they
// don't know with the home page, so a returning visitor who follows a link to a landing page sees
// that instead. When nothing but such tabs is open, take over right away and load the real page.
// Any other open tab may hold unsaved work, so then the usual update prompt applies.
const LANDING = /^\/(zh\/)?(add-table-of-contents-to-scanned-pdf|make-scanned-pdf-searchable)\/?$/;
const isLanding = (url) => LANDING.test(new URL(url).pathname);
let takeOver = false;

async function shouldTakeOver() {
  if (!self.registration.active) return false;
  for (const name of await caches.keys()) {
    const saved = name.includes('precache') ? await (await caches.open(name)).keys() : [];
    if (saved.some((request) => isLanding(request.url))) return false;
  }
  const tabs = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  return tabs.length > 0 && tabs.every((tab) => isLanding(tab.url));
}

self.addEventListener('install', (event) => {
  event.waitUntil(shouldTakeOver().then((yes) => {
    takeOver = yes;
    if (yes) return self.skipWaiting();
  }));
});

self.addEventListener('activate', (event) => {
  if (!takeOver) return;
  event.waitUntil((async () => {
    await self.clients.claim();
    // Not awaited: a page can only load once this worker has finished activating.
    for (const tab of await self.clients.matchAll({type: 'window'})) {
      if (isLanding(tab.url)) void tab.navigate(tab.url).catch(() => {});
    }
  })());
});
