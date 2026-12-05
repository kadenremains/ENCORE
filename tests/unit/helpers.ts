import type { StoredScrobble } from '../../src/lib/types';

/** Unix seconds for a local date and time. */
export const at = (y: number, m: number, d: number, h = 12, min = 0) => Math.floor(new Date(y, m - 1, d, h, min).getTime() / 1000);

/** A play: artist, song, album (and optional extras). */
export const play = (ts: number, ar: string, tr: string, al = '', extra: Partial<StoredScrobble> = {}): StoredScrobble => ({ ts, ar, tr, al, ...extra });
