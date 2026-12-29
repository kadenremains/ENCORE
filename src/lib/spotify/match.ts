import type { ImportFile } from '../imports';
import type { StoredScrobble } from '../types';
import type { Stream } from './read';

/**
 * Lay a Spotify history next to the Last.fm one: which plays Last.fm never got, and which
 * scrobbles Spotify says were barely played. It only reports; what counts is chosen in Settings.
 */
export interface SpotifyMatch {
  /** the first scrobble (Infinity without any) */
  first: number;
  streams: number;
  /** scrobbles found in the Spotify history */
  paired: number;
  /** plays from before the first scrobble */
  before: StoredScrobble[];
  /** plays after it that Last.fm doesn't have */
  missed: StoredScrobble[];
  /** scrobbles of songs that played for less than half */
  half: StoredScrobble[];
}

/** a scrobble and a stream of the same song this far apart (seconds) can still be the same play */
const REACH = 900;
/** ... but only this close is it sure enough to say a scrobble was barely played */
const SURE = 60;
/** a song started over within this long of its scrobble is the same listen */
const RESTART = 300;

/** A title with only what tells songs apart: no capitals, punctuation, features or version notes. */
export function plainTitle(s: string) {
  const t = s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[([][^)\]]*(?:feat|ft\.|with |prod)[^)\]]*[)\]]/g, '')
    .replace(/\s-\s.*(?:remaster|bonus|single|version|edit).*$/, '')
    .replace(/[^\p{L}\p{N}$]+/gu, '');
  return t || s.trim().toLowerCase();
}

/** Each song's length in seconds, from the times it played to the end (the most usual one). */
function lengths(streams: Stream[]) {
  const by = new Map<string, Map<number, number>>();
  for (const s of streams) {
    if (!s.done || s.ms < 30_000) continue;
    let m = by.get(s.uri);
    if (!m) by.set(s.uri, (m = new Map()));
    const sec = Math.round(s.ms / 1000);
    m.set(sec, (m.get(sec) ?? 0) + 1);
  }
  const out = new Map<string, number>();
  for (const [uri, m] of by) {
    let best = 0;
    let n = 0;
    for (const [sec, c] of m) if (c > n || (c === n && sec > best)) [best, n] = [sec, c];
    out.set(uri, best);
  }
  return out;
}

