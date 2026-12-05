import { useEffect, useSyncExternalStore } from 'react';
import { db, entityKey, type ImageOverride } from './db';
import type { EntityKind } from './types';
import { clearTombstone, localChanged, markDeleted } from './changes';
import { getPrefs } from './prefs';
import { API_URL } from '../config';
import { overridesDb } from './picStore';
import { fetchWithin } from './net';
import { LastfmError, fetchAlbumCover } from './lastfm';

/* ---------------- in-memory state + subscriptions ---------------- */

const overrides = new Map<string, ImageOverride>();
const resolved = new Map<string, string>(); // key -> url ('' = none)
const inflight = new Map<string, Promise<string>>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version++;
  listeners.forEach((l) => l());
}

export function subscribeImages(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/* ---------------- pictures that didn't load ---------------- */

/**
 * Links that failed to load (dead links, blocked sites, a broken saved picture), and when. A broken
 * one is skipped and the next picture in line is shown instead (custom → Last.fm → looked up → none);
 * it's tried again after a while, or as soon as the device is back online.
 */
const broken = new Map<string, number>();
const RETRY_BROKEN_AFTER = 10 * 60_000;
const isBroken = (src: string) => {
  const at = broken.get(src);
  return at !== undefined && Date.now() - at < RETRY_BROKEN_AFTER;
};

/**
 * The same Last.fm cover at its other addresses (Last.fm serves every cover from two hosts and in
 * several sizes). When one address doesn't load on a device (a blocker that only knows one host,
 * or a bad copy in the browser's cache), another usually does.
 */
export function otherCopies(url: string): string[] {
  const m = /^https:\/\/lastfm(?:-img)?\.freetls\.fastly\.net\/i\/u\/[^/]+\/([\w.]+)$/.exec(url);
  if (!m) return [];
  const f = m[1];
  return [
    `https://lastfm.freetls.fastly.net/i/u/600x600/${f}`,
    `https://lastfm-img.freetls.fastly.net/i/u/600x600/${f}`,
    `https://lastfm.freetls.fastly.net/i/u/300x300/${f}`,
  ].filter((u) => u !== url);
}

/**
 * Pictures that only load as a plain picture: not with the cross-site check that lets exports
 * copy them (a stale copy in the browser's cache can fail it). Shown plainly rather than not at all.
 */
const plainOnly = new Set<string>();
export const needsPlain = (src: string) => plainOnly.has(src);

/**
 * For an <img> with the cross-site check that didn't load: try it once as a plain picture before
 * calling it broken. Returns true when that's what happens next.
 */
export function retryPlain(src: string): boolean {
  if (!src || src.startsWith('data:') || plainOnly.has(src)) return false;
  plainOnly.add(src);
  emit();
  return true;
}

/** For an <img>'s onError: this picture didn't load, so show the next one in line (or the fallback). */
export function reportBroken(src: string) {
  if (!src || isBroken(src)) return;
  broken.set(src, Date.now());
  // a looked-up link that's gone dead: search again (the stored copy is replaced by the new result).
  // Not while offline, when every picture fails and the links themselves are fine.
  if (typeof navigator === 'undefined' || navigator.onLine !== false) for (const [key, url] of resolved) if (url === src) resolved.delete(key);
  emit();
}

/** `src`, or undefined if it failed to load (so the caller shows its fallback). Pair with onError={() => reportBroken(src)}. */
export function useWorkingPicture(src: string | undefined): string | undefined {
  useSyncExternalStore(subscribeImages, () => version);
  return src && !isBroken(src) ? src : undefined;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (!broken.size) return;
    broken.clear();
    emit();
  });
}

/**
 * Misses saved before this time are asked again: some were only a busy source (see firstOf), and
 * Last.fm's own covers weren't searched yet. (Move it forward whenever a new source is added.)
 */
const MISSES_TRUSTED_FROM = Date.UTC(2026, 11, 7);

export async function loadImageState() {
  const [ov, cache] = await Promise.all([overridesDb.all(), db.imgcache.toArray()]);
  ov.forEach((o) => overrides.set(o.key, o));
  // misses saved before this check existed may only have been a busy source: look them up again
  const staleBefore = Math.max(Date.now() - 1000 * 60 * 60 * 24 * 14, MISSES_TRUSTED_FROM); // retry misses after 2 weeks
  cache.forEach((c) => {
    if (c.url || c.fetched > staleBefore) resolved.set(c.key, c.url);
  });
  emit();
}

