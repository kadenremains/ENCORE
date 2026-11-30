import type { Library } from './library';
import { norm, type Fix } from './mismatches';

/**
 * Merging an artist into another name from the artist's own settings ("Lucky" → "Lucki"): Encore
 * counts the plays under the other name, the same way a Clean up merge does (so it syncs, shows in
 * Clean up's list of merges, and can be undone). Last.fm itself is unchanged.
 */

/** Where an artist's plays end up, following merges (A → B, then B → C) by lowercase name. */
export function finalArtist(fixes: Fix[] | undefined, key: string): string {
  const to = new Map((fixes ?? []).filter((f) => f.k === 'artist').map((f) => [f.from, f.to.toLowerCase()]));
  let at = key;
  for (let i = 0; i < 8 && to.has(at) && to.get(at) !== at; i++) at = to.get(at)!;
  return at;
}

/** Merges (by their group id) whose plays end up with this artist: direct ones, and ones through a chain. */
export function mergedInto(fixes: Fix[] | undefined, key: string): Fix[] {
  return (fixes ?? []).filter((f) => f.k === 'artist' && f.from !== key && finalArtist(fixes, f.from) === key);
}

/** This artist's own merge into another name, if there is one. */
export const mergedAway = (fixes: Fix[] | undefined, key: string) => (fixes ?? []).find((f) => f.k === 'artist' && f.from === key);

/** Why merging `from` into `to` can't be done ('' when it can). */
export function mergeProblem(fixes: Fix[] | undefined, fromName: string, toName: string): string {
  const to = toName.trim();
  if (!to) return 'Type the name to merge into.';
  if (to.length > 300) return 'That name is too long.';
  const from = fromName.toLowerCase();
  if (to.toLowerCase() === from) return `That's ${fromName}'s own name.`;
  if (finalArtist(fixes, to.toLowerCase()) === from) return `${to} is already merged into ${fromName}. Undo that first (below), then merge this way round.`;
  return '';
}

/** The merge itself, as a Clean up-style merge (its own group, so it can be undone on its own). */
export const artistMergeFix = (fromName: string, toName: string): Fix => ({
  k: 'artist',
  from: fromName.toLowerCase(),
  to: toName.trim(),
  g: `artist-names:manual:${fromName.toLowerCase()}`,
  at: Date.now(),
  n: 'merged from the artist’s settings',
  fn: fromName,
});

/** Letters and digits only, for "close enough": "Lucky" / "lucky!" / "Lück y" are the same here. */
const compact = (s: string) => norm(s).replace(/[^\p{L}\p{N}]+/gu, '');

function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1; // already too far apart
    prev = cur;
  }
  return prev[b.length];
}

export interface ArtistMatch {
  name: string;
  plays: number;
}

/**
 * Artists in the library whose names are close to `query` (a typo apart, one inside the other, the
 * same ignoring punctuation and accents), best first. `skip` (lowercase) is left out: the artist
 * whose settings these are.
 */
export function closeArtists(lib: Library, query: string, skip: string, limit = 6): ArtistMatch[] {
  const q = compact(query);
  if (!q) return [];
  const plays = new Map<number, number>();
  for (let i = 0; i < lib.n; i++) plays.set(lib.artist[i], (plays.get(lib.artist[i]) ?? 0) + 1);
  const max = q.length <= 4 ? 1 : q.length <= 9 ? 2 : 3;
  const out: (ArtistMatch & { score: number })[] = [];
  lib.artists.forEach((a, idx) => {
    if (a.name.toLowerCase() === skip) return;
    const c = compact(a.name);
    if (!c) return;
    let score = 0;
    if (c === q) score = 100;
    else if (c.startsWith(q)) score = 80;
    else if (q.length >= 3 && c.includes(q)) score = 60;
    else {
      const d = distance(q, c, max);
      if (d <= max) score = 70 - d * 10;
    }
    if (score) out.push({ name: a.name, plays: plays.get(idx) ?? 0, score });
  });
  return out.sort((x, y) => y.score - x.score || y.plays - x.plays).slice(0, limit).map(({ name, plays }) => ({ name, plays }));
}
