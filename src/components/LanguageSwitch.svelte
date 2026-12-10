<script lang="ts">
  import {locale} from 'svelte-i18n';
  import {Languages} from 'lucide-svelte';
  import {LOCALES, matchLocale, pickLocale, type LocaleCode} from '$lib/i18n';

  $: current = matchLocale($locale) ?? 'en';
</script>

<label class="relative inline-flex items-center gap-1 align-middle hover:text-black transition-colors cursor-pointer">
  <Languages size={14} aria-hidden="true" />
  <select
    class="appearance-none bg-transparent border-0 rounded-none shadow-none p-0 pr-1 text-inherit cursor-pointer hover:underline underline-offset-4 focus:outline-none focus-visible:underline"
    aria-label="Language"
    style="--field-border-width: 0px; border-radius: 0"
    value={current}
    on:change={(e) => pickLocale(e.currentTarget.value as LocaleCode)}
  >
    {#each LOCALES as l}
      <option value={l.code} lang={l.code}>{l.name}</option>
    {/each}
  </select>
</label>
