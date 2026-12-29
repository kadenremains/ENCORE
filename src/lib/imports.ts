import { db, getMeta, setMeta } from './db';
import { open, seal, type DataKey } from './crypto';
import { getPrefs, setPrefs } from './prefs';
import type { StoredScrobble } from './types';

/**
 * Plays from somewhere other than Last.fm. They live apart from the Last.fm history: Last.fm never
 * sees them, a re-download or an edit check never touches them, and Settings can leave them out.
 *  - 'ytm': YouTube Music history, put on the server for an account by its owner;
 *  - 'spotify': a Spotify export picked in Settings (see spotify/), read on that device.
 * Both are kept on the server encrypted with the account's data key, and every signed-in device
 * downloads them with its sync (GET /imports). A Spotify import that isn't on the server yet
 * (`pending`: not signed in, offline) is uploaded by the next sync that can.
 *
 * The decrypted form is compact: each name once in `names`, and every play five numbers in `plays`
 * (time, then artist, song, album and album artist as positions in `names`; album artist -1 = the
 * song's artist).
 */
export interface ImportFile {
  v: 1;
  label: string;
  names: string[];
  plays: number[];
  /** Spotify: the first scrobble when it was imported (plays before it are the backdated ones) */
  first?: number;
  /** Spotify: scrobbles it says were barely played, two numbers each (time, song as a position in `names`) */
  skip?: number[];
  /** what to count to begin with, when someone's import was set up for them (worker/scripts/owner-deliver.mjs) */
  choose?: { before: boolean; missed: boolean; skipHalf: boolean };
}

export interface StoredImport extends ImportFile {
  name: string;
  rev: number;
  /** not on the server yet */
  pending?: boolean;
  /** the data key it was last on the server with (another key = the server started over without it) */
  kid?: string;
}

/** imports Encore knows how to show, by name */
const KNOWN = { ytm: 'ytm', spotify: 'spotify' } as const;
const metaKey = (name: string) => `import:${name}`;

/** Check a decrypted import; throws on anything malformed (nothing half-read gets stored). */
export function parseImport(text: string): ImportFile {
  const x = JSON.parse(text) as ImportFile;
  if (!x || x.v !== 1 || typeof x.label !== 'string' || !Array.isArray(x.names) || !Array.isArray(x.plays)) throw new Error('not an import');
  if (x.plays.length % 5 !== 0 || x.names.some((s) => typeof s !== 'string')) throw new Error('bad import');
  const n = x.names.length;
  for (let i = 0; i < x.plays.length; i += 5) {
    const [ts, ar, tr, al, aa] = x.plays.slice(i, i + 5);
    const okName = (k: number) => Number.isInteger(k) && k >= 0 && k < n;
    if (!Number.isInteger(ts) || ts <= 0 || !okName(ar) || !okName(tr) || !okName(al) || !(aa === -1 || okName(aa))) throw new Error('bad play in import');
    if (!x.names[ar] || !x.names[tr]) throw new Error('play without artist or song in import');
  }
  const out: ImportFile = { v: 1, label: x.label, names: x.names, plays: x.plays };
  if (x.first !== undefined) {
    if (!Number.isInteger(x.first)) throw new Error('bad import');
    out.first = x.first;
  }
  if (x.skip !== undefined) {
    if (!Array.isArray(x.skip) || x.skip.length % 2 !== 0 || x.skip.some((v, i) => !Number.isInteger(v) || v < 0 || (i % 2 === 1 && v >= n))) throw new Error('bad import');
    out.skip = x.skip;
  }
  if (x.choose !== undefined) {
    const { before, missed, skipHalf } = x.choose ?? {};
    if ([before, missed, skipHalf].some((v) => typeof v !== 'boolean')) throw new Error('bad import');
    out.choose = { before, missed, skipHalf };
  }
  return out;
}

/** An import's plays as scrobbles, marked with where they came from. */
export function importRows(imp: ImportFile, src: StoredScrobble['src']): StoredScrobble[] {
  const { names, plays } = imp;
  const out: StoredScrobble[] = new Array(plays.length / 5);
  for (let i = 0, j = 0; i < plays.length; i += 5, j++) {
    const r: StoredScrobble = { ts: plays[i], ar: names[plays[i + 1]], tr: names[plays[i + 2]], al: names[plays[i + 3]], src };
    if (plays[i + 4] >= 0) r.aa = names[plays[i + 4]];
    out[j] = r;
  }
  return out;
}

/** The imports on this device. */
export async function storedImports(): Promise<StoredImport[]> {
  const out: StoredImport[] = [];
  for (const name of Object.keys(KNOWN)) {
    const v = await getMeta<StoredImport>(metaKey(name));
    if (v && v.v === 1 && Array.isArray(v.plays)) out.push(v);
  }
  return out;
}

/**
 * The Last.fm history with the imported plays Settings counts added, and (if chosen) the scrobbles
 * Spotify says were barely played left out. Nothing stored changes. Not in time order.
 */
export async function withImports(scrobbles: StoredScrobble[]): Promise<{ rows: StoredScrobble[]; leftOut: number }> {
  const prefs = getPrefs();
  const add: StoredScrobble[] = [];
  let rows = scrobbles;
  for (const imp of await storedImports()) {
    if (imp.name === 'ytm') {
      if (prefs.importedPlays) add.push(...importRows(imp, 'ytm'));
      continue;
    }
    const first = imp.first ?? Infinity;
    for (const r of importRows(imp, 'spotify')) if (r.ts < first ? prefs.spotifyBefore : prefs.spotifyMissed) add.push(r);
    if (prefs.spotifySkipHalf && imp.skip?.length) rows = withoutBarelyPlayed(rows, imp);
  }
  return { rows: add.length ? rows.concat(add) : rows, leftOut: scrobbles.length - rows.length };
}

