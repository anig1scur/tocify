<script lang="ts">
  import {locale} from 'svelte-i18n';
  import {toolsUrl} from '$lib/i18n';
  import LanguageSwitch from './LanguageSwitch.svelte';

  const year = new Date().getFullYear();
  const link = 'hover:text-black border-b border-transparent hover:border-black transition-all duration-300';
</script>

<!-- one line: credits, links and the language (the little face steps aside on a phone to keep it so) -->
<footer class="w-full py-4 px-4 sm:px-6 text-sm text-gray-400 select-none">
  <p class="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 whitespace-nowrap">
    <span>© {year} Made by <a href={toolsUrl($locale)} target="_blank" rel="noopener" class={link}>OMO</a></span>
    <span aria-hidden="true">♩</span>
    <a href="/about" class={link}>About</a>
    <span aria-hidden="true" class="hidden sm:inline">♪ (•̀ᴗ• ) ̑̑</span>
    <span class="ml-2"><LanguageSwitch /></span>
  </p>
</footer>
