import {LANDING_SLUGS, landingLang, type LandingSlug} from '$lib/landing/slugs';
import type {EntryGenerator, PageLoad} from './$types';

export const entries: EntryGenerator = () => LANDING_SLUGS.map((slug) => ({slug}));

export const load: PageLoad = ({params}) => {
  const slug = params.slug as LandingSlug;
  return {slug, lang: landingLang(slug) ?? 'en'};
};
