import {startLocale} from '$lib/i18n';

import {browser} from '$app/environment';
import {locale, waitLocale} from 'svelte-i18n';

export const load = async ({ url }) => {
  if (browser) {
    locale.set(startLocale(url.searchParams.get('lang')));
  }
  await waitLocale();
};

export const prerender = true;
