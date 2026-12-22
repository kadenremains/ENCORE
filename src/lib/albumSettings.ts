import type { StoredScrobble } from './types';
import { albumKey, type Library, type SingleInfo } from './library';
import { ALBUM_SETTINGS, ANY_ALBUM, applyFixes, type Fix } from './mismatches';
import { albumSkipKey, applyRules, type Rule } from './rules';
import { mergeUses, ruleUses, songAlbumArtistGroup, songAlbumGroup, tidiedIn, type MergeUse, type RuleUse, type Tidied } from './songSettings';

/**
 * One album's settings: how Last.fm has it, its name and album artist, the songs on it, and every
 * clean-up that changes it.
 */

/** The merge group an album's settings make, by the album it was set on (as Encore showed it then). */
export const albumGroup = (artist: string, name: string) => `${ALBUM_SETTINGS}${albumKey(artist, name)}`;

/** One artist / album combination the album's songs are scrobbled under on Last.fm. */
export interface AlbumWay {
  ar: string;
  al: string;
  songs: number;
  plays: number;
  /** latest play (unix seconds) */
  last: number;
  tidy: Tidied[];
}

export interface AlbumReport {
  ways: AlbumWay[];
  rules: RuleUse[];
  merges: MergeUse[];
  /** the album as Last.fm has it, for a rule's skip list */
  skipKeys: string[];
  /** song artist and album name as the merges leave them: what a rename is keyed on */
  names: { ar: string; al: string }[];
  /** songs that would be on it, but were set to another album (or none) in their settings */
  away: { artist: string; title: string; plays: number; to: string }[];
}

const pair = (r: { ar: string; al: string }) => `${r.ar.toLowerCase()}\u0000${r.al.toLowerCase()}`;
const wayKey = (r: { ar: string; tr: string; al: string }) => `${r.ar}\u0000${r.tr}\u0000${r.al}`.toLowerCase();

/** The plays counted under an album: how Last.fm has each distinct one. */
export function keysOfAlbum(lib: Library, idx: number): Set<string> {
  const keys = new Set<string>();
  const none = new Map<string, SingleInfo>();
  for (let i = 0; i < lib.n; i++) if (lib.album[i] === idx) keys.add(playKey(lib, i, none));
  return keys;
}

function playKey(lib: Library, i: number, singles: Map<string, SingleInfo>): string {
  const o = lib.orig?.get(i);
  const t = lib.tracks[lib.track[i]];
  // (a one-song release is left out of albums: its name is kept with the singles)
  const al = lib.album[i] >= 0 ? lib.albums[lib.album[i]].name : t.single ? (singles.get(t.single)?.name ?? '') : '';
  return wayKey({ ar: o?.ar ?? lib.artists[lib.artist[i]].name, tr: o?.tr ?? t.name, al: o?.al ?? al });
}

/** Where these plays are counted now: the album (or one-song release) with most of them, if any. */
export function albumOfKeys(lib: Library, keys: Set<string>): { name: string; artist: string } | null {
  const count = new Map<string, { name: string; artist: string; n: number }>();
  const singles = new Map(lib.singles.map((x) => [x.key, x]));
  for (let i = 0; i < lib.n; i++) {
    const single = lib.tracks[lib.track[i]].single;
    if (lib.album[i] < 0 && !single) continue;
    if (!keys.has(playKey(lib, i, singles))) continue;
    const al = lib.albums[lib.album[i]];
    const at = al ? { name: al.name, artist: lib.artists[al.artist].name } : singles.get(single ?? '');
    if (!at) continue;
    const k = albumKey(at.artist, at.name);
    const c = count.get(k);
    if (c) c.n++;
    else count.set(k, { name: at.name, artist: at.artist, n: 1 });
  }
  let best: { name: string; artist: string; n: number } | null = null;
  for (const c of count.values()) if (!best || c.n > best.n) best = c;
  return best && { name: best.name, artist: best.artist };
}

/**
 * @param rows the history with names tidied (store's tidiedHistory), in time order
 * @param keys the album's plays as Last.fm has them: see keysOfAlbum
 */
export function albumReport(rows: StoredScrobble[], keys: Set<string>, rules: Rule[] | undefined, fixes: Fix[] | undefined): AlbumReport {
  const mine = rows.filter((r) => keys.has(wayKey(r.orig ?? r)));
  const ways = new Map<string, AlbumWay & { titles: Set<string> }>();
  for (const r of mine) {
    const o = r.orig ?? r;
    const k = `${o.ar}\u0000${o.al}`;
    let w = ways.get(k);
    if (!w) ways.set(k, (w = { ar: o.ar, al: o.al, songs: 0, plays: 0, last: 0, tidy: tidiedIn(r, ['ar', 'al']), titles: new Set() }));
    w.titles.add(o.tr.toLowerCase());
    w.plays++;
    if (r.ts > w.last) w.last = r.ts;
  }
  const all = fixes ?? [];
  const ruled = applyRules(mine, rules);
  const names = [...new Map(applyFixes(ruled, all).map((r) => [pair(r), { ar: r.ar, al: r.al }])).values()].filter((x) => x.al);
  return {
    ways: [...ways.values()].sort((a, b) => b.plays - a.plays).map(({ titles, ...w }) => ({ ...w, songs: titles.size })),
    rules: ruleUses(mine, rules, 'album'),
    merges: mergeUses(ruled, all, (a, b) => a.ar !== b.ar || a.al !== b.al || a.aa !== b.aa),
    skipKeys: [...new Set(mine.map(albumSkipKey))].filter(Boolean),
    names,
    away: songsAway(rows, rules, all, names),
  };
}