export function getOverride(key: string) {
  return overrides.get(key);
}

export function allOverrides() {
  return [...overrides.values()];
}

export async function setOverride(o: Omit<ImageOverride, 'updated'>) {
  const full = { ...o, updated: Date.now() };
  overrides.set(o.key, full);
  emit();
  await overridesDb.put(full);
  clearTombstone('image', o.key);
  localChanged();
}

export async function removeOverride(key: string) {
  overrides.delete(key);
  emit();
  await overridesDb.delete(key);
  markDeleted('image', key);
}

/** Apply an image change that came from another device (keeps its timestamp). */
export async function applyRemoteOverride(o: ImageOverride) {
  const local = overrides.get(o.key);
  if (local && local.updated >= o.updated) return;
  overrides.set(o.key, o);
  emit();
  await overridesDb.put(o);
}

export async function applyRemoteRemoval(key: string, updated: number) {
  const local = overrides.get(key);
  if (!local || local.updated > updated) return;
  overrides.delete(key);
  emit();
  await overridesDb.delete(key);
}

/* ---------------- library hints (Last.fm art already in scrobbles) ---------------- */

type HintFn = (kind: EntityKind, name: string, artist: string) => string | undefined;
let hintFn: HintFn = () => undefined;
/** The album a song belongs to, credited to its album artist (can differ from the song's artist). */
type AlbumOfFn = (track: string, artist: string) => { name: string; artist: string } | undefined;
let albumOf: AlbumOfFn = () => undefined;
export function setImageHints(fn: HintFn, albumFn?: AlbumOfFn) {
  hintFn = fn;
  if (albumFn) albumOf = albumFn;
  emit();
}

