import type { StoredScrobble } from './types';

/**
 * Rename rules: find-and-replace on artist, album or song names, for patterns Clean up would
 * otherwise list one by one ("Album - Single", "Song - Remastered 2011"). They apply to the whole
 * history, old plays and new, only in Encore (Last.fm is unchanged), and sync with the other Clean
 * up settings. Presets are ordinary rules with a `preset` id; your own are regular expressions.
 */

export type RuleField = 'artist' | 'album' | 'track';

export interface Rule {
  id: string;
  /** what you call it (optional; the pattern is shown otherwise) */
  name?: string;
  /** the names it applies to */
  fields: RuleField[];
  /** a regular expression */
  find: string;
  /** what a match becomes; `$1` and so on put back what a group matched */
  replace: string;
  /** only for this artist (lowercase), if set */
  artist?: string;
  /** capitals have to match too (off: "single" finds "Single") */
  matchCase?: boolean;
  /** find and replace are plain text, not a regular expression ("(feat. X)" means just that) */
  plain?: boolean;
  /** every match in a name (off: only the first) */
  replaceAll: boolean;
  /** once this rule changes a name, the rules below it leave that name alone */
  stop?: boolean;
  on: boolean;
  /** set on a preset's rules */
  preset?: string;
  /**
   * What this rule leaves alone, lowercase and as Last.fm has it: songs ("artist\u0000song", from a
   * song's settings) and albums' names ("artist\u0000\u0000album", from an album's settings)
   */
  skip?: string[];
  at: number;
}

export interface Preset {
  id: string;
  label: string;
  desc: string;
  rules: Pick<Rule, 'fields' | 'find' | 'replace'>[];
}

export const PRESETS: Preset[] = [
  { id: 'single', label: 'Drop “ - Single”', desc: 'Album names: “Whoa - Single” → “Whoa”', rules: [{ fields: ['album'], find: '\\s*[-–—]\\s*single$|\\s*[([]single[)\\]]$', replace: '' }] },
  { id: 'ep', label: 'Drop “ - EP”', desc: 'Album names: “B4 3 - EP” → “B4 3”', rules: [{ fields: ['album'], find: '\\s*[-–—]\\s*ep$|\\s*[([]ep[)\\]]$', replace: '' }] },
  {
    id: 'deluxe',
    label: 'Drop deluxe / expanded editions',
    desc: 'Album names: “Soda & Syrup (Deluxe)” → “Soda & Syrup”',
    rules: [{ fields: ['album'], find: '\\s*[([][^()[\\]]*\\b(deluxe|expanded|special|anniversary|bonus)\\b[^()[\\]]*[)\\]]$|\\s+[-–—]\\s+[^-–—]*\\b(deluxe|expanded)\\b[^-–—]*$', replace: '' }],
  },
  {
    id: 'remaster',
    label: 'Drop “Remastered”',
    desc: 'Song and album names: “Song - Remastered 2011” → “Song”',
    rules: [
      {
        fields: ['track', 'album'],
        find: '\\s*[-–—]\\s*(\\d{4}\\s+)?remaster(ed)?(\\s+(version|edition))?(\\s+\\d{4})?$|\\s*[([](\\d{4}\\s+)?remaster(ed)?(\\s+(version|edition))?(\\s+\\d{4})?[)\\]]$',
        replace: '',
      },
    ],
  },
];

export const presetRules = (p: Preset, on = true): Rule[] => p.rules.map((r, i) => ({ ...r, id: `preset:${p.id}:${i}`, replaceAll: true, on, preset: p.id, at: Date.now() }));

const MAX_FIND = 300;

/**
 * The pattern as this browser can run it. A rule ignores capitals unless "match case" is on, so a
 * "(?i:…)" group (ignore capitals in here) changes nothing then, but older browsers (Safari before
 * 18.4, Chrome before 125) don't know that syntax and would reject the whole rule. It becomes a
 * plain group, which behaves the same.
 */
