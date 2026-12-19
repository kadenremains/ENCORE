import type { StoredScrobble } from './types';
import { applyFixes, type Fix } from './mismatches';
import { applyRules, rulesFor, songKey, type Rule, type RuleField } from './rules';
import { songMoveFix, songMoveId } from './artistInSong';

/**
 * One song's settings: every way Last.fm has it, and every clean-up that changes it (automatic
 * tidy-ups, your rules, your merges), worked out from the history as Last.fm has it.
 */

/** Merge groups a song's settings make (keyed by the song as Encore shows it, lowercase). */
export const songAlbumGroup = (artist: string, title: string) => `song-settings:album:${artist.toLowerCase()}\u0000${title.toLowerCase()}`;
export const songAlbumArtistGroup = (artist: string, title: string) => `song-settings:album-artist:${artist.toLowerCase()}\u0000${title.toLowerCase()}`;

export type TidyKind = 'capitals' | 'decoded';

/** One artist / song / album combination the song is scrobbled under on Last.fm. */
export interface SongWay {
  ar: string;
  tr: string;
  al: string;
  plays: number;
  /** latest play (unix seconds) */
  last: number;
  /** what Encore tidied in it before anything else, per field */
  tidy: { field: RuleField; from: string; to: string; kind: TidyKind }[];
}

export interface RuleUse {
  id: string;
  /** what it does, once per distinct change */
  changes: { field: RuleField; from: string; to: string }[];
  plays: number;
  /** this song is left out of it */
  skipped: boolean;
}

export interface MergeUse {
  g: string;
  fixes: Fix[];
  /** plays of this song it changes */
  plays: number;
}

export interface SongReport {
  ways: SongWay[];
  rules: RuleUse[];
  merges: MergeUse[];
  /** the song's keys as Last.fm has it (what a rule's skip list holds) */
  keys: string[];
  /** its artist and song names as merges see them (after tidying and rules): what a move of it is keyed on */
  ruled: { ar: string; tr: string }[];
}

