<script lang="ts">
  import {SITE} from '$lib/constants';
  import {LOCALES} from '$lib/i18n';
  import { t } from 'svelte-i18n';

  export let title: string;
  export let description: string | undefined = undefined;
  export let url: string = `${SITE}/`;
  export let image: string = `${SITE}/og-image.png`;
  /** The same page in other languages. The tools use one address and add ?lang=. */
  export let alternates: {lang: string; url: string}[] = [
    {lang: 'en', url},
    ...LOCALES.filter((l) => l.code !== 'en').map((l) => ({lang: l.code, url: `${url}?lang=${l.code}`})),
    {lang: 'x-default', url},
  ];

  const siteName = 'Tocify';

  $: summary = description || $t('meta.description');
  $: jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${SITE}/#app`,
        "name": siteName,
        "applicationCategory": "UtilitiesApplication",
        "operatingSystem": "Any",
        "browserRequirements": "Requires JavaScript",
        "url": `${SITE}/`,
        "image": image,
        "description": $t('meta.description'),
        "offers": {
          "@type": "Offer",
          "price": "0",
          "priceCurrency": "USD"
        },
        "sameAs": "https://github.com/anig1scur/tocify"
      },
      {
        "@type": "WebPage",
        "url": url,
        "name": title,
        "description": summary,
        "about": {"@id": `${SITE}/#app`},
        "publisher": {
          "@type": "Person",
          "name": "Aeris Zhu"
        }
      }
    ]
  };
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={summary} />

  <link rel="canonical" href={url} />
  {#each alternates as alternate}
    <link rel="alternate" hreflang={alternate.lang} href={alternate.url} />
  {/each}

  <!-- Open Graph / Facebook -->
  <meta property="og:type" content="website" />
  <meta property="og:url" content={url} />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={summary} />
  <meta property="og:image" content={image} />
  <meta property="og:site_name" content={siteName} />

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:url" content={url} />
  <meta name="twitter:title" content={title} />
  <meta name="twitter:description" content={summary} />
  <meta name="twitter:image" content={image} />

  {@html `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`}
</svelte:head>