export function runnable(find: string, matchCase = false): string {
  return matchCase ? find : find.replace(/(^|[^\\])\(\?i:/g, '$1(?:');
}

/** Why a pattern can't be used ('' when it can). Plain text always can. */
export function patternProblem(find: string, plain = false, matchCase = false): string {
  if (!find) return 'Type what to find.';
  if (find.length > MAX_FIND) return `Keep it under ${MAX_FIND} characters.`;
  if (plain) return '';
  try {
    new RegExp(runnable(find, matchCase), 'giu');
  } catch (e) {
    return `That pattern doesn't work: ${(e as Error).message.replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, '')}`;
  }
  return '';
}

interface Compiled {
  fields: RuleField[];
  re: RegExp;
  /** a regular expression's replacement ($1 and so on), or, for plain text, exactly this */
  replace: string;
  plain: boolean;
  artist?: string;
  stop: boolean;
  /** songs and albums' names it leaves alone (see Rule.skip) */
  skip?: Set<string>;
  id: string;
}

const flags = (r: Pick<Rule, 'matchCase' | 'replaceAll'>) => `${r.replaceAll === false ? '' : 'g'}${r.matchCase ? '' : 'i'}u`;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(rules: Rule[] | undefined): Compiled[] {
  const out: Compiled[] = [];
  for (const r of rules ?? []) {
    if (!r.on || !r.fields.length || patternProblem(r.find, r.plain, r.matchCase)) continue;
    out.push({
      fields: r.fields,
      re: new RegExp(r.plain ? escapeRe(r.find) : runnable(r.find, r.matchCase), flags(r)),
      replace: r.replace,
      plain: !!r.plain,
      artist: r.artist || undefined,
      stop: !!r.stop,
      ...(r.skip?.length ? { skip: new Set(r.skip) } : {}),
      id: r.id,
    });
  }
  return out;
}

export type Names = Record<RuleField, string>;
const tidy = (s: string) => s.replace(/\s{2,}/g, ' ').trim();

/** One replace rule on one name: the new name, or the same one (no match, or it would come out empty). */
function replaceIn(c: Compiled, name: string): string {
  c.re.lastIndex = 0;
  // (plain text goes in as typed: a "$1" in it is just "$1")
  const replaced = c.plain ? name.replace(c.re, () => c.replace) : name.replace(c.re, c.replace);
  // only names the rule matches are touched (spacing tidied where it cut something out)
  if (replaced === name) return name;
  return tidy(replaced) || name;
}

/**
 * An artist / song / album through the rules, strictly top to bottom. "Only for artist" goes by the
 * artist as it is at that point (after any rule above changed it). A rule set to stop shields the
 * names it changed from the rules below it. A rule never empties a name.
 */
function runRules(list: Compiled[], start: Names, song?: string, album?: string): Names {
  const v = { ...start };
  const done = new Set<RuleField>();
  for (const c of list) {
    if (c.artist && c.artist !== v.artist.toLowerCase()) continue;
    if (song && c.skip?.has(song)) continue;
    for (const f of c.fields) {
      if (done.has(f) || !v[f]) continue;
      if (f === 'album' && album && c.skip?.has(album)) continue;
      const next = replaceIn(c, v[f]);
      if (next === v[f]) continue;
      v[f] = next;
      if (c.stop) done.add(f);
    }
  }
  return v;
}

/**
 * The rows with the rules applied: new objects only where a name changes, marked with what Last.fm
 * has (so History can show "was …"). Each distinct artist / song / album combination is worked out
 * once, not once per play.
 */
export function applyRules(rows: StoredScrobble[], rules: Rule[] | undefined): StoredScrobble[] {
  const list = compile(rules);
  if (!list.length) return rows;
  const skips = list.some((c) => c.skip);
  const cache = new Map<string, Names>();
  let out: StoredScrobble[] | null = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const song = skips ? songKey(r) : undefined;
    const album = skips ? albumSkipKey(r) : undefined;
    const key = `${r.ar}\u0000${r.tr}\u0000${r.al}${song ? `\u0000${song}\u0000${album}` : ''}`;
    let v = cache.get(key);
    if (!v) cache.set(key, (v = runRules(list, { artist: r.ar, track: r.tr, album: r.al }, song, album)));
    if (v.artist === r.ar && v.album === r.al && v.track === r.tr) continue;
    out ??= rows.slice();
    out[i] = { ...r, ar: v.artist, al: v.album, tr: v.track, orig: r.orig ?? { ar: r.ar, tr: r.tr, al: r.al, merged: false } };
  }
  return out ?? rows;
}

