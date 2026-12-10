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

export function isInView(scroller: HTMLElement, element: Element) {
  const view = scroller.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  return rect.bottom > view.top && rect.top < view.bottom && rect.right > view.left && rect.left < view.right;
}

type PointAnchor = { page: number; fx: number; fy: number };

function anchorAtPoint(scroller: HTMLElement, clientX: number, clientY: number): PointAnchor | null {
  let slot = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-reader-page]') ?? null;
  if (!slot || !scroller.contains(slot)) {
    const page = findMostVisiblePage(scroller);
    slot = page ? getSlot(scroller, page) : null;
  }
  if (!slot) return null;
  const rect = slot.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    page: getSlotPage(slot),
    fx: (clientX - rect.left) / rect.width,
    fy: (clientY - rect.top) / rect.height,
  };
}

function restoreAnchorAtPoint(scroller: HTMLElement, anchor: PointAnchor, clientX: number, clientY: number) {
  const slot = getSlot(scroller, anchor.page);
  if (!slot) return;
  const rect = slot.getBoundingClientRect();
  scroller.scrollLeft += rect.left + anchor.fx * rect.width - clientX;
  scroller.scrollTop += rect.top + anchor.fy * rect.height - clientY;
}

export type PinchZoomOptions = {
  getScale: () => number;
  /** Apply the new zoom; resolve once the page has laid out at that zoom. */
  setScale: (scale: number) => Promise<void> | void;
  min: number;
  max: number;
};

/**
 * Pinch to zoom the pages, not the web page: trackpad pinch (ctrl + wheel in Chrome, Edge and
 * Firefox; gesture events in Safari) and two-finger pinch on touch screens. The point between the
 * fingers stays put while zooming.
 */
export function trackPinchZoom(scroller: HTMLElement, options: PinchZoomOptions) {
  let gestureStartScale = 1;
  let touchStart: { distance: number; scale: number } | null = null;
  let pending: { x: number; y: number; scale: number } | null = null;
  let running = false;

  const clamp = (value: number) => Math.min(options.max, Math.max(options.min, value));

  // Coalesce bursts of events: apply the latest target once the previous layout is done.
  const zoomTo = (clientX: number, clientY: number, scale: number) => {
    pending = { x: clientX, y: clientY, scale: clamp(scale) };
    if (!running) void flush();
  };

  const flush = async () => {
    running = true;
    while (pending) {
      const { x, y, scale } = pending;
      pending = null;
      if (Math.abs(scale - options.getScale()) < 0.001) continue;
      const anchor = anchorAtPoint(scroller, x, y);
      await options.setScale(scale);
      if (anchor) restoreAnchorAtPoint(scroller, anchor, x, y);
    }
    running = false;
  };

  const handleWheel = (event: WheelEvent) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const delta = Math.max(-40, Math.min(40, event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY));
    const base = pending?.scale ?? options.getScale();
    zoomTo(event.clientX, event.clientY, base * Math.exp(-delta * 0.01));
  };

  // Safari's trackpad pinch.
  const handleGestureStart = (event: Event) => {
    event.preventDefault();
    gestureStartScale = options.getScale();
  };
  const handleGestureChange = (event: Event) => {
    event.preventDefault();
    const gesture = event as Event & { scale: number; clientX: number; clientY: number };
    zoomTo(gesture.clientX, gesture.clientY, gestureStartScale * gesture.scale);
  };

  const touchDistance = (touches: TouchList) =>
    Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

  const handleTouchStart = (event: TouchEvent) => {
    if (event.touches.length === 2) {
      touchStart = { distance: touchDistance(event.touches), scale: options.getScale() };
    }
  };
  const handleTouchMove = (event: TouchEvent) => {
    if (!touchStart || event.touches.length !== 2) return;
    event.preventDefault();
    const distance = touchDistance(event.touches);
    if (!touchStart.distance) return;
    const x = (event.touches[0].clientX + event.touches[1].clientX) / 2;
    const y = (event.touches[0].clientY + event.touches[1].clientY) / 2;
    zoomTo(x, y, touchStart.scale * (distance / touchStart.distance));
  };
  const handleTouchEnd = (event: TouchEvent) => {
    if (event.touches.length < 2) touchStart = null;
  };

  // One finger still scrolls; two-finger pinch inside the pages is ours, not the browser's.
  const previousTouchAction = scroller.style.touchAction;
  scroller.style.touchAction = 'pan-x pan-y';

  scroller.addEventListener('wheel', handleWheel, { passive: false });
  scroller.addEventListener('gesturestart', handleGestureStart);
  scroller.addEventListener('gesturechange', handleGestureChange);
  scroller.addEventListener('touchstart', handleTouchStart, { passive: true });
  scroller.addEventListener('touchmove', handleTouchMove, { passive: false });
  scroller.addEventListener('touchend', handleTouchEnd, { passive: true });
  scroller.addEventListener('touchcancel', handleTouchEnd, { passive: true });

  return () => {
    scroller.style.touchAction = previousTouchAction;
    scroller.removeEventListener('wheel', handleWheel);
    scroller.removeEventListener('gesturestart', handleGestureStart);
    scroller.removeEventListener('gesturechange', handleGestureChange);
    scroller.removeEventListener('touchstart', handleTouchStart);
    scroller.removeEventListener('touchmove', handleTouchMove);
    scroller.removeEventListener('touchend', handleTouchEnd);
    scroller.removeEventListener('touchcancel', handleTouchEnd);
  };
}
