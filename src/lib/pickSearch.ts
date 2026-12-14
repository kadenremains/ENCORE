import { getStats, type Library } from './library';
import type { EntityKind } from './types';

/* Finding an artist, album or song in your history to pick (award nominees, teams). */

const ALL_TIME = { from: 0, to: Infinity };

export interface Found {
  name: string;
  artist: string;
  plays: number;
  inRange: boolean;
}

/**
 * Artists, albums or songs from your history matching the search (all of them when it's empty),
 * most played in the wrapped's range first, then the ones played only outside it.
 */
export function searchLibrary(lib: Library, kind: EntityKind, q: string, range: { from: number; to: number }, limit = 8): Found[] {
  const needle = q.trim().toLowerCase();
  const inRange = getStats(lib, range).rankMap(kind);
  const allTime = getStats(lib, ALL_TIME).rankMap(kind);
  const list = kind === 'artist' ? lib.artists : kind === 'album' ? lib.albums : lib.tracks;
  const out: (Found & { score: number })[] = [];
  for (let i = 0; i < list.length; i++) {
    const at = allTime.get(i);
    if (!at) continue; // never played (an album artist known only through others' songs)
    const name = list[i].name;
    const artist = kind === 'artist' ? name : lib.artists[(list[i] as unknown as { artist: number }).artist].name;
    if (needle && !name.toLowerCase().includes(needle) && !(kind !== 'artist' && artist.toLowerCase().includes(needle))) continue;
    const r = inRange.get(i);
    // in range first (by its plays there), then everything else by all-time plays
    out.push({ name, artist, plays: r?.count ?? at.count, inRange: !!r, score: r ? 1e9 + r.count : at.count });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit).map(({ score: _score, ...f }) => f);
}
