// Helpers for the vertically scrolling page previews (TOC editor and OCR).
// Every page sits in a slot marked with data-reader-page="<n>" inside one scroll container.

export const READER_PAGE_PADDING = 16;

export type ReaderAnchor = {
  page: number;
  ratio: number;
};

export type PageSize = {
  width: number;
  height: number;
};

export function getFitScale(size: PageSize, containerWidth: number, containerHeight: number, minScale = 0.05) {
  return Math.min(
    Math.max(minScale, (containerWidth - 40) / size.width),
    Math.max(minScale, (containerHeight - 40) / size.height),
  );
}

function getSlots(scroller: HTMLElement) {
  return scroller.querySelectorAll<HTMLElement>('[data-reader-page]');
}

function getSlot(scroller: HTMLElement, page: number) {
  return scroller.querySelector<HTMLElement>(`[data-reader-page="${page}"]`);
}

function getSlotTop(scroller: HTMLElement, slot: HTMLElement) {
  return scroller.scrollTop + slot.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

function getSlotPage(slot: HTMLElement) {
  return Number(slot.dataset.readerPage) || 0;
}

/** First slot index whose bottom edge is below the top of the view (slots are in page order). */
function findFirstSlotInView(scroller: HTMLElement, slots: NodeListOf<HTMLElement>) {
  const viewTop = scroller.getBoundingClientRect().top;
  let low = 0;
  let high = slots.length - 1;
  let found = slots.length;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (slots[mid].getBoundingClientRect().bottom > viewTop) {
      found = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return found;
}

/** The page that takes up the most of the visible area. */
export function findMostVisiblePage(scroller: HTMLElement): number {
  const slots = getSlots(scroller);
  if (!slots.length) return 0;

  const viewRect = scroller.getBoundingClientRect();
  let bestPage = 0;
  let bestVisible = -1;
  for (let index = findFirstSlotInView(scroller, slots); index < slots.length; index += 1) {
    const rect = slots[index].getBoundingClientRect();
    if (rect.top >= viewRect.bottom) break;
    const visible = Math.min(rect.bottom, viewRect.bottom) - Math.max(rect.top, viewRect.top);
    if (visible > bestVisible + 1) {
      bestVisible = visible;
      bestPage = getSlotPage(slots[index]);
    }
  }
  return bestPage;
}

export function captureReaderAnchor(scroller: HTMLElement, page: number): ReaderAnchor | null {
  const slot = getSlot(scroller, page);
  if (!slot || !slot.offsetHeight) return null;
  return {
    page,
    ratio: (scroller.scrollTop - getSlotTop(scroller, slot)) / slot.offsetHeight,
  };
}

export function restoreReaderAnchor(scroller: HTMLElement, anchor: ReaderAnchor) {
  const slot = getSlot(scroller, anchor.page);
  if (!slot) return;
  scroller.scrollTop = getSlotTop(scroller, slot) + anchor.ratio * slot.offsetHeight;
}

export function scrollReaderToPage(scroller: HTMLElement, page: number) {
  const slot = getSlot(scroller, page);
  if (!slot) return;
  scroller.scrollTop = Math.max(0, getSlotTop(scroller, slot) - READER_PAGE_PADDING);
}

/**
 * Calls onUserScroll for scrolling the person does (wheel, touch, keys, scrollbar), and not for
 * scrolling the page does itself (jumping to a page, keeping the place after a zoom).
 */
export function trackUserScroll(scroller: HTMLElement, onUserScroll: () => void) {
  let activeUntil = 0;
  let frame = 0;
  let scrollbarHeld = false;

  const mark = () => {
    activeUntil = performance.now() + 300;
  };
  const markKey = (event: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) mark();
  };
  const markScrollbar = (event: PointerEvent) => {
    if (event.target === scroller) {
      scrollbarHeld = true;
      mark();
    }
  };
  const releaseScrollbar = () => {
    scrollbarHeld = false;
  };
  const handleScroll = () => {
    const now = performance.now();
    if (!scrollbarHeld && now > activeUntil) return;
    activeUntil = now + 300;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      onUserScroll();
    });
  };

  scroller.addEventListener('wheel', mark, { passive: true });
  scroller.addEventListener('touchstart', mark, { passive: true });
  scroller.addEventListener('touchmove', mark, { passive: true });
  scroller.addEventListener('keydown', markKey);
  scroller.addEventListener('pointerdown', markScrollbar);
  window.addEventListener('pointerup', releaseScrollbar);
  scroller.addEventListener('scroll', handleScroll, { passive: true });

  return () => {
    if (frame) cancelAnimationFrame(frame);
    scroller.removeEventListener('wheel', mark);
    scroller.removeEventListener('touchstart', mark);
    scroller.removeEventListener('touchmove', mark);
    scroller.removeEventListener('keydown', markKey);
    scroller.removeEventListener('pointerdown', markScrollbar);
    window.removeEventListener('pointerup', releaseScrollbar);
    scroller.removeEventListener('scroll', handleScroll);
  };
}
