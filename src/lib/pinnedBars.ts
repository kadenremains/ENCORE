/**
 * Keeps the bars pinned to the screen (the top bar, the bottom tabs, pop-ups) where they belong on
 * an iPhone. While the keyboard is up, iOS lets the screen slide down the page behind it, and pinned
 * things slide off with the page. Sometimes it goes on as if the keyboard were still there after it
 * has closed: as you scroll, everything pinned then sits anywhere up to a keyboard's height too
 * high, the tabs in the middle of the screen and the top bar off it.
 */

/**
 * How far down the page's own viewport the screen is (what pinned things are off by), when it
 * shouldn't be: that only makes sense while typing, or zoomed in. The visible height is no help: iOS
 * can go on reporting the smaller one it had with the keyboard up.
 */
export function stuckBy(vv: Pick<VisualViewport, 'offsetTop' | 'scale'>, typing: boolean): number {
  return typing || Math.abs(vv.scale - 1) > 0.01 || vv.offsetTop < 1 ? 0 : Math.round(vv.offsetTop);
}

/** Is a field that brings up the keyboard focused? (A menu or a switch stays focused after it's used, without one.) */
const NO_KEYBOARD = /^(checkbox|radio|range|color|button|submit|reset|file|date|month|week|time|datetime-local)$/;
const typesIn = (el: Element | null) => !!el && (el.matches('textarea, [contenteditable="true"]') || (el.matches('input') && !NO_KEYBOARD.test((el as HTMLInputElement).type)));

/** After the last scroll or keyboard movement: moving the page sooner would cut a scroll short. */
const SETTLE_MS = 250;

export function installPinnedBars() {
  const vv = typeof window === 'undefined' ? null : window.visualViewport;
  if (!vv || !matchMedia('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false; // the keyboard just closed
  let nudged = false; // tried already since it got stuck
  let shown = 0;

  const stuck = () => stuckBy(vv, typesIn(document.activeElement));
  // the bars move by as much as they're off (see --stuck in index.css), and along with it as it changes
  const place = () => {
    frame = 0;
    const by = stuck();
    if (by === shown) return;
    shown = by;
    if (by) root.style.setProperty('--stuck', `${by}px`);
    else root.style.removeProperty('--stuck');
  };
  // once it's still: moving the page a pixel and back can make iOS line it up again by itself
  const settled = () => {
    const by = stuck();
    if (!by) nudged = false;
    if (typesIn(document.activeElement) || !(closed || (by && !nudged))) return;
    closed = false;
    nudged = !!by;
    const y = window.scrollY;
    window.scrollTo(0, y > 0 ? y - 1 : 1);
    window.scrollTo(0, y);
    place();
  };
  const moved = () => {
    frame ||= requestAnimationFrame(place);
    clearTimeout(timer);
    timer = setTimeout(settled, SETTLE_MS);
  };

  vv.addEventListener('resize', moved);
  vv.addEventListener('scroll', moved);
  window.addEventListener('scroll', moved, { passive: true });
  document.addEventListener('focusin', moved);
  document.addEventListener('focusout', (e) => {
    if (typesIn(e.target as Element)) closed = true;
    moved();
  });
  // back to the app from another one, where it may have closed the keyboard on its own
  document.addEventListener('visibilitychange', moved);
  // changing page with the keyboard up takes away the field it belongs to: close it first
  window.addEventListener('hashchange', () => {
    const el = document.activeElement;
    if (typesIn(el)) (el as HTMLElement).blur();
    moved();
  });
}
