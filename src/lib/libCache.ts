import { db } from './db';
import { freshVersion, type Library } from './library';
import { buildId } from './updates';

/**
 * The finished library from last time, so the app opens on it straight away instead of rebuilding
 * it from every scrobble first (tidying, rules, merges, counting: most of the start-up time).
 *
 * It's never trusted on its own: right after the app is on screen the library is rebuilt from the
 * history as usual, and if anything differs (new scrobbles, a rule changed on another device, ...)
 * the rebuilt one replaces it. Kept next to the history in this browser's database, so it goes
 * wherever the history goes (another account or the demo clears both).
 */

const KEY = 'libCache';
/** bump when what a Library holds changes shape (a new build also starts over: see `build`) */
const FORMAT = 1;

interface Snapshot {
  format: number;
  build: string;
  /** whose history (lowercase Last.fm name, or 'demo') */
  who: string;
  digest: string;
  lib: Library;
}

/** A fingerprint of everything a library shows: two libraries with the same digest look the same everywhere. */
export function libDigest(lib: Library): string {
  // two independent 32-bit hashes over the per-play columns, then over the names and the rest
  let a = 0x811c9dc5;
  let b = 5381;
  const int = (x: number) => {
    a = Math.imul(a ^ x, 16777619);
    b = (Math.imul(b, 33) + x) | 0;
  };
  const str = (s: string) => {
    for (let i = 0; i < s.length; i++) int(s.charCodeAt(i));
  };
  int(lib.n);
  for (let i = 0; i < lib.n; i++) {
    int(lib.ts[i]);
    int(lib.day[i]);
    int(lib.hour[i]);
    int(lib.artist[i]);
    int(lib.track[i]);
    int(lib.album[i]);
    int(lib.src[i]);
  }
  str(
    JSON.stringify([
      lib.artists,
      lib.tracks,
      lib.albums,
      lib.singles,
      lib.singleCandidates,
      lib.batches ?? null,
      lib.garbled ?? null,
      lib.orig ? [...lib.orig] : null,
      lib.imported,
      lib.leftOut ?? 0,
      [...lib.firstSeen.artist],
      [...lib.firstSeen.track],
      [...lib.firstSeen.album],
    ]),
  );
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/** Last session's library for `who`, if there is one from this version of the app. */
export async function readLibCache(who: string): Promise<{ lib: Library; digest: string } | null> {
  try {
    const row = await db.meta.get(KEY);
    const s = row?.value as Snapshot | undefined;
    if (!s || s.format !== FORMAT || s.build !== buildId() || s.who !== who.toLowerCase() || !s.lib?.n) return null;
    s.lib.version = freshVersion(); // a new library as far as every cache is concerned
    return { lib: s.lib, digest: s.digest };
  } catch (e) {
    console.warn('reading the saved library failed', e);
    return null;
  }
}

let saved = '';
let pending: { lib: Library; who: string } | null = null;

/** Keep `lib` for the next start, once the browser is idle (only the newest one, and only if it changed). */
export function saveLibCacheLater(lib: Library, who: string, digest?: string) {
  if (digest) saved = digest; // what's saved already (the copy the app opened on)
  const first = !pending;
  pending = { lib, who: who.toLowerCase() };
  if (!first) return;
  whenIdle(async () => {
    const p = pending;
    pending = null;
    if (!p) return;
    try {
      const d = libDigest(p.lib);
      if (d === saved) return;
      const value: Snapshot = { format: FORMAT, build: buildId(), who: p.who, digest: d, lib: p.lib };
      await db.meta.put({ key: KEY, value });
      saved = d;
    } catch (e) {
      // full storage and the like: the app just builds the library at start, as before
      console.warn('saving the library for next time failed', e);
    }
  });
}

export function whenIdle(fn: () => void, timeout = 2000) {
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(fn, { timeout });
  else setTimeout(fn, 300);
}