/** Songs that land on this album until their own setting takes them off it. */
function songsAway(rows: StoredScrobble[], rules: Rule[] | undefined, all: Fix[], names: AlbumReport['names']): AlbumReport['away'] {
  const pinned = (f: Fix) => f.k === 'song-album' && f.from === ANY_ALBUM;
  const on = new Set(names.map(pair));
  if (!all.some((f) => pinned(f) && names.some((x) => x.ar.toLowerCase() === f.a) && !on.has(`${f.a}\u0000${f.to.toLowerCase()}`))) return [];
  const ruled = applyRules(rows, rules);
  const now = applyFixes(ruled, all);
  const without = applyFixes(ruled, all.filter((f) => !pinned(f)));
  const out = new Map<string, AlbumReport['away'][number]>();
  for (let i = 0; i < now.length; i++) {
    if (now[i].al === without[i].al || !on.has(pair(without[i])) || on.has(pair(now[i]))) continue;
    const r = now[i];
    const k = `${r.ar}\u0000${r.tr}`.toLowerCase();
    const s = out.get(k);
    if (s) s.plays++;
    else out.set(k, { artist: r.ar, title: r.tr, plays: 1, to: r.al });
  }
  return [...out.values()].sort((a, b) => b.plays - a.plays);
}

/**
 * Count an album under another name and album artist ('' = no album at all). Names it matches join
 * that album (`joins`: that one keeps its own cover). Everything on it follows, however its songs got
 * there, and it's one group, so one undo.
 */
export function albumFixes(fixes: Fix[], names: AlbumReport['names'], from: { artist: string; name: string }, to: { artist: string; name: string }, joins = false): Fix[] {
  const g = albumGroup(from.artist, from.name);
  const at = Date.now();
  const base = { at, g, n: `${from.name} · ${from.artist}` };
  const target = to.name.toLowerCase();
  const artists = new Set(names.map((x) => x.ar.toLowerCase()));
  const made: Fix[] = [];
  for (const x of names) if (x.al !== to.name) made.push({ ...base, k: 'album', a: x.ar.toLowerCase(), from: x.al.toLowerCase(), fn: x.al, to: to.name, ...(joins ? {} : { pic: true }) });
  // said outright even when it stays the same: Last.fm's grouping only knows the old name
  if (to.name) for (const a of artists) made.push({ ...base, k: 'album-artist', a, t: '', from: target, fn: 'Album credit', to: to.artist });
  const same = new Set(made.map((f) => `${f.k}\u0000${f.a}\u0000${f.from}`));
  const replaced = (f: Fix) => {
    if (!f.g.startsWith(ALBUM_SETTINGS)) return false;
    // an earlier rename away from the new name would send it straight back
    return same.has(`${f.k}\u0000${f.a}\u0000${f.from}`) || (f.k === 'album' && f.from === target && artists.has(f.a ?? ''));
  };
  return [...fixes.filter((f) => !replaced(f)), ...made];
}

/** Put songs on an album whatever they're scrobbled from: the same settings each song's own page has. */
export function addToAlbum(fixes: Fix[], songs: { artist: string; title: string }[], album: { artist: string; name: string }): Fix[] {
  const at = Date.now();
  const made = songs.flatMap(({ artist, title }): Fix[] => {
    const base = { a: artist.toLowerCase(), t: title.toLowerCase(), at, n: `${title} · ${artist}` };
    return [
      { ...base, k: 'song-album', from: ANY_ALBUM, fn: 'Every album it’s on', to: album.name, g: songAlbumGroup(artist, title) },
      { ...base, k: 'album-artist', from: '', fn: 'Album credit', to: album.artist, g: songAlbumArtistGroup(artist, title) },
    ];
  });
  const groups = new Set(made.map((f) => f.g));
  return [...fixes.filter((f) => !groups.has(f.g)), ...made];
}

/** Take a song off its album: undo its own setting if that's what put it there, else count it under no album. */
export function takeOffAlbum(fixes: Fix[], song: { artist: string; title: string }): Fix[] {
  const g = songAlbumGroup(song.artist, song.title);
  const ga = songAlbumArtistGroup(song.artist, song.title);
  const own = fixes.some((f) => f.g === g);
  const rest = fixes.filter((f) => f.g !== g && f.g !== ga);
  if (own) return rest;
  return [...rest, { k: 'song-album', a: song.artist.toLowerCase(), t: song.title.toLowerCase(), at: Date.now(), n: `${song.title} · ${song.artist}`, from: ANY_ALBUM, fn: 'Every album it’s on', to: '', g }];
}
