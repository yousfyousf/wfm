/**
 * Scroll smoothness guard (v2.0.36).
 *
 * The heavy cost while scrolling is repainting backdrop-blur glass over the
 * ambient gradient. While the user is actively scrolling we tag <html>
 * with `.is-scrolling`; CSS then drops backdrop filters and pauses
 * decorative animation/transition work until ~140ms after scrolling stops,
 * so frames go to moving content instead of re-blurring it. The listener
 * is passive and rAF-throttled: it never blocks the scroll itself and does
 * at most one class toggle per frame.
 */

export const SCROLLING_CLASS = 'is-scrolling';
export const SCROLL_IDLE_MS = 140;

export function installScrollPerfGuard(
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
  root: { classList: { add(c: string): void; remove(c: string): void } } =
    document.documentElement
): () => void {
  let rafId = 0;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let scrolling = false;

  const onScroll = () => {
    if (!scrolling) {
      scrolling = true;
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => root.classList.add(SCROLLING_CLASS));
      } else {
        root.classList.add(SCROLLING_CLASS);
      }
    }
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      scrolling = false;
      root.classList.remove(SCROLLING_CLASS);
    }, SCROLL_IDLE_MS);
  };

  target.addEventListener('scroll', onScroll, { passive: true, capture: true });
  target.addEventListener('touchmove', onScroll, { passive: true, capture: true });
  return () => {
    target.removeEventListener('scroll', onScroll, { capture: true });
    target.removeEventListener('touchmove', onScroll, { capture: true });
    if (idleTimer) clearTimeout(idleTimer);
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    root.classList.remove(SCROLLING_CLASS);
  };
}
