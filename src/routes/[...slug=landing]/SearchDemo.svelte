<script lang="ts">
  import {Search} from 'lucide-svelte';
  import {untrack} from 'svelte';
  import type {SearchDemoCopy} from '$lib/landing/pages';

  let {copy}: {copy: SearchDemoCopy} = $props();

  let readable = $state(true);
  let query = $state(untrack(() => copy.query));

  // Splitting on a captured group leaves every match at an odd position.
  const parts = $derived.by(() => {
    const term = query.trim();
    if (!readable || !term) return [copy.text];
    return copy.text.split(new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  });
  const found = $derived((parts.length - 1) / 2);
</script>

<!-- The page looks the same in both states; only what search can find changes. -->
<figure class="demo ui-card" aria-label={copy.label}>
  <div class="bar">
    <div class="tabs">
      <button type="button" aria-pressed={!readable} onclick={() => (readable = false)}>{copy.scan}</button>
      <button type="button" aria-pressed={readable} onclick={() => (readable = true)}>{copy.searchable}</button>
    </div>
    <label class="find">
      <Search size={14} aria-hidden="true" />
      <input type="search" bind:value={query} aria-label={copy.field} placeholder={copy.field} spellcheck="false" autocomplete="off" />
      <output class:none={!found}>{copy.matches(found)}</output>
    </label>
  </div>
  <div class="desk">
    <div class="paper" class:readable>
      <p class="heading"><span class="line">{copy.heading}</span></p>
      <p class="body"><span class="line">{#each parts as part, i}{#if i % 2}<mark>{part}</mark>{:else}{part}{/if}{/each}</span></p>
    </div>
  </div>
</figure>

<style>
  .demo {
    margin: 0;
    overflow: hidden;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 12px;
    border-bottom: 2px solid #000;
  }
  .tabs {
    display: flex;
    flex: none;
    padding: 2px;
    border: 2px solid #000;
    border-radius: 8px;
  }
  .tabs button {
    padding: 4px 12px;
    border-radius: 5px;
    font-size: 0.8125rem;
    font-weight: 700;
  }
  .tabs button[aria-pressed='true'] {
    background: #facc15;
  }
  .tabs button:focus-visible {
    outline: 2px solid #3b82f6;
    outline-offset: 2px;
  }
  .find {
    display: flex;
    flex: 1 1 220px;
    align-items: center;
    gap: 8px;
    height: 36px;
    padding: 0 10px;
    border: 2px solid #000;
    border-radius: 8px;
    font-size: 0.8125rem;
  }
  .find:focus-within {
    border-color: #3b82f6;
  }
  .find input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    font: inherit;
  }
  .find input::-webkit-search-cancel-button {
    display: none;
  }
  .find output {
    flex: none;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .find output.none {
    color: #b91c1c;
  }
  .desk {
    padding: 26px 22px 34px;
    background: #e7e5e4;
  }
  .paper {
    padding: 34px 32px 40px;
    background: #f5ecd9;
    border: 1px solid #d6c7a6;
    font-family: Georgia, 'Songti SC', 'Noto Serif CJK SC', SimSun, serif;
    font-size: 1.0625rem;
    line-height: 1.95;
    color: #3f3a35;
    transform: rotate(-0.7deg);
    user-select: none;
  }
  .paper.readable {
    user-select: text;
  }
  .heading {
    margin-bottom: 14px;
    font-weight: 700;
  }
  /* One frame per printed line, the way the OCR page draws the text it found. */
  .line {
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
    padding: 2px 4px;
    margin: 0 -4px;
    border: 1px solid transparent;
    border-radius: 2px;
    transition: border-color 200ms ease, background-color 200ms ease;
  }
  .readable .line {
    border-color: #60a5fa;
    background: rgb(96 165 250 / 0.1);
  }
  mark {
    background: #facc15;
    color: inherit;
  }
  @media (max-width: 480px) {
    .desk {
      padding: 18px 12px 24px;
    }
    .paper {
      padding: 24px 20px 28px;
      font-size: 1rem;
    }
  }
</style>
