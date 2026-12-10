<script lang="ts">
  import {modKey} from '$lib/utils/shortcuts';
  import { t } from 'svelte-i18n';
  import { Loader2, X } from 'lucide-svelte';

  import '../../lib/i18n';
  import Tooltip from '../../components/Tooltip.svelte';
  import {
    OCR_MAX_WORKER_POOL_SIZE,
    OCR_MIN_WORKER_POOL_SIZE,
    OCR_WORKER_POOL_SIZE_DEFAULT,
  } from '$lib/ocr/config';
  import type { OcrModelSize, OcrProgress, OcrResolutionQuality } from '$lib/ocr/types';

  export let pdfPageCount = 1;
  export let hasPdf = false;
  export let pageStart = 1;
  export let pageEnd = 1;
  export let modelSize: OcrModelSize = 'tiny';
  export let workerPoolSize = OCR_WORKER_POOL_SIZE_DEFAULT;
  export let resolutionQuality: OcrResolutionQuality = 'standard';
  export let watermarkCleanup = false;
  export let boxExtension = 2.0;
  export let minWorkerPoolSize = OCR_MIN_WORKER_POOL_SIZE;
  export let maxWorkerPoolSize = OCR_MAX_WORKER_POOL_SIZE;
  export let minBoxExtension = 1.0;
  export let maxBoxExtension = 3.0;
  export let boxExtensionStep = 0.1;
  export let isFileLoading = false;
  export let isBuilding = false;
  export let isInitializing = false;
  export let isRunning = false;
  export let isCancelling = false;
  export let ocrProgress: OcrProgress | null = null;
  export let ocrProgressPercent = 0;
  export let onPageRangeChange: (options: { start?: unknown; end?: unknown }) => void = () => undefined;
  export let onRuntimeSettingChange: (options: { modelSize?: unknown; workerPoolSize?: unknown; resolutionQuality?: unknown; watermarkCleanup?: unknown; boxExtension?: unknown }) => void = () => undefined;
  export let onRun: () => void = () => undefined;
  export let onCancel: () => void = () => undefined;

  $: isBusy = isInitializing || isRunning || isCancelling;
  $: isRunDisabled = !hasPdf || isFileLoading || isBusy || isBuilding;

  const fieldControlClass = 'mt-1 box-border h-9 min-w-0 w-full rounded-md border-2 border-black bg-white px-2 py-0 text-sm leading-none outline-none disabled:bg-gray-100 disabled:text-gray-500 sm:h-11 sm:rounded-lg sm:px-3 sm:text-base';
  const fieldLabelClass = 'flex min-w-0 items-center gap-1 text-[10px] uppercase tracking-wide text-gray-500 sm:text-xs';
  const fieldLabelTextClass = 'truncate';
</script>