/* ---------------- remote lookups ---------------- */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function similar(a: string, b: string) {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

/** Deezer search through Encore's server (Deezer doesn't let browsers call it directly). */
interface ArtHit {
  name: string;
  artist: string;
  picture: string;
}
async function deezer(type: 'artist' | 'album' | 'track', q: string): Promise<ArtHit[]> {
  if (!API_URL) return [];
  const r = await fetchWithin(`${API_URL}/art?type=${type}&q=${encodeURIComponent(q)}`, {}, 15_000);
  if (r.status === 429) throw new Busy(10);
  if (!r.ok) throw new Error(`artwork search ${r.status}`);
  return ((await r.json()) as { data?: ArtHit[] }).data ?? [];
}

async function deezerArtist(artist: string): Promise<string> {
  const hits = await deezer('artist', artist);
  const hit = hits.find((a) => norm(a.name) === norm(artist)) ?? hits.find((a) => similar(a.name, artist));
  return hit?.picture ?? '';
}

async function deezerAlbum(name: string, artist: string): Promise<string> {
  const hits = await deezer('album', `artist:"${artist}" album:"${name}"`);
  return hits.find((a) => similar(a.artist, artist) && similar(a.name, name))?.picture ?? '';
}

async function deezerTrack(name: string, artist: string): Promise<string> {
  const hits = await deezer('track', `artist:"${artist}" track:"${name}"`);
  return hits.find((a) => similar(a.artist, artist) && similar(a.name, name))?.picture ?? '';
}

/** Your own Last.fm API key, if you set one ('' = through Encore's server). */
function lastfmKey() {
  try {
    return localStorage.getItem('sw.apiKey') ?? '';
  } catch {
    return '';
  }
}

/** The cover Last.fm itself has for an album: what your scrobbles show, asked fresh. */
const lastfmAlbum = (name: string, artist: string) =>
  fetchAlbumCover(name, artist, lastfmKey()).catch((e: unknown) => {
    throw e instanceof LastfmError && e.code === 29 ? new Busy(10) : e; // Last.fm: too many requests
  });

interface ItunesResult {
  artistName: string;
  collectionName?: string;
  trackName?: string;
  artworkUrl100?: string;
}

/** Apple's iTunes Search, asked directly by the browser (it allows that), for covers nobody else has. */
async function itunes(kind: 'album' | 'track', name: string, artist: string): Promise<string> {
  const entity = kind === 'album' ? 'album' : 'song';
  const res = await fetchWithin(`https://itunes.apple.com/search?term=${encodeURIComponent(`${artist} ${name}`)}&entity=${entity}&limit=8`, { credentials: 'omit', referrerPolicy: 'no-referrer' }, 15_000);
  // Apple allows about 20 searches a minute
  if (res.status === 403 || res.status === 429) throw new Busy(30);
  if (!res.ok) throw new Error(`iTunes ${res.status}`);
  const r: { results?: ItunesResult[] } = await res.json();
  const hit = r.results?.find((x) => similar(x.artistName, artist) && similar((kind === 'album' ? x.collectionName : x.trackName) ?? '', name));
  const url = hit?.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/1200x1200bb.') ?? '';
  return /^https:\/\/is\d+-ssl\.mzstatic\.com\//.test(url) ? url : '';
}

/**
 * Try each source in turn. `failed` means a source errored (offline, busy, rate limited) and
 * nothing else found it: we don't really know there's no picture, so the miss isn't remembered
 * and it's asked again later. Only when every source answered "not found" is that saved.
 * (Saving a miss when one source was just busy left pictures missing for two weeks.)
 */
async function firstOf(...fns: (() => Promise<string>)[]): Promise<{ url: string; failed: boolean }> {
  let failures = 0;
  for (const fn of fns) {
    try {
      const u = await fn();
      if (u) return { url: u, failed: false };
    } catch (e) {
      failures++; // network error / rate limit: try next source
      if (e instanceof Busy) pauseLookups(e.seconds);
    }
  }
  return { url: '', failed: failures > 0 };
}

/** A source said "too many requests": everything waits a moment instead of failing one after another. */
class Busy extends Error {
  seconds: number;
  constructor(seconds: number) {
    super('busy');
    this.seconds = seconds;
  }
}
let pausedUntil = 0;
function pauseLookups(seconds: number) {
  pausedUntil = Math.max(pausedUntil, Date.now() + seconds * 1000);
}

/** A miss we couldn't be sure of: forget it after a while and let the pictures that need it ask again. */
const RETRY_FAILED_AFTER = 3 * 60_000;
const retrying = new Set<string>();
function retryLater(key: string) {
  resolved.set(key, '');
  retrying.add(key);
  setTimeout(() => {
    retrying.delete(key);
    if (resolved.get(key) !== '') return;
    resolved.delete(key);
    emit(); // pictures still on screen look it up again
  }, RETRY_FAILED_AFTER);
}

/* simple concurrency-limited queue so we don't hammer the APIs */
let active = 0;
const queue: (() => void)[] = [];
function schedule<T>(fn: () => Promise<T>, first = false): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          // pace requests: Deezer allows ~50 per 5s, Apple far fewer
          setTimeout(() => {
            active--;
            if (Date.now() < pausedUntil) setTimeout(drain, pausedUntil - Date.now());
            else queue.shift()?.();
          }, 150);
        });
    };
    if (active < 3 && Date.now() >= pausedUntil) run();
    else {
      if (first) queue.unshift(run);
      else queue.push(run);
      if (!active) setTimeout(drain, Math.max(0, pausedUntil - Date.now()));
    }
  });
}
/** After a pause, start the queue again. */
function drain() {
  if (Date.now() < pausedUntil) return void setTimeout(drain, pausedUntil - Date.now());
  while (active < 3 && queue.length) queue.shift()!();
}

/** `first`: ahead of everything waiting (someone asked for this one picture). */
export function lookupImage(kind: EntityKind, name: string, artist: string, first = false): Promise<string> {
  const key = entityKey(kind, name, artist);
  if (resolved.has(key)) return Promise.resolve(resolved.get(key)!);
  // Settings → Images, "look up missing pictures online" off: Last.fm's own covers only (as with
  // scrobbles), nothing from Deezer or Apple
  const online = getPrefs().onlineArt;
  if (!online && kind === 'artist') return Promise.resolve('');
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = schedule(async () => {
    try {
      let res: { url: string; failed: boolean };
      if (kind === 'artist') res = await firstOf(() => deezerArtist(artist));
      else if (kind === 'album') res = online ? await firstOf(() => lastfmAlbum(name, artist), () => deezerAlbum(name, artist), () => itunes('album', name, artist)) : await firstOf(() => lastfmAlbum(name, artist));
      else {
        res = online ? await firstOf(() => deezerTrack(name, artist), () => itunes('track', name, artist)) : { url: '', failed: false };
        // fall back to the art of the album the song was scrobbled from
        const album = albumOf(name, artist);
        if (!res.url && album) {
          const a = await lookupAlbumDirect(album.name, album.artist, online);
          if (a.url || !a.failed) res = a;
        }
      }
      if (!res.url && res.failed) {
        // not sure there's no picture (a source was busy or offline): ask again later, save nothing
        retryLater(key);
      } else {
        resolved.set(key, res.url);
        db.imgcache.put({ key, url: res.url, fetched: Date.now() }).catch(() => {});
      }
      emit();
      return res.url;
    } finally {
      inflight.delete(key);
    }
  }, first);
  inflight.set(key, p);
  return p;
}

