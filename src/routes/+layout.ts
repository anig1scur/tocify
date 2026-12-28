import {startLocale} from '$lib/i18n';
import {landingLang} from '$lib/landing/slugs';

import {browser} from '$app/environment';
import {locale, waitLocale} from 'svelte-i18n';

export const load = async ({ url }) => {
  if (browser) {
    // Resolves once that language's text is loaded, so the first render already uses it.
    await locale.set(landingLang(url.pathname) ?? startLocale(url.searchParams.get('lang')));
  }
  await waitLocale();
};

export const prerender = true;
