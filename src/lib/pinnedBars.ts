/**
 * Keeps the bars pinned to the screen (the top bar, the bottom tabs, pop-ups) where they belong on
 * an iPhone. While the keyboard is up, iOS slides the page behind it. Sometimes it doesn't slide it
 * back once the keyboard is gone, and everything pinned then sits a keyboard's height too high: the
 * tabs in the middle of the screen, the top bar off it.
 */

/**
 * How far the screen is still slid down the page (0: it isn't). What's visible can never reach past
 * the bottom of the page's own viewport, so when it says it does, iOS left the offset behind. With
 * the keyboard up, or zoomed in, it's smaller and fits: that's a real offset, and left alone.
 */
export function stuckBy(vv: Pick<VisualViewport, 'offsetTop' | 'height' | 'scale'>, pageHeight: number): number {
  if (Math.abs(vv.scale - 1) > 0.01 || vv.offsetTop < 1) return 0;
  return vv.offsetTop + vv.height > pageHeight + 1 ? Math.round(vv.offsetTop) : 0;
}

const typesIn = (el: Element | null) => !!el && (el.matches('textarea, select, [contenteditable="true"]') || (el.matches('input') && !/^(checkbox|radio|range|color|button|submit|file)$/.test((el as HTMLInputElement).type)));

/** After the last scroll or keyboard movement: moving the page sooner would cut a scroll short. */
const SETTLE_MS = 250;

export function installPinnedBars() {
  const vv = typeof window === 'undefined' ? null : window.visualViewport;
  if (!vv || !matchMedia('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nudge = false; // the keyboard just closed, or it's stuck: worth moving the page for
  let nudged = false; // tried already, and it's still stuck

  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(check, SETTLE_MS);
  };
  const check = () => {
    if (typesIn(document.activeElement)) return;
    let by = stuckBy(vv, root.clientHeight);
    if (by && !nudged) nudge = nudged = true;
    if (nudge) {
      nudge = false;
      // moving the page a pixel and back usually makes iOS line it up again
      const y = window.scrollY;
      window.scrollTo(0, y > 0 ? y - 1 : 1);
      window.scrollTo(0, y);
      by = stuckBy(vv, root.clientHeight);
    }
    if (!by) nudged = false;
    // still off: the bars move by as much (see --stuck in index.css)
    if (by) root.style.setProperty('--stuck', `${by}px`);
    else root.style.removeProperty('--stuck');
  };

  vv.addEventListener('resize', settle);
  vv.addEventListener('scroll', settle);
  window.addEventListener('scroll', settle, { passive: true });
  document.addEventListener('focusout', (e) => {
    if (!typesIn(e.target as Element)) return;
    nudge = true;
    settle();
  });
  // changing page with the keyboard up takes away the field it belongs to: close it first
  window.addEventListener('hashchange', () => {
    const el = document.activeElement;
    if (typesIn(el)) (el as HTMLElement).blur();
    settle();
  });
}