const FIELD_OF = { ar: 'artist', tr: 'track', al: 'album' } as const;
const fold = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * @param rows the history with names tidied (store's tidiedHistory), in time order
 * @param keys the song's plays as Last.fm has them ("artist\u0000song", lowercase): see songKey
 */
export function songReport(rows: StoredScrobble[], keys: Set<string>, rules: Rule[] | undefined, fixes: Fix[] | undefined): SongReport {
  const mine = rows.filter((r) => keys.has(songKey(r)));

  // how Last.fm has it, and what tidying did to each way
  const ways = new Map<string, SongWay>();
  for (const r of mine) {
    const o = r.orig ?? r;
    const k = `${o.ar}\u0000${o.tr}\u0000${o.al}`;
    let w = ways.get(k);
    if (!w) {
      const tidy: SongWay['tidy'] = [];
      for (const f of ['ar', 'tr', 'al'] as const)
        if (o[f] !== r[f]) tidy.push({ field: FIELD_OF[f], from: o[f], to: r[f], kind: fold(o[f]) === fold(r[f]) ? 'capitals' : 'decoded' });
      ways.set(k, (w = { ar: o.ar, tr: o.tr, al: o.al, plays: 0, last: 0, tidy }));
    }
    w.plays++;
    if (r.ts > w.last) w.last = r.ts;
  }

  // the rules, per distinct (tidied) combination
  const ruleUse = new Map<string, RuleUse>();
  const combos = new Map<string, { r: StoredScrobble; plays: number }>();
  for (const r of mine) {
    const k = `${r.ar}\u0000${r.tr}\u0000${r.al}\u0000${songKey(r)}`;
    const c = combos.get(k);
    if (c) c.plays++;
    else combos.set(k, { r, plays: 1 });
  }
  for (const { r, plays } of combos.values()) {
    const seen = new Set<string>();
    for (const h of rulesFor(rules, { artist: r.ar, track: r.tr, album: r.al }, songKey(r))) {
      let u = ruleUse.get(h.id);
      if (!u) ruleUse.set(h.id, (u = { id: h.id, changes: [], plays: 0, skipped: h.skipped }));
      if (!u.changes.some((c) => c.field === h.field && c.from === h.from && c.to === h.to)) u.changes.push({ field: h.field, from: h.from, to: h.to });
      if (!seen.has(h.id)) {
        seen.add(h.id);
        u.plays += plays;
      }
    }
  }

  // the merges: which groups change this song's plays (what it comes out as without each one)
  const ruled = applyRules(mine, rules);
  const all = fixes ?? [];
  const merged = applyFixes(ruled, all);
  const names = new Set<string>();
  for (const list of [ruled, merged]) for (const r of list) names.add(r.ar.toLowerCase());
  const groups = new Set<string>();
  for (const f of all) {
    const near = f.k === 'artist' ? names.has(f.from) || names.has(f.to.toLowerCase()) : names.has(f.a ?? '') || (!!f.ta && names.has(f.ta.toLowerCase()));
    if (near) groups.add(f.g);
  }
  const merges: MergeUse[] = [];
  for (const g of groups) {
    const without = applyFixes(ruled, all.filter((f) => f.g !== g));
    let plays = 0;
    for (let i = 0; i < merged.length; i++) {
      const a = merged[i];
      const b = without[i];
      if (a.ar !== b.ar || a.tr !== b.tr || a.al !== b.al || a.aa !== b.aa) plays++;
    }
    if (plays) merges.push({ g, fixes: all.filter((f) => f.g === g), plays });
  }
  merges.sort((a, b) => b.plays - a.plays);

  return {
    ways: [...ways.values()].sort((a, b) => b.plays - a.plays),
    rules: [...ruleUse.values()],
    merges,
    keys: [...keys],
    ruled: [...new Map(ruled.map((r) => [`${r.ar.toLowerCase()}\u0000${r.tr.toLowerCase()}`, { ar: r.ar, tr: r.tr }])).values()],
  };
}

/** The song's keys as Last.fm has it, from the library's plays of it (their Last.fm names where they differ). */
export function keysOfPlays(plays: { ar: string; tr: string }[]): Set<string> {
  return new Set(plays.map((p) => `${p.ar.toLowerCase()}\u0000${p.tr.toLowerCase()}`));
}

/**
 * Re-key a song's own settings (its album, its album artist) when it's moved to another artist or
 * title, so they follow it. Returns the fixes with those groups renamed.
 */
export function followMove(fixes: Fix[], from: { artist: string; title: string }, to: { artist: string; title: string }): Fix[] {
  const oldAlbum = songAlbumGroup(from.artist, from.title);
  const oldCredit = songAlbumArtistGroup(from.artist, from.title);
  const a = to.artist.toLowerCase();
  const t = to.title.toLowerCase();
  // whatever was set for where it's going is replaced by what moves with it
  const moving = fixes.some((f) => f.g === oldAlbum || f.g === oldCredit);
  if (!moving) return fixes;
  const newAlbum = songAlbumGroup(to.artist, to.title);
  const newCredit = songAlbumArtistGroup(to.artist, to.title);
  const hasAlbum = fixes.some((f) => f.g === oldAlbum);
  const hasCredit = fixes.some((f) => f.g === oldCredit);
  return fixes
    .filter((f) => !(hasAlbum && f.g === newAlbum) && !(hasCredit && f.g === newCredit))
    .map((f) => {
      if (f.g === oldAlbum) return { ...f, a, t, g: newAlbum, n: `${to.title} · ${to.artist}` };
      if (f.g === oldCredit) return { ...f, a, t, g: newCredit, n: `${to.title} · ${to.artist}` };
      return f;
    });
}

/**
 * Count a song as another artist and title: one move per way the merges see it (so it moves however
 * it's scrobbled, and an earlier move of it is replaced, not stacked). Its own album settings follow.
 */
export function moveSongFixes(fixes: Fix[], report: Pick<SongReport, 'ruled'>, from: { artist: string; title: string }, to: { artist: string; title: string }): Fix[] {
  const pairs = new Set(report.ruled.map((r) => `${r.ar.toLowerCase()}\u0000${r.tr.toLowerCase()}`));
  const g = songMoveId(from.artist, from.title);
  const kept = fixes.filter((f) => !(f.k === 'song' && pairs.has(`${f.a}\u0000${f.from}`)) && f.g !== g);
  const target = `${to.artist.toLowerCase()}\u0000${to.title.toLowerCase()}`;
  const moves = report.ruled.filter((r) => `${r.ar.toLowerCase()}\u0000${r.tr.toLowerCase()}` !== target).map((r) => ({ ...songMoveFix(r.ar, r.tr, to.artist, to.title), g }));
  return followMove([...kept, ...moves], from, to);
}
