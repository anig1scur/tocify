import type {Handle} from '@sveltejs/kit';
import {landingLang} from '$lib/landing/slugs';

export const handle: Handle = ({event, resolve}) => {
  const lang = landingLang(event.url.pathname) ?? 'en';
  return resolve(event, {transformPageChunk: ({html}) => html.replace('<html lang="en">', `<html lang="${lang}">`)});
};