<div class="border-black border-2 rounded-lg p-2 shadow-[2px_2px_0px_var(--hard-shadow-color)] bg-white sm:p-3">
  <div class="grid gap-2 sm:gap-3">
    <div class="grid grid-cols-2 gap-2 sm:gap-3">
      <label class="block min-w-0">
        <span class={fieldLabelClass}>
          <span class={fieldLabelTextClass}>{$t('ocr_lab.start_page')}</span>
        </span>
        <input
          class={fieldControlClass}
          type="number"
          min="1"
          max={pdfPageCount}
          value={pageStart}
          on:change={(event) =>
            onPageRangeChange({
              start: (event.currentTarget as HTMLInputElement).value,
            })}
          disabled={!hasPdf || isBusy}
        />
      </label>

      <label class="block min-w-0">
        <span class={fieldLabelClass}>
          <span class={fieldLabelTextClass}>{$t('ocr_lab.end_page')}</span>
        </span>
        <input
          class={fieldControlClass}
          type="number"
          min="1"
          max={pdfPageCount}
          value={pageEnd}
          on:change={(event) =>
            onPageRangeChange({
              end: (event.currentTarget as HTMLInputElement).value,
            })}
          disabled={!hasPdf || isBusy}
        />
      </label>
    </div>

    <div class="grid grid-cols-2 gap-2 sm:gap-3">
      <label class="block min-w-0">
        <span class={fieldLabelClass}>
          <span class={fieldLabelTextClass}>{$t('ocr_lab.worker_count')}</span>
          <Tooltip text={$t('ocr_lab.worker_count_hint')} width="w-64" position="right">
            <span class="mb-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full border border-gray-300 text-[8px] normal-case leading-none text-gray-500">i</span>
          </Tooltip>
        </span>
        <input
          class={fieldControlClass}
          type="number"
          min={minWorkerPoolSize}
          max={maxWorkerPoolSize}
          value={workerPoolSize}
          on:input={(event) =>
            onRuntimeSettingChange({
              workerPoolSize: (event.currentTarget as HTMLInputElement).value,
            })}
          disabled={isBusy}
        />
      </label>

      <label class="block min-w-0">
        <span class={fieldLabelClass}>
          <span class={fieldLabelTextClass}>{$t('ocr_lab.model_size')}</span>
          <Tooltip text={$t('ocr_lab.model_size_hint')} width="w-64" position="right">
            <span class="mb-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full border border-gray-300 text-[8px] normal-case leading-none text-gray-500">i</span>
          </Tooltip>
        </span>
        <select
          class="form-select mt-1 h-9 w-full sm:h-11"
          value={modelSize}
          on:input={(event) =>
            onRuntimeSettingChange({
              modelSize: (event.currentTarget as HTMLSelectElement).value,
            })}
          disabled={isBusy}
        >
          <option value="tiny">{$t('ocr_lab.model_tiny')}</option>
          <option value="small">{$t('ocr_lab.model_small')}</option>
          <option value="medium">{$t('ocr_lab.model_medium')}</option>
        </select>
      </label>
    </div>

    <div class="grid grid-cols-2 gap-2 sm:gap-3">
      <label class="block min-w-0">
        <span class={fieldLabelClass}>
          <span class={fieldLabelTextClass}>{$t('ocr_lab.resolution_quality')}</span>
          <Tooltip text={$t('ocr_lab.resolution_quality_hint')} width="w-64" position="right">
            <span class="mb-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full border border-gray-300 text-[8px] normal-case leading-none text-gray-500">i</span>
          </Tooltip>
        </span>
        <select
          class="form-select mt-1 h-9 w-full sm:h-11"
          value={resolutionQuality}
          on:input={(event) =>
            onRuntimeSettingChange({
              resolutionQuality: (event.currentTarget as HTMLSelectElement).value,
            })}
          disabled={isBusy}
        >
          <option value="low">{$t('ocr_lab.resolution_low')}</option>
          <option value="standard">{$t('ocr_lab.resolution_standard')}</option>
          <option value="high">{$t('ocr_lab.resolution_high')}</option>
          <option value="ultra">{$t('ocr_lab.resolution_ultra')}</option>
        </select>
      </label>

      <label class="block min-w-0">
        <span class={fieldLabelClass}>
          <span class={fieldLabelTextClass}>{$t('ocr_lab.box_extension')}</span>
          <Tooltip text={$t('ocr_lab.box_extension_hint')} width="w-64" position="right">
            <span class="mb-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full border border-gray-300 text-[8px] normal-case leading-none text-gray-500">i</span>
          </Tooltip>
        </span>
        <input
          class={fieldControlClass}
          type="number"
          min={minBoxExtension}
          max={maxBoxExtension}
          step={boxExtensionStep}
          value={boxExtension}
          on:change={(event) =>
            onRuntimeSettingChange({
              boxExtension: (event.currentTarget as HTMLInputElement).value,
            })}
          disabled={isBusy}
        />
      </label>
    </div>

    <div class="flex min-w-0 items-center justify-between gap-3 py-1">
      <span class={`${fieldLabelClass} flex-1`}>
        <span class={fieldLabelTextClass}>{$t('ocr_lab.watermark_cleanup')}</span>
        <Tooltip text={$t('ocr_lab.watermark_cleanup_hint')} width="w-72" position="right">
          <span class="mb-0.5 inline-flex h-3 w-3 items-center justify-center rounded-full border border-gray-300 text-[8px] normal-case leading-none text-gray-500">i</span>
        </Tooltip>
      </span>
      <button
        type="button"
        class="relative h-6 w-11 shrink-0 rounded-full border-2 border-black transition-colors disabled:bg-gray-100 {watermarkCleanup ? 'bg-blue-400' : 'bg-gray-200'}"
        on:click={() => onRuntimeSettingChange({ watermarkCleanup: !watermarkCleanup })}
        disabled={isBusy}
        aria-pressed={watermarkCleanup}
        aria-label={$t('ocr_lab.watermark_cleanup')}
        title={$t('ocr_lab.watermark_cleanup')}
      >
        <span class="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-black transition-transform {watermarkCleanup ? 'translate-x-5' : 'translate-x-0'}"></span>
      </button>
    </div>
  </div>
</div>

<div class="relative my-2">
  <button
    type="button"
    class="btn w-full font-bold transition-all duration-300 text-black border-2 border-black rounded-lg px-3 py-2 shadow-[2px_2px_0px_var(--hard-shadow-color)] hover:shadow-none hover:translate-x-[2px] hover:translate-y-[2px] disabled:shadow-none disabled:translate-x-0 disabled:translate-y-0 {isBusy ? 'pr-12' : ''} {(isRunning || isInitializing || isCancelling || !isRunDisabled) ? 'bg-blue-400' : 'bg-gray-300'}"
    on:click={onRun}
    disabled={isRunDisabled}
    title="{modKey} ↩"
  >
    <span class="block text-center">
      {#if isCancelling}
        {$t('ocr_lab.local_canceling_button')}
      {:else if isInitializing}
        {$t('ocr_lab.local_loading_button')}
      {:else if isRunning}
        {$t('ocr_lab.local_running_button')}
      {:else}
        {$t('ocr_lab.run_local')}
      {/if}
    </span>
    {#if ocrProgress}
      <span class="mt-2 flex items-center gap-2">
        <span class="block h-2 flex-1 overflow-hidden rounded-full border border-black bg-black/10">
          <span class="block h-full bg-white transition-all duration-300" style:width={`${ocrProgressPercent}%`}></span>
        </span>
        <span class="min-w-[56px] text-right font-mono text-xs">{ocrProgress.current}/{ocrProgress.total}{ocrProgress.phase === 'downloading' ? ' MB' : ''}</span>
      </span>
    {/if}
  </button>

  {#if isInitializing || isRunning || isCancelling}
    <button
      type="button"
      class="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded text-black/75 transition-colors hover:bg-black/10 hover:text-black disabled:text-black/40"
      on:click={onCancel}
      disabled={isCancelling}
      title={isCancelling ? $t('ocr_lab.local_canceling_button') : $t('ocr_lab.cancel_ocr')}
      aria-label={isCancelling ? $t('ocr_lab.local_canceling_button') : $t('ocr_lab.cancel_ocr')}
    >
      {#if isCancelling}
        <Loader2 size={17} class="animate-spin" />
      {:else}
        <X size={16} strokeWidth={2.5} />
      {/if}
    </button>
  {/if}
</div>