/**
 * Rules again after Clean up's merges, so a merge made before a rule existed can't undo it ("Bleh -
 * Single"). Only the names a merge changed are touched: running rules twice over the rest would apply
 * a rule like `x → xx` twice and step past "stop".
 */
export function applyRulesAfterMerges(before: StoredScrobble[], merged: StoredScrobble[], rules: Rule[] | undefined): StoredScrobble[] {
  const list = compile(rules);
  if (!list.length || merged === before) return merged;
  const skips = list.some((c) => c.skip);
  const cache = new Map<string, Names>();
  let out: StoredScrobble[] | null = null;
  for (let i = 0; i < merged.length; i++) {
    const m = merged[i];
    const b = before[i];
    if (m === b) continue;
    const song = skips ? songKey(m) : undefined;
    const album = skips ? albumSkipKey(m) : undefined;
    const key = `${m.ar}\u0000${m.tr}\u0000${m.al}${song ? `\u0000${song}\u0000${album}` : ''}`;
    let v = cache.get(key);
    if (!v) cache.set(key, (v = runRules(list, { artist: m.ar, track: m.tr, album: m.al }, song, album)));
    const ar = m.ar !== b.ar ? v.artist : m.ar;
    const tr = m.tr !== b.tr ? v.track : m.tr;
    const al = m.al !== b.al ? v.album : m.al;
    if (ar === m.ar && tr === m.tr && al === m.al) continue;
    out ??= merged.slice();
    out[i] = { ...m, ar, tr, al };
  }
  return out ?? merged;
}

/** A play's song as Last.fm has it ("artist\u0000song", lowercase): what Rule.skip lists. */
export const songKey = (r: Pick<StoredScrobble, 'ar' | 'tr' | 'orig'>) => `${(r.orig ?? r).ar.toLowerCase()}\u0000${(r.orig ?? r).tr.toLowerCase()}`;

/** A play's album as Last.fm has it, for Rule.skip ('' without an album). An empty song in the middle keeps it apart from songs. */
export const albumSkipKey = (r: Pick<StoredScrobble, 'ar' | 'al' | 'orig'>) => ((r.orig ?? r).al ? `${(r.orig ?? r).ar.toLowerCase()}\u0000\u0000${(r.orig ?? r).al.toLowerCase()}` : '');

export interface RuleHit {
  id: string;
  field: RuleField;
  from: string;
  to: string;
  /** left alone: this whole song (from its settings), or its album's name (from the album's settings) */
  skipped?: 'song' | 'album';
}

/**
 * Which rules change these names (one way a song comes in), in order, with what each one does. A rule
 * this song is left out of is listed too (what it would do), marked skipped.
 */
export function rulesFor(rules: Rule[] | undefined, start: Names, song: string, album = ''): RuleHit[] {
  const list = compile(rules);
  const hits: RuleHit[] = [];
  const v = { ...start };
  const done = new Set<RuleField>();
  for (const c of list) {
    if (c.artist && c.artist !== v.artist.toLowerCase()) continue;
    for (const f of c.fields) {
      if (done.has(f) || !v[f]) continue;
      const next = replaceIn(c, v[f]);
      if (next === v[f]) continue;
      const skipped = c.skip?.has(song) ? 'song' : f === 'album' && album && c.skip?.has(album) ? 'album' : undefined;
      hits.push({ id: c.id, field: f, from: v[f], to: next, ...(skipped ? { skipped } : {}) });
      if (skipped) continue;
      v[f] = next;
      if (c.stop) done.add(f);
    }
  }
  return hits;
}

/** Names as they are in a history, for previewing rules: per field, each distinct (artist, name) with its plays. */
export type NameIndex = Record<RuleField, { artist: string; name: string; plays: number }[]>;