/** Album lookup usable from inside a queued job (doesn't re-enter the queue). */
async function lookupAlbumDirect(album: string, artist: string, online = true): Promise<{ url: string; failed: boolean }> {
  const k = entityKey('album', album, artist);
  const hint = hintFn('album', album, artist);
  if (hint && !isBroken(hint)) return { url: hint, failed: false };
  const custom = overrides.get(k);
  if (custom) return { url: custom.src, failed: false };
  if (resolved.has(k)) return { url: resolved.get(k)!, failed: false };
  const res = online ? await firstOf(() => lastfmAlbum(album, artist), () => deezerAlbum(album, artist), () => itunes('album', album, artist)) : await firstOf(() => lastfmAlbum(album, artist));
  if (res.failed) return res;
  resolved.set(k, res.url);
  db.imgcache.put({ key: k, url: res.url, fetched: Date.now() }).catch(() => {});
  return res;
}

export interface ResolvedImage {
  src: string;
  zoom: number;
  x: number;
  y: number;
  custom: boolean;
}

/**
 * The image we'll show for an entity right now, without triggering lookups: the first in line that
 * hasn't failed to load.
 */
export function currentImage(kind: EntityKind, name: string, artist: string): ResolvedImage | null {
  const key = entityKey(kind, name, artist);
  const pick = (src: string | undefined, zoom = 1, x = 50, y = 50, custom = false): ResolvedImage | null => {
    if (!src) return null;
    // a cover that didn't load here: the same cover at another of Last.fm's addresses
    const ok = !isBroken(src) ? src : otherCopies(src).find((u) => !isBroken(u));
    return ok ? { src: ok, zoom, x, y, custom } : null;
  };
  const o = overrides.get(key);
  // a custom album image also covers that album's songs
  const album = kind === 'track' ? albumOf(name, artist) : undefined;
  const ao = album ? overrides.get(entityKey('album', album.name, album.artist)) : undefined;
  return (
    (o ? pick(o.src, o.zoom, o.x, o.y, true) : null) ??
    (ao ? pick(ao.src, ao.zoom, ao.x, ao.y) : null) ??
    // Last.fm art for albums is the most accurate; for tracks it's the album art
    (kind !== 'artist' ? pick(hintFn(kind, name, artist)) : null) ??
    pick(resolved.get(key)) ??
    // an artist whose search found nothing that works: their top album's art
    (kind === 'artist' && resolved.has(key) ? pick(hintFn(kind, name, artist)) : null)
  );
}

