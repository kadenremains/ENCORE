import { db, getMeta, setMeta } from './db';
import { open, type DataKey } from './crypto';
import type { StoredScrobble } from './types';

/**
 * Plays imported from somewhere other than Last.fm: for now, YouTube Music history (the plays from
 * before you scrobbled, or while scrobbling was off). They're put on the server for an account by
 * its owner, encrypted with the account's data key, and every signed-in device downloads them with
 * its sync (GET /imports). They live apart from the Last.fm history: Last.fm never sees them, a
 * re-download or an edit check never touches them, and Settings can leave them out of the stats.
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
}

export interface StoredImport extends ImportFile {
  name: string;
  rev: number;
}

/** imports Encore knows how to show, by name */
const KNOWN = { ytm: 'ytm' } as const;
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
  return { v: 1, label: x.label, names: x.names, plays: x.plays };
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

/** Every imported play on this device (oldest first isn't guaranteed: the library sorts). */
export async function importedRows(): Promise<StoredScrobble[]> {
  const out: StoredScrobble[] = [];
  for (const imp of await storedImports()) out.push(...importRows(imp, KNOWN[imp.name as keyof typeof KNOWN]));
  return out;
}

/** How many imported plays each import has (for Settings). */
export async function importSummary(): Promise<{ name: string; label: string; plays: number }[]> {
  return (await storedImports()).map((i) => ({ name: i.name, label: i.label, plays: i.plays.length / 5 }));
}

type Get = <T>(path: string) => Promise<T>;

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
    await setMeta(metaKey(r.name), { ...imp, name: r.name, rev: r.rev } satisfies StoredImport);
    changed = true;
  }
  for (const h of have) {
    if (remote.some((r) => r.name === h.name)) continue;
    await db.meta.delete(metaKey(h.name));
    changed = true;
  }
  if (changed) window.dispatchEvent(new Event('sw:imports'));
  return changed;
}