export function nameIndex(rows: StoredScrobble[]): NameIndex {
  // per artist: its plays, and its albums' and songs' plays (maps inside maps: no joined-up keys to build per play)
  const byArtist = new Map<string, { plays: number; album: Map<string, number>; track: Map<string, number> }>();
  for (const r of rows) {
    let a = byArtist.get(r.ar);
    if (!a) byArtist.set(r.ar, (a = { plays: 0, album: new Map(), track: new Map() }));
    a.plays++;
    if (r.al) a.album.set(r.al, (a.album.get(r.al) ?? 0) + 1);
    a.track.set(r.tr, (a.track.get(r.tr) ?? 0) + 1);
  }
  const out: NameIndex = { artist: [], album: [], track: [] };
  for (const [artist, a] of byArtist) {
    out.artist.push({ artist, name: artist, plays: a.plays });
    for (const [name, plays] of a.album) out.album.push({ artist, name, plays });
    for (const [name, plays] of a.track) out.track.push({ artist, name, plays });
  }
  return out;
}

export interface RulePreview {
  /** distinct (artist, name) pairs that change */
  names: number;
  plays: number;
  /** the most-played changes, before → after */
  examples: { field: RuleField; artist: string; from: string; to: string; plays: number }[];
}

export type RuleShape = Pick<Rule, 'fields' | 'find' | 'replace'> & Partial<Pick<Rule, 'artist' | 'matchCase' | 'replaceAll' | 'plain' | 'stop'>>;

/** What one rule would change in a history (on its own, ignoring the other rules). */
export function previewRule(index: NameIndex, rule: RuleShape, examples = 8): RulePreview {
  const list = compile([{ ...rule, replaceAll: rule.replaceAll !== false, id: '', on: true, at: 0 }]);
  if (!list.length) return { names: 0, plays: 0, examples: [] };
  const hits: RulePreview['examples'] = [];
  let plays = 0;
  for (const field of list[0].fields) {
    for (const x of index[field]) {
      // the name in its own field, with the artist it's by (for "only for artist")
      const before: Names = { artist: x.artist, track: '', album: '', [field]: x.name };
      const after = runRules(list, before);
      if (after[field] === before[field]) continue;
      plays += x.plays;
      hits.push({ field, artist: x.artist, from: x.name, to: after[field], plays: x.plays });
    }
  }
  hits.sort((a, b) => b.plays - a.plays);
  return { names: hits.length, plays, examples: hits.slice(0, examples) };
}

/** One name through one rule, for trying a rule out: the new name. */
export function tryRule(rule: RuleShape, text: string): string {
  const list = compile([{ ...rule, replaceAll: rule.replaceAll !== false, fields: rule.fields.length ? rule.fields : ['track'], artist: undefined, id: '', on: true, at: 0 }]);
  if (!list.length) return text;
  const field = list[0].fields[0];
  return runRules(list, { artist: '', track: '', album: '', [field]: text })[field];
}

const FIELDS: RuleField[] = ['track', 'album', 'artist'];

/**
 * Rules from storage or another device, kept only if they're well formed. Rules from before a rule
 * could cover several fields (`field: 'album'`) become `fields: ['album']`.
 */
export function sanitizeRules(v: unknown): Rule[] {
  if (!Array.isArray(v)) return [];
  const out: Rule[] = [];
  for (const x of v.slice(0, 200) as (Partial<Rule> & { field?: unknown; mode?: unknown })[]) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || typeof x.find !== 'string' || typeof x.replace !== 'string' || typeof x.on !== 'boolean') continue;
    // (split rules existed briefly; Clean up points those names out instead)
    if (x.mode === 'split') continue;
    const fields = (Array.isArray(x.fields) ? x.fields : [x.field]).filter((f): f is RuleField => FIELDS.includes(f as RuleField));
    if (!fields.length) continue;
    out.push({
      id: x.id,
      ...(typeof x.name === 'string' && x.name.trim() ? { name: x.name.trim().slice(0, 100) } : {}),
      fields: [...new Set(fields)],
      find: x.find.slice(0, MAX_FIND),
      replace: x.replace,
      ...(typeof x.artist === 'string' && x.artist ? { artist: x.artist.toLowerCase() } : {}),
      ...(x.matchCase === true ? { matchCase: true } : {}),
      ...(x.plain === true ? { plain: true } : {}),
      ...(x.stop === true ? { stop: true } : {}),
      replaceAll: x.replaceAll !== false,
      on: x.on,
      ...(typeof x.preset === 'string' ? { preset: x.preset } : {}),
      ...(Array.isArray(x.skip) && x.skip.length ? { skip: x.skip.filter((k): k is string => typeof k === 'string').slice(0, 1000) } : {}),
      at: typeof x.at === 'number' ? x.at : 0,
    });
  }
  return out;
}