/** Where a picture link is from, by its address. */
const sourceOf = (url: string) =>
  url.startsWith('data:') ? 'uploaded' : /last\.?fm|lastfm/i.test(url) ? 'Last.fm' : /dzcdn|deezer/i.test(url) ? 'Deezer' : /mzstatic|apple/i.test(url) ? 'Apple' : url.replace(/^https?:\/\//, '').split('/')[0];
const describe = (url: string) => `${sourceOf(url)}${url.startsWith('data:') ? '' : ` (${url.replace(/^https?:\/\//, '').slice(0, 90)})`}${isBroken(url) ? ' — didn’t load' : ''}`;

/**
 * Everything that decides one picture, in plain words: what's asked for, each place a picture can
 * come from and what it holds right now, and what's shown. Shown in the picture editor, so a
 * picture that's there on one device and missing on another can be explained.
 */
export function pictureReport(kind: EntityKind, name: string, artist: string): string[] {
  const key = entityKey(kind, name, artist);
  const o = overrides.get(key);
  const album = kind === 'track' ? albumOf(name, artist) : undefined;
  const ao = album ? overrides.get(entityKey('album', album.name, album.artist)) : undefined;
  const hint = hintFn(kind, name, artist);
  const r = resolved.get(key);
  const shown = currentImage(kind, name, artist);
  return [
    `Looking for: ${kind === 'track' ? 'song' : kind} “${name}” by “${artist}”`,
    ...(album ? [`On the album: “${album.name}” by “${album.artist}”`] : []),
    `Your own picture: ${o ? describe(o.src) : 'none'}${ao ? ` · its album has yours: ${describe(ao.src)}` : ''}`,
    `${kind === 'artist' ? 'Top album’s cover' : 'Cover that came with your scrobbles'}: ${hint ? describe(hint) : 'none'}`,
    `Looked up: ${!resolved.has(key) ? (inflight.has(key) ? 'looking now…' : 'not yet') : r ? describe(r) : retrying.has(key) ? 'nothing yet (a source was busy; asking again in a few minutes)' : 'nothing found anywhere'}`,
    `Looking up online: ${getPrefs().onlineArt ? 'on (Last.fm, Deezer, Apple)' : 'off (Last.fm covers only)'}`,
    `Shown: ${shown ? describe(shown.src) : 'nothing (the letter)'}`,
  ];
}

/** Load a picture the way a page does, and say how it went. */
function tryLoad(src: string, cors: boolean): Promise<string> {
  return new Promise((done) => {
    const i = new Image();
    if (cors) i.crossOrigin = 'anonymous';
    const t = setTimeout(() => done('no answer in 15 s'), 15_000);
    i.onload = () => (clearTimeout(t), done(`loads (${i.naturalWidth}×${i.naturalHeight})`));
    i.onerror = () => (clearTimeout(t), done('doesn’t load'));
    i.src = `${src}${src.includes('?') ? '&' : '?'}t=${Date.now()}`; // past any copy in the browser's cache
  });
}

/** For the report: how this picture's link (and its other copies) load on this device, and why not. */
export async function testPictureLinks(kind: EntityKind, name: string, artist: string): Promise<string[]> {
  const key = entityKey(kind, name, artist);
  const first = overrides.get(key)?.src || hintFn(kind, name, artist) || resolved.get(key) || '';
  if (!first || first.startsWith('data:')) return [first ? 'Your uploaded picture is stored on this device: nothing to test.' : 'No link to test yet.'];
  const out: string[] = [];
  for (const u of [first, ...otherCopies(first)].slice(0, 3)) {
    const host = u.replace(/^https?:\/\//, '').split('/')[0];
    let fetched: string;
    try {
      const r = await fetchWithin(u, { mode: 'cors', cache: 'no-store', credentials: 'omit' }, 15_000);
      fetched = `server answers ${r.status}`;
    } catch (e) {
      fetched = `blocked before reaching the server (${(e as Error).message || 'network error'}): usually an ad or privacy blocker`;
    }
    const [checked, plain] = await Promise.all([tryLoad(u, true), tryLoad(u, false)]);
    out.push(`${host}: ${fetched} · as a picture: ${plain} · with the export check: ${checked}`);
  }
  return out;
}

/** Forget what's known about this one picture (looked-up result, failed loads) and look it up again. */
export async function lookAgain(kind: EntityKind, name: string, artist: string): Promise<string> {
  const key = entityKey(kind, name, artist);
  for (const u of [resolved.get(key), hintFn(kind, name, artist), overrides.get(key)?.src])
    if (u) for (const v of [u, ...otherCopies(u)]) {
      broken.delete(v);
      plainOnly.delete(v);
    }
  resolved.delete(key);
  retrying.delete(key);
  await db.imgcache.delete(key).catch(() => {});
  emit();
  return lookupImage(kind, name, artist, true);
}

/** currentImage() as a plain string, so a picture only re-renders when its own image changes. */
function imageSnapshot(kind: EntityKind, name: string, artist: string): string {
  const img = currentImage(kind, name, artist);
  return img ? `${img.src}\u0001${img.zoom}\u0001${img.x}\u0001${img.y}\u0001${img.custom ? 1 : 0}` : '';
}

const parsed = new Map<string, ResolvedImage>();
function fromSnapshot(snap: string): ResolvedImage | null {
  if (!snap) return null;
  let img = parsed.get(snap);
  if (!img) {
    const [src, zoom, x, y, custom] = snap.split('\u0001');
    img = { src, zoom: Number(zoom), x: Number(x), y: Number(y), custom: custom === '1' };
    if (parsed.size > 2000) parsed.clear();
    parsed.set(snap, img);
  }
  return img;
}

export function useEntityImage(kind: EntityKind, name: string, artist: string): ResolvedImage | null {
  // long lists hold hundreds of pictures; each one only re-renders when its own image changes
  const snap = useSyncExternalStore(subscribeImages, () => imageSnapshot(kind, name, artist));
  const img = fromSnapshot(snap);
  const key = entityKey(kind, name, artist);
  const needsLookup = !img && !!name && !resolved.has(key);
  useEffect(() => {
    if (needsLookup) lookupImage(kind, name, artist).catch(() => {});
  }, [needsLookup, kind, name, artist]);
  return img;
}

/** Forget every picture looked up online, so they're fetched fresh (custom pictures are kept). */
export async function clearLookupCache() {
  resolved.clear();
  broken.clear(); // and try links that failed to load again
  await db.imgcache.clear();
  emit();
}

export function useImagesVersion() {
  return useSyncExternalStore(subscribeImages, () => version);
}

/** Downscale + re-encode an image source until it's under `target` characters (keeps PNG only for transparency). */
async function shrinkImage(src: string, opts: { max?: number; target?: number; maybeAlpha?: boolean } = {}): Promise<string> {
  const { max = 1600, target = 700_000, maybeAlpha = true } = opts;
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
  const draw = (limit: number) => {
    const scale = Math.min(1, limit / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  };
  let c = draw(max);
  let alpha = false;
  if (maybeAlpha) {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 16)
      if (d[i] < 250) {
        alpha = true;
        break;
      }
  }
  let q = 0.9;
  let limit = max;
  let out = alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', q);
  for (let tries = 0; out.length > target && tries < 8; tries++) {
    if (!alpha && q > 0.72) q -= 0.06;
    else {
      limit = Math.round(limit * 0.8);
      c = draw(limit);
    }
    out = alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', q);
  }
  return out;
}

export async function fileToDataUrl(file: File, max = 1600): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    return await shrinkImage(url, { max, maybeAlpha: file.type === 'image/png' || file.type === 'image/gif' || file.type === 'image/webp' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Shrink an already-stored data URL if it's bigger than `over` characters; returns it unchanged otherwise. */
export async function shrinkDataUrl(src: string, over = 900_000): Promise<string> {
  if (!src.startsWith('data:image') || src.length <= over) return src;
  try {
    const out = await shrinkImage(src, { maybeAlpha: src.startsWith('data:image/png') || src.startsWith('data:image/webp') || src.startsWith('data:image/gif') });
    return out.length < src.length ? out : src;
  } catch {
    return src;
  }
}

/**
 * Download a picture from a link and keep our own copy (as a data URL), so exports and other
 * devices don't depend on the original site. Returns null if the site doesn't allow it.
 */
export async function urlToDataUrl(url: string): Promise<{ src: string; width: number; height: number } | null> {
  try {
    const r = await fetchWithin(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }, 30_000);
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!blob.type.startsWith('image/')) return null;
    const obj = URL.createObjectURL(blob);
    try {
      const dims = await new Promise<{ width: number; height: number }>((res, rej) => {
        const i = new Image();
        i.onload = () => res({ width: i.naturalWidth, height: i.naturalHeight });
        i.onerror = rej;
        i.src = obj;
      });
      const src = await shrinkImage(obj, { maybeAlpha: blob.type === 'image/png' || blob.type === 'image/webp' || blob.type === 'image/gif' });
      return { src, ...dims };
    } finally {
      URL.revokeObjectURL(obj);
    }
  } catch {
    return null;
  }
}

/** One-time: replace custom pictures that point at other websites with our own saved copy. */
export async function embedLinkedOverrides(): Promise<number> {
  let changed = 0;
  for (const o of await overridesDb.all()) {
    if (!/^https?:/.test(o.src)) continue;
    const got = await urlToDataUrl(o.src);
    if (!got) continue;
    const next = { ...o, src: got.src, updated: Date.now() };
    overrides.set(o.key, next);
    await overridesDb.put(next);
    changed++;
  }
  if (changed) {
    emit();
    localChanged();
  }
  return changed;
}

/** One-time cleanup: shrink oversized custom pictures saved before uploads were compressed. */
export async function shrinkStoredOverrides(): Promise<number> {
  let changed = 0;
  for (const o of await overridesDb.all()) {
    const src = await shrinkDataUrl(o.src);
    if (src !== o.src) {
      const next = { ...o, src, updated: Date.now() };
      overrides.set(o.key, next);
      await overridesDb.put(next);
      changed++;
    }
  }
  if (changed) {
    emit();
    localChanged();
  }
  return changed;
}

/** Your own background picture: one per account, synced, reused by every wrapped that picks "My picture". */
export const ACCOUNT_BG_KEY = 'account:background';

/** Last.fm profile picture at a bigger size. */
export function bigAvatar(url?: string) {
  return url ? url.replace(/\/i\/u\/[^/]+\//, '/i/u/600x600/') : undefined;
}
