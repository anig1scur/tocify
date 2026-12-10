<script lang="ts">
  import {modKey} from '$lib/utils/shortcuts';
  import { onDestroy, tick } from 'svelte';
  import { t } from 'svelte-i18n';
  import { Download, Loader2, RotateCw, Upload, ZoomIn, ZoomOut } from 'lucide-svelte';

  import { PREVIEW_MAX_SCALE, PREVIEW_MIN_SCALE } from '$lib/ocr/config';
  import { renderQueue, isRenderCancelled } from '$lib/pdf/render-queue';
  import {
    captureReaderAnchor,
    findMostVisiblePage,
    getFitScale,
    isInView,
    restoreReaderAnchor,
    scrollReaderToPage,
    trackPinchZoom,
    trackUserScroll,
    type PageSize,
    type ReaderAnchor,
  } from '$lib/pdf/scroll-reader';

  import '../../lib/i18n';
  import DropzoneView from '../../components/DropzoneView.svelte';
  import type { DragMode } from '$lib/ocr/types';

  type OverlayRect = {
    left: number;
    top: number;
    width: number;
    height: number;
  };

  export let pdfFile: File | null = null;
  export let pdfInstance: any = null;
  export let pdfPageCount = 0;
  export let selectedPageNumber = 1;
  export let selectedLineIndex = 0;
  export let selectedLines: any[] = [];
  export let previewScale = 1;
  export let previewRenderKey = '';
  export let previewRenderedKey = '';
  export let previewCanvas: HTMLCanvasElement | null = null;
  export let previewWrapWidth = 0;
  export let previewWrapHeight = 0;
  export let previewScrollContainer: HTMLDivElement | null = null;
  export let previewEditingLineIndex: number | null = null;
  export let previewEditingPageNumber: number | null = null;
  export let previewEditingText = '';
  export let previewEditingTextarea: HTMLTextAreaElement | null = null;
  export let newSelectionState: any = null;
  export let resizeHandles: [DragMode, string][] = [];
  export let isPreviewDragging = false;
  export let isFileLoading = false;
  export let isBuilding = false;

  export let handleFileChange: (event: Event) => void | Promise<void> = () => undefined;
  export let handlePreviewDragEnter: (event: DragEvent) => void = () => undefined;
  export let handlePreviewDragOver: (event: DragEvent) => void = () => undefined;
  export let handlePreviewDragLeave: (event: DragEvent) => void = () => undefined;
  export let handleDrop: (event: DragEvent) => void | Promise<void> = () => undefined;
  export let selectPreviewPage: (pageNumber: number) => void = () => undefined;
  export let zoomPreviewOut: () => void = () => undefined;
  export let zoomPreviewIn: () => void = () => undefined;
  export let resetPreviewZoom: () => void = () => undefined;
  export let startNewSelection: (event: PointerEvent) => void = () => undefined;
  export let handlePreviewPointerMove: (event: PointerEvent) => void = () => undefined;
  export let finishBBoxDrag: (event: PointerEvent) => void = () => undefined;
  export let selectLine: (pageNumber: number, lineIndex: number, options?: { locatePreview?: boolean }) => void = () => undefined;
  export let startBBoxDrag: (event: PointerEvent, mode: DragMode, line?: any, lineIndex?: number) => void = () => undefined;
  export let startPreviewTextEdit: (lineIndex: number) => void | Promise<void> = () => undefined;
  export let commitPreviewTextEdit: () => void = () => undefined;
  export let cancelPreviewTextEdit: () => void = () => undefined;
  export let getOverlayRect: (line: any) => OverlayRect | null = () => null;
  export let getNewSelectionBBox: () => [number, number, number, number] | null = () => null;
  export let imageBBoxToOverlayRect: (bbox: [number, number, number, number]) => OverlayRect | null = () => null;
  export let generateSearchablePdf: () => void | Promise<void> = () => undefined;

  let fileInput: HTMLInputElement | null = null;

  // Pages are stacked vertically. The selected page carries the editable canvas and boxes on top of
  // a plain picture; the other pages are plain pictures drawn only when they come near the view.
  let readerObserver: IntersectionObserver | null = null;
  const canvasesToObserve = new Set<HTMLCanvasElement>();
  const visibleCanvases = new Set<HTMLCanvasElement>();
  const renderControllers = new WeakMap<HTMLCanvasElement, AbortController>();
  const pageSizes = new Map<number, PageSize>();
  let defaultPageSize: PageSize = { width: 595, height: 842 };
  let pageSizeVersion = 0;
  let pageSizeBumpFrame = 0;
  let pageSizeInstance: any = null;
  let readerAnchor: ReaderAnchor | null = null;
  let pageFromScroll = 0;
  let anchorFrame = 0;
  // Pages that only flash past while scrolling are never queued.
  const SETTLE_MS = 80;
  const settleTimers = new WeakMap<HTMLCanvasElement, ReturnType<typeof setTimeout>>();
  let redrawTimer: ReturnType<typeof setTimeout> | undefined;
  let pinchAnchorUntil = 0;

  // On touch screens a swipe scrolls. Drawing a new box, or moving or resizing one, starts after
  // holding the finger still for a moment.
  const TOUCH_HOLD_MS = 350;
  const TOUCH_SLOP_PX = 10;
  let touchHold: { pointerId: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
  let touchEditActive = false;

  function afterTouchHold(event: PointerEvent, start: () => void) {
    if (event.pointerType !== 'touch') {
      start();
      return;
    }
    cancelTouchHold();
    touchHold = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      timer: setTimeout(() => {
        touchHold = null;
        touchEditActive = true;
        navigator.vibrate?.(8);
        start();
      }, TOUCH_HOLD_MS),
    };
  }

  function cancelTouchHold() {
    if (touchHold) clearTimeout(touchHold.timer);
    touchHold = null;
  }

  function handleTouchHoldMove(event: PointerEvent) {
    if (!touchHold || event.pointerId !== touchHold.pointerId) return;
    if (Math.hypot(event.clientX - touchHold.x, event.clientY - touchHold.y) > TOUCH_SLOP_PX) cancelTouchHold();
  }

  function endTouchHold() {
    cancelTouchHold();
    touchEditActive = false;
  }

  $: readerPageCount = pdfFile && pdfInstance ? pdfPageCount : 0;
  $: readerPages = Array.from({ length: readerPageCount }, (_, index) => index + 1);
  $: readerRenderKey = `${previewScale}|${previewWrapWidth}|${previewWrapHeight}`;

  $: if (pdfInstance !== pageSizeInstance) {
    pageSizeInstance = pdfInstance;
    pageSizes.clear();
    pageFromScroll = 0;
    readerAnchor = null;
    if (pdfInstance) void loadFirstPageSize(pdfInstance);
  }

  onDestroy(() => {
    if (pageSizeBumpFrame) cancelAnimationFrame(pageSizeBumpFrame);
    if (anchorFrame) cancelAnimationFrame(anchorFrame);
    clearTimeout(redrawTimer);
    cancelTouchHold();
  });

  async function loadFirstPageSize(instance: any) {
    try {
      const page = await instance.getPage(1);
      if (instance !== pdfInstance) return;
      const viewport = page.getViewport({ scale: 1 });
      defaultPageSize = { width: viewport.width, height: viewport.height };
      bumpPageSizes();
    } catch {
      // Keep the A4 guess; slots correct themselves as pages are drawn.
    }
  }

  function bumpPageSizes() {
    if (pageSizeBumpFrame) return;
    pageSizeBumpFrame = requestAnimationFrame(() => {
      pageSizeBumpFrame = 0;
      pageSizeVersion += 1;
    });
  }

  function getSlotSize(pageNumber: number, ..._deps: unknown[]) {
    const size = pageSizes.get(pageNumber) ?? defaultPageSize;
    const displayScale = previewScale * getFitScale(size, previewWrapWidth, previewWrapHeight, 0.1);
    return {
      width: Math.max(1, Math.floor(size.width * displayScale)),
      height: Math.max(1, Math.floor(size.height * displayScale)),
    };
  }

  function releaseCanvas(canvas: HTMLCanvasElement) {
    clearTimeout(settleTimers.get(canvas));
    settleTimers.delete(canvas);
    renderControllers.get(canvas)?.abort();
    renderControllers.delete(canvas);
    visibleCanvases.delete(canvas);
    canvas.width = 1;
    canvas.height = 1;
    delete canvas.dataset.renderKey;
  }

  async function renderPageCanvas(canvas: HTMLCanvasElement) {
    const pageNumber = Number(canvas.dataset.pageNumber);
    const instance = pdfInstance;
    if (!instance || !visibleCanvases.has(canvas) || pageNumber <= 0) return;
    renderControllers.get(canvas)?.abort();
    const controller = new AbortController();
    renderControllers.set(canvas, controller);

    try {
      const page = await instance.getPage(pageNumber);
      if (controller.signal.aborted) return;
      const viewport = page.getViewport({ scale: 1 });
      const known = pageSizes.get(pageNumber);
      if (!known || Math.abs(known.width - viewport.width) > 0.5 || Math.abs(known.height - viewport.height) > 0.5) {
        pageSizes.set(pageNumber, { width: viewport.width, height: viewport.height });
        bumpPageSizes();
      }

      // Same key and scale as the editable canvas, so the two share one rendered bitmap.
      const renderScale = previewScale * getFitScale(viewport, previewWrapWidth, previewWrapHeight, 0.1)
        * Math.min(window.devicePixelRatio || 1, 2);
      const renderKey = renderQueue.getCacheKey(`orig-${pageNumber}`, instance, renderScale);
      if (canvas.dataset.renderKey === renderKey) return;
      const onScreen = previewScrollContainer ? isInView(previewScrollContainer, canvas) : false;
      const priority = pageNumber === Number(selectedPageNumber) ? 0 : onScreen ? 1 : 3;
      const bitmap = await renderQueue.enqueue(`orig-${pageNumber}`, instance, pageNumber, priority, {
        scale: renderScale,
        signal: controller.signal,
      });
      if (controller.signal.aborted || instance !== pdfInstance || !visibleCanvases.has(canvas) || !canvas.isConnected) return;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) return;
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      context.drawImage(bitmap, 0, 0);
      canvas.dataset.renderKey = renderKey;
    } catch (error) {
      if (!isRenderCancelled(error)) console.error('OCR page render error:', error);
    }
  }

  function pageCanvas(canvas: HTMLCanvasElement, pageNumber: number) {
    canvas.dataset.pageNumber = String(pageNumber);
    canvas.width = 1;
    canvas.height = 1;
    if (readerObserver) readerObserver.observe(canvas);
    else canvasesToObserve.add(canvas);

    return {
      destroy() {
        readerObserver?.unobserve(canvas);
        canvasesToObserve.delete(canvas);
        releaseCanvas(canvas);
      },
    };
  }

  function handleUserScroll() {
    if (!previewScrollContainer) return;
    const page = findMostVisiblePage(previewScrollContainer);
    if (page > 0 && page !== Number(selectedPageNumber)) {
      pageFromScroll = page;
      selectPreviewPage(page);
    }
  }

  function readerViewport(node: HTMLDivElement) {
    previewScrollContainer = node;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const canvas = entry.target as HTMLCanvasElement;
        if (entry.isIntersecting) {
          visibleCanvases.add(canvas);
          clearTimeout(settleTimers.get(canvas));
          settleTimers.set(canvas, setTimeout(() => {
            settleTimers.delete(canvas);
            void renderPageCanvas(canvas);
          }, SETTLE_MS));
        } else {
          releaseCanvas(canvas);
        }
      }
    }, { root: node, rootMargin: '100% 0px' });
    readerObserver = observer;
    for (const canvas of canvasesToObserve) observer.observe(canvas);
    canvasesToObserve.clear();

    const stopTracking = trackUserScroll(node, handleUserScroll);
    const stopPinch = trackPinchZoom(node, {
      getScale: () => previewScale,
      setScale: async (next) => {
        pinchAnchorUntil = performance.now() + 300;
        previewScale = next;
        await tick();
      },
      min: PREVIEW_MIN_SCALE,
      max: PREVIEW_MAX_SCALE,
    });
    // Once a touch hold has started a box edit, the finger moves the box instead of the page.
    const holdScroll = (event: TouchEvent) => {
      if (touchEditActive && event.cancelable) event.preventDefault();
    };
    node.addEventListener('touchmove', holdScroll, { passive: false });
    const rememberPlace = () => {
      if (anchorFrame) return;
      anchorFrame = requestAnimationFrame(() => {
        anchorFrame = 0;
        const page = findMostVisiblePage(node);
        if (page > 0) readerAnchor = captureReaderAnchor(node, page);
      });
    };
    node.addEventListener('scroll', rememberPlace, { passive: true });

    return {
      destroy() {
        stopTracking();
        stopPinch();
        node.removeEventListener('touchmove', holdScroll);
        node.removeEventListener('scroll', rememberPlace);
        observer.disconnect();
        if (readerObserver === observer) readerObserver = null;
        if (previewScrollContainer === node) previewScrollContainer = null;
        for (const canvas of visibleCanvases) releaseCanvas(canvas);
      },
    };
  }

  // Keep the place on the page when zoom, panel size or page sizes change.
  $: if (previewScrollContainer) {
    readerRenderKey;
    pageSizeVersion;
    readerPageCount;
    void keepReaderPlace();
  }

  async function keepReaderPlace() {
    const anchor = readerAnchor;
    await tick();
    // A pinch keeps the point under the fingers in place itself.
    if (performance.now() < pinchAnchorUntil) return;
    if (previewScrollContainer && anchor) restoreReaderAnchor(previewScrollContainer, anchor);
  }

  // Redraw on zoom or resize once it settles; meanwhile the pictures are stretched to the new size.
  $: {
    readerRenderKey;
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
      for (const canvas of visibleCanvases) void renderPageCanvas(canvas);
    }, 120);
  }

  // Scroll to the page when it is chosen elsewhere: page box, result list, keys.
  $: if (previewScrollContainer && readerPageCount && selectedPageNumber) followSelectedPage(Number(selectedPageNumber));

  function followSelectedPage(page: number) {
    if (page === pageFromScroll) return;
    pageFromScroll = page;
    void tick().then(() => {
      if (!previewScrollContainer) return;
      scrollReaderToPage(previewScrollContainer, page);
      readerAnchor = captureReaderAnchor(previewScrollContainer, page);
    });
  }

  function handlePreviewPageInput(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const nextPage = parseInt(input.value, 10);
    if (!Number.isNaN(nextPage) && nextPage >= 1 && nextPage <= Math.max(1, pdfPageCount)) {
      selectedPageNumber = nextPage;
      selectedLineIndex = 0;
    } else {
      input.value = String(selectedPageNumber);
    }
  }

  function openFilePicker() {
    fileInput?.click();
  }

  function handleDropzoneKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openFilePicker();
    }
  }

  function blurFocusedField(event: PointerEvent) {
    const activeElement = document.activeElement;
    if (!(activeElement instanceof HTMLElement)) return;
    if (activeElement === document.body || activeElement === document.documentElement) return;

    const target = event.target;
    if (target instanceof Node && activeElement.contains(target)) return;

    if (
      target instanceof HTMLElement
      && target.closest('input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }

    activeElement.blur();
  }
</script>

<svelte:window
  on:pointermove={handleTouchHoldMove}
  on:pointerup={endTouchHold}
  on:pointercancel={endTouchHold}
/>

<main class="flex flex-col w-full lg:w-[70%] min-w-0 h-fit lg:sticky lg:top-5 lg:self-start">
  <div
    class="relative h-fit pb-4 min-h-[85vh] border-black border-2 rounded-lg bg-white shadow-[2px_2px_0px_var(--hard-shadow-color)]"
    role="region"
    aria-label={$t('ocr_lab.pdf_preview_title')}
    on:dragenter={handlePreviewDragEnter}
    on:dragover={handlePreviewDragOver}
    on:dragleave={handlePreviewDragLeave}
    on:drop={handleDrop}
    on:pointerdown|capture={blurFocusedField}
  >
    <input bind:this={fileInput} type="file" accept="application/pdf" class="hidden" on:change={handleFileChange} />

    {#if pdfFile}
      <div class="relative z-10 h-full flex flex-col">
        <div class="h-[85vh] rounded-lg relative w-full bg-white">
          <div class="flex flex-col h-full absolute w-full inset-0 z-10 bg-white rounded-md">
            <div class="flex items-center flex-col justify-start w-full px-2 md:px-4 py-2 bg-white border-b-2 border-black rounded-t-md overflow-x-auto">
              <div class="flex z-10 items-center justify-between w-full">
                <div class="w-[70%] text-gray-600 font-serif flex gap-1 sm:gap-2 items-center text-sm md:text-base">
                  <span class="truncate">{pdfFile.name}</span>
                  <span class="text-gray-300">|</span>
                  <div class="flex items-center gap-1 flex-nowrap">
                    <input
                      type="number"
                      min="1"
                      max={Math.max(1, pdfPageCount)}
                      value={selectedPageNumber}
                      on:change={handlePreviewPageInput}
                      class="w-15 text-center border-b border-gray-300 focus:border-black outline-none bg-transparent p-0 text-gray-800"
                    />
                    <span class="min-w-12">/ {pdfPageCount || 0}</span>
                  </div>
                </div>

                <div class="flex items-center gap-1 w-[30%] flex-[0]">
                  <button on:click={zoomPreviewOut} class="p-1 md:p-2 rounded-lg hover:bg-gray-100 text-gray-600" title={$t('tooltip.zoom_out')}>
                    <ZoomOut size={20} />
                  </button>
                  <span class="min-w-[30px] text-center text-gray-600 text-sm md:text-base md:min-w-[40px]">
                    {Math.round(previewScale * 100)}%
                  </span>
                  <button on:click={zoomPreviewIn} class="p-1 md:p-2 rounded-lg hover:bg-gray-100 text-gray-600" title={$t('tooltip.zoom_in')}>
                    <ZoomIn size={20} />
                  </button>
                  <button on:click={resetPreviewZoom} class="p-1 md:p-2 rounded-lg hover:bg-gray-100 text-gray-600" title={$t('tooltip.reset')}>
                    <RotateCw size={20} />
                  </button>
                </div>
              </div>
            </div>

            <div
              class="relative flex-1 overflow-hidden bg-gray-50 single-view-container"
              bind:clientWidth={previewWrapWidth}
              bind:clientHeight={previewWrapHeight}
            >
              <div
                class="w-full h-full overflow-auto outline-none"
                tabindex="-1"
                use:readerViewport
              >
                <div class="flex min-w-max flex-col items-center gap-4 p-4">
                  {#each readerPages as pageNumber (pageNumber)}
                    {@const slot = getSlotSize(pageNumber, pageSizeVersion, previewScale, previewWrapWidth, previewWrapHeight, defaultPageSize)}
                    {@const isSelectedPage = pageNumber === Number(selectedPageNumber)}
                    <div
                      data-reader-page={pageNumber}
                      class="relative shrink-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.12)] {isSelectedPage ? '' : 'cursor-pointer'}"
                      style:width={`${slot.width}px`}
                      style:height={`${slot.height}px`}
                      role="presentation"
                      on:click={() => {
                        if (!isSelectedPage) {
                          pageFromScroll = pageNumber;
                          selectPreviewPage(pageNumber);
                        }
                      }}
                    >
                      <canvas class="pointer-events-none absolute inset-0 block h-full w-full" use:pageCanvas={pageNumber}></canvas>

                      {#if isSelectedPage}
                        <div class="absolute inset-0">
                            <canvas
                              bind:this={previewCanvas}
                              class="block cursor-crosshair !h-full !w-full"
                              on:pointerdown={(event) => afterTouchHold(event, () => startNewSelection(event))}
                              on:pointermove={handlePreviewPointerMove}
                              on:pointerup={finishBBoxDrag}
                              on:pointercancel={finishBBoxDrag}
                            ></canvas>

                            {#if selectedLines.length && previewCanvas && previewRenderedKey === previewRenderKey}
                              <div class="absolute inset-0 pointer-events-none">
                                {#each selectedLines as line, lineIndex}
                                  {@const overlayRect = getOverlayRect(line)}
                                  {#if overlayRect}
                                    <button
                                      type="button"
                                      class="group absolute pointer-events-auto cursor-move border-2 transition-colors {lineIndex === selectedLineIndex ? 'border-yellow-500 bg-yellow-300/35' : 'border-sky-400 bg-sky-200/20 hover:bg-sky-200/30'}"
                                      style:left={`${overlayRect.left}px`}
                                      style:top={`${overlayRect.top}px`}
                                      style:width={`${Math.max(4, overlayRect.width)}px`}
                                      style:height={`${Math.max(4, overlayRect.height)}px`}
                                      title={line.text}
                                      on:click={() => selectLine(Number(selectedPageNumber), lineIndex)}
                                      on:dblclick|stopPropagation|preventDefault={() => startPreviewTextEdit(lineIndex)}
                                      on:pointerdown={(event) => {
                                        selectLine(Number(selectedPageNumber), lineIndex, { locatePreview: false });
                                        afterTouchHold(event, () => startBBoxDrag(event, 'move', line, lineIndex));
                                      }}
                                    >
                                      {#if lineIndex === selectedLineIndex}
                                        {#each resizeHandles as handle}
                                          <span
                                            class="absolute w-3 h-3 bg-white border-2 border-yellow-600 rounded-full opacity-0 transition-opacity group-hover:opacity-100 group-focus:opacity-100 {handle[1]}"
                                            on:pointerdown|stopPropagation={(event) => afterTouchHold(event, () => startBBoxDrag(event, handle[0], line, lineIndex))}
                                          ></span>
                                        {/each}
                                      {/if}
                                    </button>
                                    {#if previewEditingLineIndex === lineIndex && Number(previewEditingPageNumber) === Number(selectedPageNumber)}
                                      <textarea
                                        bind:this={previewEditingTextarea}
                                        bind:value={previewEditingText}
                                        rows="1"
                                        class="ocr-text-field absolute z-30 pointer-events-auto resize-none bg-yellow-50/95 px-2 py-1 text-xs leading-snug text-gray-900"
                                        style:left={`${overlayRect.left}px`}
                                        style:top={`${overlayRect.top}px`}
                                        style:width={`${Math.max(140, overlayRect.width)}px`}
                                        style:min-height={`${Math.max(34, overlayRect.height)}px`}
                                        spellcheck="false"
                                        on:dblclick|stopPropagation
                                        on:pointerdown|stopPropagation
                                        on:keydown={(event) => {
                                          if (event.key === 'Enter' && !event.shiftKey) {
                                            event.preventDefault();
                                            commitPreviewTextEdit();
                                          }
                                          if (event.key === 'Escape') {
                                            event.preventDefault();
                                            cancelPreviewTextEdit();
                                          }
                                        }}
                                        on:blur={commitPreviewTextEdit}
                                      ></textarea>
                                    {/if}
                                  {/if}
                                {/each}
                              </div>
                            {/if}

                            {#if newSelectionState && previewRenderedKey === previewRenderKey}
                              {@const newSelectionBBox = getNewSelectionBBox()}
                              {@const newSelectionRect = newSelectionBBox ? imageBBoxToOverlayRect(newSelectionBBox) : null}
                              {#if newSelectionRect}
                                <div
                                  class="absolute pointer-events-none border-2 border-dashed border-emerald-700 bg-emerald-300/20"
                                  style:left={`${newSelectionRect.left}px`}
                                  style:top={`${newSelectionRect.top}px`}
                                  style:width={`${Math.max(4, newSelectionRect.width)}px`}
                                  style:height={`${Math.max(4, newSelectionRect.height)}px`}
                                ></div>
                              {/if}
                            {/if}
                        </div>
                      {/if}
                    </div>
                  {/each}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="flex flex-col md:flex-row md:justify-end gap-3 md:gap-2 pt-4 relative z-10 mx-3 md:mr-3 md:mx-0">
          <button
            class="btn flex gap-2 items-center justify-center font-bold bg-white text-black border-2 border-black rounded-lg px-4 py-2 shadow-[2px_2px_0px_var(--hard-shadow-color)] hover:shadow-none hover:translate-x-[2px] hover:translate-y-[2px] transition-all disabled:bg-gray-300 disabled:shadow-none disabled:translate-x-0 disabled:translate-y-0 w-full md:w-auto"
            on:click={openFilePicker}
            title="{$t('tooltip.upload_new')} ({modKey} O)"
          >
            <Upload size={16} />
            {$t('btn.upload_new')}
          </button>
          <button
            class="btn flex gap-2 items-center justify-center font-bold bg-green-500 text-black border-2 border-black rounded-lg px-4 py-2 shadow-[2px_2px_0px_var(--hard-shadow-color)] hover:shadow-none hover:translate-x-[2px] hover:translate-y-[2px] transition-all disabled:shadow-none disabled:translate-x-0 disabled:translate-y-0 w-full md:w-auto {(!pdfFile || isFileLoading) ? 'disabled:bg-gray-300 disabled:cursor-not-allowed' : 'disabled:bg-green-500 disabled:cursor-wait'}"
            on:click={generateSearchablePdf}
            disabled={!pdfFile || isFileLoading || isBuilding}
            aria-busy={isBuilding}
            title="{$t('tooltip.export_pdf')} ({modKey} S)"
          >
            {#if isBuilding}
              <Loader2 size={16} class="animate-spin" />
            {:else}
              <Download size={16} />
            {/if}
            {$t('btn.generate_pdf')}
          </button>
        </div>
      </div>
    {:else}
      <div
        class="absolute inset-0"
        role="button"
        tabindex="0"
        on:click={openFilePicker}
        on:keydown={handleDropzoneKeydown}
      >
        <DropzoneView isDragging={isPreviewDragging} hasInstance={false} />
      </div>
    {/if}

    {#if pdfFile && isPreviewDragging}
      <div class="absolute inset-0 z-30">
        <DropzoneView isDragging={true} hasInstance={true} />
      </div>
    {/if}

    {#if isFileLoading}
      <div class="absolute inset-0 z-40 bg-white/80 flex items-center justify-center">
        <div class="animate-spin rounded-full h-12 w-12 border-4 border-black border-t-transparent"></div>
      </div>
    {/if}
  </div>
</main>