/* ---------------- import / export ---------------- */

/** Your own rules (not presets) as text to keep or move: Encore's format. */
export const exportRules = (rules: Rule[]) =>
  JSON.stringify(
    rules.filter((r) => !r.preset).map(({ id: _id, at: _at, preset: _preset, ...r }) => r),
    null,
    2,
  );

const FIELD_NAMES: Record<string, RuleField> = { track: 'track', title: 'track', song: 'track', name: 'track', album: 'album', artist: 'artist', albumartist: 'artist', album_artist: 'artist' };

/**
 * Rules from pasted text: Encore's own export, or the shape other scrobblers' regex exports commonly
 * use (`pattern` / `replacement`, `fields` like title / album / artist / albumArtist, `caseSensitive`,
 * `replaceAll`). Also takes `{ rules: [...] }` or `{ edits: [...] }`. Returns what it understood,
 * and how many entries it couldn't use.
 */
export function importRules(text: string): { rules: Rule[]; skipped: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { rules: [], skipped: 0 };
  }
  const list = Array.isArray(data) ? data : ((data as { rules?: unknown[]; edits?: unknown[] })?.rules ?? (data as { edits?: unknown[] })?.edits ?? []);
  if (!Array.isArray(list)) return { rules: [], skipped: 0 };
  const now = Date.now();
  const rules: Rule[] = [];
  let skipped = 0;
  list.forEach((raw, i) => {
    const x = raw as Record<string, unknown>;
    const find = typeof x?.find === 'string' ? x.find : typeof x?.pattern === 'string' ? x.pattern : typeof x?.search === 'string' ? x.search : '';
    const replace = typeof x?.replace === 'string' ? x.replace : typeof x?.replacement === 'string' ? x.replacement : '';
    const named = (Array.isArray(x?.fields) ? x.fields : typeof x?.field === 'string' ? [x.field] : []).map((f) => FIELD_NAMES[String(f).toLowerCase().replace(/\s+/g, '')]).filter(Boolean);
    // rules that take one name apart into several aren't something Encore does
    const splits = x?.mode === 'split' || x?.mode === 'extract';
    const [rule] = splits ? [] : sanitizeRules([
      {
        id: `rule:${now.toString(36)}:${i}`,
        name: typeof x?.name === 'string' ? x.name : undefined,
        fields: named.length ? named : ['track'],
        find,
        replace,
        artist: typeof x?.artist === 'string' ? x.artist : undefined,
        matchCase: x?.matchCase === true || x?.caseSensitive === true,
        plain: x?.plain === true || x?.regex === false,
        stop: x?.stop === true || x?.continueMatching === false,
        replaceAll: x?.replaceAll !== false,
        on: x?.on !== false && x?.enabled !== false,
        at: now,
      },
    ]);
    if (rule && !patternProblem(rule.find, rule.plain)) rules.push(rule);
    else skipped++;
  });
  return { rules, skipped };
}

/** Two rules that do exactly the same thing (for skipping duplicates on import). */
export const sameRule = (a: Rule, b: Rule) =>
  a.find === b.find &&
  a.replace === b.replace &&
  [...a.fields].sort().join() === [...b.fields].sort().join() &&
  (a.artist ?? '') === (b.artist ?? '') &&
  !!a.matchCase === !!b.matchCase &&
  !!a.plain === !!b.plain &&
  a.replaceAll === b.replaceAll;
