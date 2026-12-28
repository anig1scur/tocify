<script lang="ts">
  import {ChevronDown, Minus, Plus} from 'lucide-svelte';
  import type {OutlineDemoCopy} from '$lib/landing/pages';

  let {copy}: {copy: OutlineDemoCopy} = $props();

  const MAX_OFFSET = 30;
  let offset = $state(4);
  let hovered = $state<number | null>(null);

  const first = $derived(copy.entries[0].page);
</script>

<!-- The scan on the left can't be clicked; the bookmarks on the right can. The stepper shows why
     page numbers need lining up: covers and prefaces push the printed page 5 further back. -->
<figure class="demo" aria-label={copy.label}>
  <div class="paper" aria-hidden="true">
    <p class="heading">{copy.contents}</p>
    <ol>
      {#each copy.entries as entry, i}
        <li class:sub={entry.level === 1} class:lit={hovered === i} style="--i: {i}">
          <span class="text">{entry.text}</span><span class="dots"></span><span>{entry.page}</span>
        </li>
      {/each}
    </ol>
  </div>

  <div class="panel ui-card">
    <p class="bar"><span class="tab">{copy.outline}</span><span class="count">{copy.entries.length}</span></p>
    <ul>
      {#each copy.entries as entry, i}
        <li
          class:sub={entry.level === 1}
          class:lit={hovered === i}
          style="--i: {i}"
          onpointerenter={() => (hovered = i)}
          onpointerleave={() => (hovered = null)}
        >
          {#if entry.level === 0 && copy.entries[i + 1]?.level === 1}
            <ChevronDown size={14} aria-hidden="true" />
          {:else}
            <span class="gap"></span>
          {/if}
          <span class="text">{entry.text}</span>
          <span class="page">{entry.page + offset}</span>
        </li>
      {/each}
    </ul>
    <div class="offset">
      <span>{copy.offsetBefore}</span>
      <span class="stepper">
        <button type="button" aria-label={copy.earlier} disabled={offset <= 0} onclick={() => offset--}><Minus size={14} /></button>
        <output>{first + offset}</output>
        <button type="button" aria-label={copy.later} disabled={offset >= MAX_OFFSET} onclick={() => offset++}><Plus size={14} /></button>
      </span>
      {#if copy.offsetAfter}<span>{copy.offsetAfter}</span>{/if}
    </div>
  </div>
</figure>

<style>
  .demo {
    position: relative;
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    margin: 0;
  }
  ol,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .paper {
    grid-column: 1 / 10;
    grid-row: 1;
    padding: 30px 26px 96px;
    background: #f5ecd9;
    border: 1px solid #d6c7a6;
    font-family: Georgia, 'Songti SC', 'Noto Serif CJK SC', SimSun, serif;
    font-size: 0.875rem;
    color: #44403c;
    transform: rotate(-1.2deg);
  }
  .heading {
    margin-bottom: 16px;
    text-align: center;
    font-size: 1.0625rem;
    letter-spacing: 0.12em;
  }
  .paper li {
    display: flex;
    align-items: baseline;
    gap: 6px;
    padding: 3px 4px;
    transition: background-color 120ms ease;
  }
  .paper li.sub {
    padding-left: 26px;
  }
  .paper .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .paper li.lit {
    background: #fde68a;
  }
  .dots {
    flex: 1;
    min-width: 12px;
    border-bottom: 1px dotted #a8a29e;
  }
  .panel {
    grid-column: 4 / 13;
    grid-row: 1;
    align-self: end;
    margin-top: 258px;
    margin-bottom: -28px;
    z-index: 1;
    font-size: 0.8125rem;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--divider);
  }
  .tab {
    padding: 2px 10px;
    border-radius: 5px;
    background: #facc15;
    font-weight: 700;
  }
  .count {
    color: #57534e;
  }
  .panel ul {
    padding: 8px 6px;
  }
  .panel li {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border-radius: 5px;
    animation: arrive 420ms var(--ease-out-soft) backwards;
    animation-delay: calc(250ms + var(--i) * 70ms);
  }
  .panel li.sub {
    padding-left: 28px;
  }
  .panel li.lit {
    background: #eff6ff;
  }
  .panel .text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .gap {
    flex: none;
    width: 14px;
  }
  .page {
    font-variant-numeric: tabular-nums;
  }
  .offset {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    padding: 10px 14px;
    border-top: 1px solid var(--divider);
    background: #dbeafe;
    border-radius: 0 0 6px 6px;
    font-weight: 600;
  }
  .stepper {
    display: inline-flex;
    align-items: center;
    border: 2px solid #000;
    border-radius: 6px;
    background: #fff;
  }
  .stepper button {
    display: grid;
    place-items: center;
    width: 32px;
    height: 28px;
  }
  .stepper button:hover:not(:disabled) {
    background: #fef08a;
  }
  .stepper button:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .stepper button:focus-visible {
    outline: 2px solid #3b82f6;
    outline-offset: 2px;
  }
  .stepper output {
    min-width: 28px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  @keyframes arrive {
    from {
      opacity: 0;
      transform: translateX(-18px);
    }
  }
  @media (max-width: 480px) {
    .paper {
      grid-column: 1 / 12;
      padding: 24px 18px 96px;
    }
    .panel {
      grid-column: 2 / 13;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .panel li {
      animation: none;
    }
  }
</style>
