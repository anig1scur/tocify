<script lang="ts">
  import {ArrowRight, Github, Laptop, Send} from 'lucide-svelte';
  import {LANDING_PAGES, NAV} from '$lib/landing/pages';
  import {LANDING_SLUGS} from '$lib/landing/slugs';
  import {SITE} from '$lib/constants';
  import Logo from '../../assets/logo.svelte';
  import SeoJsonLd from '../../components/SeoJsonLd.svelte';
  import OutlineDemo from './OutlineDemo.svelte';
  import PdfDrop from './PdfDrop.svelte';
  import SearchDemo from './SearchDemo.svelte';
  import type {PageProps} from './$types';

  let {data}: PageProps = $props();

  const page = $derived(LANDING_PAGES[data.slug]);
  const nav = $derived(NAV[data.lang]);
  const zh = $derived(data.lang === 'zh');
  const enSlug = $derived(data.slug.replace(/^zh\//, ''));
  const other = $derived(LANDING_SLUGS.find((slug) => slug === (zh ? enSlug : `zh/${enSlug}`)));
  const toolQuery = $derived(zh ? '?lang=zh' : '');
</script>

<SeoJsonLd
  title={page.title}
  description={page.description}
  url="{SITE}/{data.slug}"
  alternates={[{lang: 'en', url: `${SITE}/${enSlug}`}, {lang: 'zh', url: `${SITE}/zh/${enSlug}`}, {lang: 'x-default', url: `${SITE}/${enSlug}`}]}
/>

<div class="landing" class:zh>
  <header>
    <a class="brand" href="/{toolQuery}" aria-label={nav.home}><Logo /><span>Tocify</span></a>
    <nav>
      <a class="pill" href="/{toolQuery}">{nav.toc}</a>
      <a class="pill" href="/ocr{toolQuery}">{nav.ocr}</a>
      <a class="plain" href="/{other}" hreflang={zh ? 'en' : 'zh'} lang={zh ? 'en' : 'zh'}>{nav.other}</a>
      <a class="plain" href="https://github.com/anig1scur/tocify" target="_blank" rel="noopener" aria-label="GitHub"><Github size={22} /></a>
    </nav>
  </header>

  <main>
    <section class="hero">
      <div class="pitch">
        <h1>{page.h1}</h1>
        <p class="lead">{page.lead}</p>
        <PdfDrop tool={page.tool} lang={data.lang} copy={page.drop} />
      </div>
      {#key data.slug}
        {#if page.tool === 'toc'}
          <OutlineDemo copy={page.demo} />
        {:else}
          <SearchDemo copy={page.demo} />
        {/if}
      {/key}
    </section>

    <section class="split">
      <h2>{page.stepsTitle}</h2>
      <ol class="steps">
        {#each page.steps as step, i}
          <li>
            <span class="number" aria-hidden="true">{i + 1}</span>
            <div>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </div>
          </li>
        {/each}
      </ol>
    </section>

    {#if page.tool === 'toc'}
      <section class="pair">
        <div class="copy">
          <h2>{page.key.title}</h2>
          {#each page.key.text as paragraph}
            <p>{@html paragraph}</p>
          {/each}
        </div>
        <div class="ui-card paste">
          <h3>{page.key.pasteTitle}</h3>
          <p>{page.key.pasteText}</p>
          <pre>{page.key.sample}</pre>
        </div>
      </section>
    {:else}
      <section class="pair">
        <div class="copy">
          <h2>{page.speed.title}</h2>
          <p>{@html page.speed.text}</p>
        </div>
        <div class="speed">
          <dl>
            {#each page.speed.rows as row}
              <div class="row">
                <dt>{row.name}</dt>
                <dd>{row.time}</dd>
                <span class="bar" class:ours={row.ours} style="width: {(row.minutes / 32) * 100}%" aria-hidden="true"></span>
              </div>
            {/each}
          </dl>
          <p class="fine">{page.speed.note}</p>
        </div>
      </section>
    {/if}

    <section class="split">
      <h2>{page.whereTitle}</h2>
      <dl class="where ui-card">
        {#each page.where as item}
          <div>
            <dt>{item.what}</dt>
            <dd>
              {#if item.local}
                <Laptop size={18} class="mt-0.5 shrink-0 text-green-700" aria-hidden="true" />
              {:else}
                <Send size={18} class="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
              {/if}
              {item.place}
            </dd>
          </div>
        {/each}
      </dl>
    </section>

    <section class="split">
      <h2>{page.faqTitle}</h2>
      <div class="faq">
        {#each page.faq as item}
          <h3>{item.q}</h3>
          <p>{@html item.a}</p>
        {/each}
      </div>
    </section>

    <section class="closing">
      <h2>{page.closing}</h2>
      <PdfDrop tool={page.tool} lang={data.lang} copy={page.drop} />
      <a class="related" href="/{page.related.slug}">{page.related.text}<ArrowRight size={18} aria-hidden="true" /></a>
    </section>
  </main>

  <footer>
    <a href="/about{toolQuery}">{nav.about}</a>
    <a href="https://github.com/anig1scur/tocify" target="_blank" rel="noopener">GitHub</a>
    <a href="https://ooooomo.com" target="_blank" rel="noopener">OMO</a>
  </footer>
</div>

<style>
  .landing {
    max-width: 1152px;
    margin: 0 auto;
    padding: 0 20px;
    color: #1c1917;
    line-height: 1.65;
  }
  header,
  nav {
    display: flex;
    align-items: center;
  }
  header {
    justify-content: space-between;
    gap: 12px;
    padding: 24px 0;
  }
  nav {
    gap: 6px;
    font-size: 0.8125rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 1.375rem;
    font-weight: 600;
    letter-spacing: 0.06em;
  }
  .pill {
    padding: 3px 11px;
    border: 2px solid #000;
    border-radius: 999px;
    background: #fff;
    transition: background-color 120ms ease;
  }
  .pill:hover {
    background: #e0f2fe;
  }
  .plain {
    padding: 4px;
  }
  .plain:hover {
    color: #2563eb;
  }

  .hero {
    display: grid;
    gap: 56px;
    align-items: center;
    padding: 28px 0 112px;
  }
  h1,
  h2 {
    font-weight: 700;
    letter-spacing: -0.03em;
    text-wrap: balance;
  }
  h1 {
    font-size: clamp(1.875rem, 1.2rem + 2.6vw, 2.875rem);
    line-height: 1.15;
  }
  h2 {
    font-size: 1.5rem;
    line-height: 1.3;
  }
  .zh h1,
  .zh h2 {
    letter-spacing: 0;
  }
  .zh h1 {
    font-size: clamp(1.625rem, 1.05rem + 2.3vw, 2.5rem);
    line-height: 1.35;
    white-space: pre-line;
  }
  h3 {
    font-weight: 700;
  }
  .lead {
    max-width: 56ch;
    margin: 20px 0 28px;
    font-size: 1.0625rem;
    text-wrap: pretty;
    color: #44403c;
  }

  section:not(.hero, .closing) {
    display: grid;
    gap: 28px;
    padding: 64px 0;
    border-top: 1px solid #d6d3d1;
  }
  .steps {
    display: grid;
    gap: 26px;
  }
  .steps li {
    display: flex;
    gap: 16px;
  }
  .number {
    display: grid;
    flex: none;
    place-items: center;
    width: 30px;
    height: 30px;
    border: 2px solid #000;
    border-radius: 8px;
    background: #facc15;
    font-size: 0.875rem;
    font-weight: 700;
  }
  .steps h3 {
    line-height: 30px;
  }
  .steps p,
  .copy p,
  .paste p,
  .faq p {
    max-width: 62ch;
    color: #44403c;
  }
  .copy {
    display: grid;
    align-content: start;
    gap: 14px;
  }
  .landing :global(:is(.copy, .faq) p a) {
    text-decoration: underline;
    text-decoration-color: #60a5fa;
    text-decoration-thickness: 2px;
    text-underline-offset: 4px;
  }
  .landing :global(:is(.copy, .faq) p a:hover) {
    color: #1d4ed8;
  }
  .landing :global(a:focus-visible) {
    border-radius: 4px;
    outline: 2px solid #3b82f6;
    outline-offset: 3px;
  }

  .paste {
    display: grid;
    align-content: start;
    gap: 10px;
    min-width: 0;
    padding: 22px;
  }
  pre {
    overflow-x: auto;
    padding: 14px 16px;
    border-radius: 5px;
    background: #f9f8f5;
    font: inherit;
    font-size: 0.8125rem;
    line-height: 1.8;
  }

  .speed dl {
    display: grid;
    gap: 16px;
  }
  .row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 16px;
    font-size: 0.9375rem;
  }
  .row dd {
    font-weight: 700;
  }
  .bar {
    grid-column: 1 / -1;
    height: 20px;
    border: 2px solid #000;
    border-radius: 4px;
    background: #fff;
  }
  .bar.ours {
    background: #60a5fa;
  }
  .fine {
    max-width: 68ch;
    margin-top: 18px;
    font-size: 0.8125rem;
    color: #57534e;
  }

  .where > div {
    display: grid;
    gap: 4px 24px;
    padding: 16px 20px;
  }
  .where > div + div {
    border-top: 1px solid var(--divider);
  }
  .where dt {
    font-weight: 700;
  }
  .where dd {
    display: flex;
    gap: 10px;
    color: #44403c;
  }

  .faq p {
    margin: 6px 0 28px;
  }
  .faq p:last-child {
    margin-bottom: 0;
  }

  .closing {
    display: grid;
    gap: 24px;
    max-width: 560px;
    margin: 0 auto;
    padding: 40px 0 72px;
    text-align: center;
  }
  .related {
    display: inline-flex;
    align-items: center;
    justify-self: center;
    gap: 8px;
    font-weight: 700;
  }
  .related:hover {
    color: #1d4ed8;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px 24px;
    padding: 24px 0 32px;
    font-size: 0.875rem;
    color: #57534e;
  }
  footer a:hover {
    color: #000;
  }

  @media (min-width: 640px) {
    .landing {
      padding: 0 32px;
    }
    nav {
      gap: 12px;
    }
    .where > div {
      grid-template-columns: 5fr 7fr;
    }
  }
  @media (min-width: 960px) {
    .hero {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .split {
      grid-template-columns: 4fr 8fr;
    }
    .pair {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 56px !important;
    }
  }
</style>
