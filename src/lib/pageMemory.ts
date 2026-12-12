import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';

/**
 * What you'd set up on a page (how many "Show more"s, the sort, a search, how far down you'd
 * scrolled), remembered for that visit only. Each visit to a page is its own entry in the
 * browser's history, and gets its own memory: going back or forward returns to the same entry, so
 * the page comes back as you left it, while opening a page any other way (a link, the menu) is a
 * new entry and starts fresh.
 *
 * The memory is kept in the history entry's id (history.state) and this tab's session storage, so
 * it also survives a reload, and is gone when the tab is closed.
 */

const STORE = 'sw.pageMemory';
const KEEP = 60; // visits remembered; older ones are forgotten first

type Memory = Record<string, unknown>;
let store: { order: string[]; pages: Record<string, Memory> } = { order: [], pages: {} };
try {
  const saved = JSON.parse(sessionStorage.getItem(STORE) || 'null');
  if (saved && Array.isArray(saved.order) && saved.pages && typeof saved.pages === 'object') store = saved;
} catch {
  /* private browsing: this visit only */
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function save(now = false) {
  clearTimeout(saveTimer);
  const write = () => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(store));
    } catch {
      /* full or unavailable: memory lasts until the page is reloaded */
    }
  };
  if (now) write();
  else saveTimer = setTimeout(write, 300);
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** This history entry's id: a new entry (just navigated to) gets one the first time it's asked. */
export function entryId(): string {
  const st = history.state as { sw?: string } | null;
  if (st && typeof st.sw === 'string') return st.sw;
  const id = newId();
  history.replaceState({ ...(st ?? {}), sw: id }, '');
  return id;
}

function page(id = entryId()): Memory {
  let m = store.pages[id];
  if (!m) {
    m = store.pages[id] = {};
    store.order.push(id);
    while (store.order.length > KEEP) delete store.pages[store.order.shift()!];
  }
  return m;
}

/**
 * useState, remembered for this visit to the page: back / forward to it brings the value back;
 * any other way here starts from `initial`. `key` names it on the page (unique among the things a
 * page remembers).
 */
export function useRemembered<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [id] = useState(entryId);
  const [value, setValue] = useState<T>(() => {
    const m = store.pages[id];
    if (m && key in m) return m[key] as T;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (next) =>
      setValue((prev) => {
        const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        page(id)[key] = v;
        save();
        return v;
      }),
    [id, key],
  );
  return [value, set];
}

/* ---------------- scroll position ---------------- */

/**
 * Keep each visit's scroll position, and put it back on back / forward (once the page has drawn
 * tall enough). Other navigation is left to the links (which go to the top).
 */
export function installPageMemory() {
  if (typeof window === 'undefined') return;
  try {
    history.scrollRestoration = 'manual'; // the browser's own attempt fires before the page has drawn
  } catch {
    /* older browsers: theirs, then ours */
  }
  entryId();
  let pending = false;
  const remember = () => {
    pending = false;
    page().__scroll = Math.round(window.scrollY);
    save();
  };
  window.addEventListener('scroll', () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(remember);
  }, { passive: true });
  window.addEventListener('pagehide', () => {
    page().__scroll = Math.round(window.scrollY);
    save(true);
  });
  // putting the scroll back stops the moment you scroll yourself, or go somewhere else
  for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown']) window.addEventListener(ev, () => restoring++, { passive: true });
  window.addEventListener('hashchange', () => {
    restoring++;
    // An entry we've seen before already has its id: that's back / forward, so the scroll comes back.
    // A new one (a link, the menu) arrives without one, and gets its own memory here.
    const st = history.state as { sw?: string } | null;
    if (st && typeof st.sw === 'string') restoreScroll(store.pages[st.sw]?.__scroll as number | undefined);
    else entryId();
  });
  // a reload lands where it was too
  restoreScroll(store.pages[entryId()]?.__scroll as number | undefined);
}

/** Scroll back to `y` as soon as the page is tall enough (lists and pictures arrive over a few frames). */
let restoring = 0;
function restoreScroll(y: number | undefined) {
  if (!y) return;
  const run = ++restoring;
  let tries = 0;
  const step = () => {
    if (run !== restoring) return; // navigated or scrolled since: leave it
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (max >= y - 2 || tries++ > 60) {
      window.scrollTo(0, Math.min(y, Math.max(0, max)));
      // remember it again (the scroll events while it was too short wrote a smaller number)
      page().__scroll = y;
      return;
    }
    window.scrollTo(0, max);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