/** First position in `a` (ascending) with a value >= x. */
function lower(a: { length: number; at: (i: number) => number | undefined }, x: number) {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a.at(m)! < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** `streams` and `scrobbles` oldest first; `scrobbles` exactly as Last.fm has them. */
export function matchSpotify(streams: Stream[], scrobbles: StoredScrobble[]): SpotifyMatch {
  const first = scrobbles.length ? scrobbles[0].ts : Infinity;
  const last = scrobbles.length ? scrobbles[scrobbles.length - 1].ts : Infinity;
  const len = lengths(streams);
  // Last.fm's own rule: half the song, or 4 minutes. A song never played to its end has no known
  // length: a minute and a half is half of most.
  const enough = (s: Stream, ms = s.ms) => {
    const l = len.get(s.uri);
    return ms >= 240_000 || (l !== undefined ? ms >= l * 500 : ms >= 90_000);
  };

  // ---- pair each scrobble with the stream of the same song that started closest to it ----
  const byTitle = new Map<string, number[]>();
  scrobbles.forEach((r, i) => {
    const k = plainTitle(r.tr);
    const a = byTitle.get(k);
    if (a) a.push(i);
    else byTitle.set(k, [i]);
  });
  const titles = new Map<string, number[] | undefined>();
  const cand: { cost: number; s: number; i: number; off: number }[] = [];
  streams.forEach((s, k) => {
    if (s.start < first - REACH || s.start > last + REACH) return;
    if (!titles.has(s.tr)) titles.set(s.tr, byTitle.get(plainTitle(s.tr)));
    const a = titles.get(s.tr);
    if (!a) return;
    let lo = lower({ length: a.length, at: (x) => scrobbles[a[x]].ts }, s.start - REACH);
    const full = enough(s);
    for (; lo < a.length && scrobbles[a[lo]].ts <= s.start + REACH; lo++) {
      const off = Math.abs(scrobbles[a[lo]].ts - s.start);
      // a skipped-past second of a song next to a full play of it isn't the one that scrobbled
      cand.push({ cost: off + (full ? 0 : 30), s: k, i: a[lo], off });
    }
  });
  cand.sort((a, b) => a.cost - b.cost || a.s - b.s || a.i - b.i);
  const scrobbleOf = new Map<number, number>();
  const streamOf = new Map<number, { s: number; off: number }>();
  for (const c of cand) {
    if (scrobbleOf.has(c.s) || streamOf.has(c.i)) continue;
    scrobbleOf.set(c.s, c.i);
    streamOf.set(c.i, { s: c.s, off: c.off });
  }

  // A song started, then started over and heard properly, scrobbles once, at the first start: that
  // scrobble is the proper listen, not the false start (else the listen would look missed, and count twice)
  streams.forEach((s, k) => {
    if (scrobbleOf.has(k) || !enough(s)) return;
    const a = titles.get(s.tr);
    if (!a) return;
    let best: { i: number; off: number } | undefined;
    for (let j = lower({ length: a.length, at: (x) => scrobbles[a[x]].ts }, s.start - RESTART); j < a.length && scrobbles[a[j]].ts <= s.start + RESTART; j++) {
      const now = streamOf.get(a[j]);
      const off = Math.abs(scrobbles[a[j]].ts - s.start);
      if (now && !enough(streams[now.s]) && (!best || off < best.off)) best = { i: a[j], off };
    }
    if (!best) return;
    scrobbleOf.delete(streamOf.get(best.i)!.s);
    scrobbleOf.set(k, best.i);
    streamOf.set(best.i, { s: k, off: best.off });
  });

  // ---- how Last.fm writes each song (so an added play lands on the same song, album and artist) ----
  const spelled = new Map<string, Map<string, { n: number; r: StoredScrobble }>>();
  for (const [k, i] of scrobbleOf) {
    const r = scrobbles[i];
    let m = spelled.get(streams[k].uri);
    if (!m) spelled.set(streams[k].uri, (m = new Map()));
    const id = `${r.ar}\u0000${r.tr}\u0000${r.al}`;
    const e = m.get(id);
    if (e) e.n++;
    else m.set(id, { n: 1, r });
  }
  const names = new Map<string, Omit<StoredScrobble, 'ts'>>();
  const named = (s: Stream): StoredScrobble => {
    let n = names.get(s.uri);
    if (!n) {
      let best: { n: number; r: StoredScrobble } | undefined;
      for (const e of spelled.get(s.uri)?.values() ?? []) if (!best || e.n > best.n) best = e;
      n = best ? { ar: best.r.ar, tr: best.r.tr, al: best.r.al } : { ar: s.ar, tr: s.tr, al: s.al, ...(s.al ? { aa: s.ar } : {}) };
      names.set(s.uri, n);
    }
    return { ts: s.start, ...n };
  };

  // ---- plays Last.fm doesn't have ----
  // a scrobble nothing paired with, starting at the same moment, is the same play under another title
  const loose = scrobbles.filter((_, i) => !streamOf.has(i)).map((r) => r.ts);
  const before: StoredScrobble[] = [];
  const missed: StoredScrobble[] = [];
  streams.forEach((s, k) => {
    if (s.priv || scrobbleOf.has(k) || !enough(s)) return;
    if (s.start < first) return void before.push(named(s));
    if (s.start > last) return; // newer than what's downloaded from Last.fm: can't tell yet
    const j = lower(loose, s.start - 30);
    if (j < loose.length && loose[j] <= s.start + 30) return;
    missed.push(named(s));
  });

  // ---- scrobbles that were barely played ----
  const half: StoredScrobble[] = [];
  for (const [i, { s: k, off }] of streamOf) {
    const s = streams[k];
    if (off > SURE || enough(s)) continue;
    // a song paused or carried over to another device is several streams in a row: count them together
    let ms = s.ms;
    for (let j = k - 1; j >= 0 && streams[j].uri === s.uri && streams[j + 1].start - streams[j].end < 600; j--) ms += streams[j].ms;
    for (let j = k + 1; j < streams.length && streams[j].uri === s.uri && streams[j].start - streams[j - 1].end < 600; j++) ms += streams[j].ms;
    // without the song's length, only what's under 30 seconds is sure to be too short
    if (enough(s, ms) || (!len.has(s.uri) && ms >= 30_000)) continue;
    half.push(scrobbles[i]);
  }
  half.sort((a, b) => a.ts - b.ts);
  return { first, streams: streams.length, paired: streamOf.size, before, missed, half };
}

/** The match, packed the way imports are stored and synced. */
export function toImport(m: SpotifyMatch): ImportFile {
  const names: string[] = [];
  const index = new Map<string, number>();
  const id = (s: string) => {
    let i = index.get(s);
    if (i === undefined) {
      i = names.length;
      index.set(s, i);
      names.push(s);
    }
    return i;
  };
  const plays: number[] = [];
  for (const r of [...m.before, ...m.missed]) plays.push(r.ts, id(r.ar), id(r.tr), id(r.al), r.aa ? id(r.aa) : -1);
  const skip: number[] = [];
  for (const r of m.half) skip.push(r.ts, id(r.tr));
  return { v: 1, label: 'Spotify', names, plays, skip, ...(Number.isFinite(m.first) ? { first: m.first } : {}) };
}
