<script lang="ts">
  import {goto, preloadCode} from '$app/navigation';
  import {onMount} from 'svelte';
  import {FileText, Upload} from 'lucide-svelte';
  import {handPdfTo} from '$lib/pdf/workspace-files';
  import type {LandingPage} from '$lib/landing/pages';
  import type {LandingLang} from '$lib/landing/slugs';

  let {tool, lang, copy}: {tool: LandingPage['tool']; lang: LandingLang; copy: LandingPage['drop']} = $props();

  let input: HTMLInputElement;
  let dragging = $state(false);
  let opening = $state(false);
  let wrongType = $state(false);

  const path = $derived(tool === 'toc' ? '/' : '/ocr');

  // A file picked before this code arrived would otherwise be ignored.
  onMount(() => open(input.files?.[0]));

  async function open(file: File | undefined | null) {
    if (!file || opening) return;
    wrongType = file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name);
    if (wrongType) return;
    opening = true;
    handPdfTo(tool, file);
    try {
      await goto(lang === 'zh' ? `${path}?lang=zh` : path);
    } finally {
      opening = false;
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    dragging = false;
    void open(event.dataTransfer?.files[0]);
  }
</script>

<!-- The whole card is the file input's label, so a click, a tap and the keyboard all work. -->
<label
  class="drop ui-card"
  class:dragging
  class:opening
  onpointerenter={() => void preloadCode(path)}
  ondragenter={(event) => { event.preventDefault(); dragging = true; void preloadCode(path); }}
  ondragover={(event) => event.preventDefault()}
  ondragleave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) dragging = false; }}
  ondrop={drop}
>
  <input
    bind:this={input}
    class="sr-only"
    type="file"
    accept="application/pdf,.pdf"
    disabled={opening}
    onchange={(event) => { void open(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }}
  />
  {#if opening}
    <FileText size={36} class="text-blue-500" aria-hidden="true" />
    <span class="title" role="status">{copy.opening}</span>
  {:else}
    <Upload size={36} class="text-blue-500" aria-hidden="true" />
    <span class="title"><span class="hint">{copy.title}{lang === 'zh' ? '，' : ', '}{copy.or}</span></span>
    <span class="nb-btn choose">{copy.button}</span>
    {#if wrongType}
      <span class="note wrong" role="alert">{copy.notPdf}</span>
    {:else}
      <span class="note">{copy.note}</span>
    {/if}
  {/if}
</label>

<style>
  .drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    min-height: 212px;
    padding: 24px 20px;
    text-align: center;
    cursor: pointer;
    transition: background-color 160ms ease;
  }
  .drop:hover,
  .drop.dragging {
    background: #eff6ff;
  }
  .drop.dragging {
    outline: 2px dashed #3b82f6;
    outline-offset: -10px;
  }
  .drop.opening {
    cursor: progress;
  }
  .drop:focus-within:has(:focus-visible) {
    outline: 2px solid #3b82f6;
    outline-offset: 3px;
  }
  .title {
    font-weight: 700;
  }
  .choose {
    height: 48px;
    padding: 0 24px;
    font-size: 1rem;
    background: #60a5fa;
  }
  .drop:hover .choose {
    transform: translate(2px, 2px);
    box-shadow: 0 0 0 var(--hard-shadow-color);
  }
  .note {
    font-size: 0.8125rem;
    color: #57534e;
  }
  .wrong {
    font-weight: 700;
    color: #b91c1c;
  }
  /* Nothing can be dragged onto a phone, so it only gets the button. */
  @media (hover: none) and (pointer: coarse) {
    .drop {
      min-height: 0;
    }
    .hint {
      display: none;
    }
  }
</style>