/** The history without the scrobbles an import lists in `skip` (by time; by title too where several share a second). */
export function withoutBarelyPlayed(rows: StoredScrobble[], imp: ImportFile): StoredScrobble[] {
  const skip = new Map<number, Set<string>>();
  for (let i = 0; i < (imp.skip?.length ?? 0); i += 2) {
    const [ts, t] = [imp.skip![i], imp.skip![i + 1]];
    const s = skip.get(ts) ?? new Set();
    skip.set(ts, s.add(imp.names[t].toLowerCase()));
  }
  const at = new Map<number, number>();
  for (const r of rows) if (skip.has(r.ts)) at.set(r.ts, (at.get(r.ts) ?? 0) + 1);
  // (alone on its second it's that scrobble whatever it's called now: it may have been renamed on Last.fm)
  return rows.filter((r) => !skip.has(r.ts) || (at.get(r.ts)! > 1 && !skip.get(r.ts)!.has(r.tr.toLowerCase())));
}

/** How many imported plays each import has (for Settings). */
export async function importSummary(): Promise<{ name: string; label: string; plays: number }[]> {
  return (await storedImports()).map((i) => ({ name: i.name, label: i.label, plays: i.plays.length / 5 }));
}

/** The Spotify import on this device: how many plays from before and after the first scrobble, and scrobbles barely played. */
export async function spotifySummary(): Promise<{ before: number; missed: number; half: number; pending: boolean } | null> {
  const imp = await getMeta<StoredImport>(metaKey('spotify'));
  if (!imp) return null;
  let before = 0;
  for (let i = 0; i < imp.plays.length; i += 5) if (imp.plays[i] < (imp.first ?? Infinity)) before++;
  return { before, missed: imp.plays.length / 5 - before, half: (imp.skip?.length ?? 0) / 2, pending: !!imp.pending };
}

const changedHere = () => window.dispatchEvent(new Event('sw:imports'));

/** Keep a Spotify import on this device (replacing an earlier one); the next sync puts it on the account. */
export async function saveSpotify(file: ImportFile) {
  await setMeta(metaKey('spotify'), { ...parseImport(JSON.stringify(file)), name: 'spotify', rev: Date.now(), pending: true } satisfies StoredImport);
  changedHere();
}

/** Remove the Spotify import: from the account first (when signed in), so a sync can't bring it back, then from here. */
export async function removeSpotify(send?: Send) {
  const imp = await getMeta<StoredImport>(metaKey('spotify'));
  if (send) {
    try {
      await send('/imports', { name: 'spotify', data: null });
    } catch (e) {
      if (!imp?.pending) throw e; // it's on the server: it has to go from there too
    }
  }
  await db.meta.delete(metaKey('spotify'));
  changedHere();
}

type Get = <T>(path: string) => Promise<T>;
export type Send = <T>(path: string, body: unknown) => Promise<T>;

/** Put a Spotify import that isn't on the account yet there, encrypted. */
export async function pushImports(send: Send, dk: DataKey): Promise<void> {
  const imp = await getMeta<StoredImport>(metaKey('spotify'));
  if (!imp || !(imp.pending || imp.kid !== dk.kid)) return;
  const { v, label, names, plays, first, skip } = imp;
  const { rev } = await send<{ rev?: number }>('/imports', { name: 'spotify', data: await seal(JSON.stringify({ v, label, names, plays, first, skip }), dk) });
  if (typeof rev !== 'number') throw new Error('the server did not take the import');
  await db.transaction('rw', db.meta, async () => {
    const now = await getMeta<StoredImport>(metaKey('spotify'));
    // replaced or removed while it was uploading: that one gets its own turn
    if (now && now.rev === imp.rev) await setMeta(metaKey('spotify'), { ...now, rev, pending: false, kid: dk.kid } satisfies StoredImport);
  });
}

/**
 * Bring this device's imports in line with the server's: download new or changed ones (decrypted
 * with the data key), drop ones the server no longer has. Returns whether anything changed.
 */
export async function pullImports(get: Get, dk: DataKey): Promise<boolean> {
  const have = await storedImports();
  const q = have.map((i) => `${i.name}@${i.rev}`).join(',');
  const res = await get<{ imports?: { name: string; rev: number; data?: string }[] }>(`/imports${q ? `?have=${encodeURIComponent(q)}` : ''}`);
  const remote = Array.isArray(res.imports) ? res.imports : [];
  let changed = false;
  for (const r of remote) {
    if (!(r.name in KNOWN) || typeof r.rev !== 'number' || !r.data) continue;
    if (have.some((h) => h.name === r.name && h.rev === r.rev)) continue;
    const imp = parseImport(await open(r.data, dk));
    // one picked on this device meanwhile (not uploaded yet) is newer than the server's
    if ((await getMeta<StoredImport>(metaKey(r.name)))?.pending) continue;
    await setMeta(metaKey(r.name), { ...imp, name: r.name, rev: r.rev, kid: dk.kid } satisfies StoredImport);
    changed = true;
    // set up for this account: its choices apply once (the mark syncs with the settings), then they're the account's to change
    if (imp.choose && getPrefs().spotifySet !== r.rev) setPrefs({ spotifyBefore: imp.choose.before, spotifyMissed: imp.choose.missed, spotifySkipHalf: imp.choose.skipHalf, spotifySet: r.rev });
  }
  for (const h of have) {
    if (remote.some((r) => r.name === h.name) || (await getMeta<StoredImport>(metaKey(h.name)))?.pending) continue;
    await db.meta.delete(metaKey(h.name));
    changed = true;
  }
  if (changed) changedHere();
  return changed;
}
