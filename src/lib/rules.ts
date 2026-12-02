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
  on: boolean;
  /** set on a preset's rules */
  preset?: string;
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

/** Why a pattern can't be used ('' when it can). Plain text always can. */
export function patternProblem(find: string, plain = false): string {
  if (!find) return 'Type what to find.';
  if (find.length > MAX_FIND) return `Keep it under ${MAX_FIND} characters.`;
  if (plain) return '';
  try {
    new RegExp(find, 'giu');
    return '';
  } catch (e) {
    return `That pattern doesn't work: ${(e as Error).message.replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, '')}`;
  }
}

interface Compiled {
  fields: RuleField[];
  re: RegExp;
  /** a regular expression's replacement ($1 and so on), or, for plain text, exactly this */
  replace: string;
  plain: boolean;
  artist?: string;
}

const flags = (r: Pick<Rule, 'matchCase' | 'replaceAll'>) => `${r.replaceAll === false ? '' : 'g'}${r.matchCase ? '' : 'i'}u`;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const compile = (rules: Rule[] | undefined): Compiled[] =>
  (rules ?? []).flatMap((r) =>
    r.on && r.fields.length && !patternProblem(r.find, r.plain)
      ? [{ fields: r.fields, re: new RegExp(r.plain ? escapeRe(r.find) : r.find, flags(r)), replace: r.replace, plain: !!r.plain, artist: r.artist || undefined }]
      : [],
  );

/** One name through the rules for its field, in order. A rule that would empty the name is skipped. */
function run(list: Compiled[], name: string, artist: string): string {
  let out = name;
  for (const c of list) {
    if (c.artist && c.artist !== artist) continue;
    c.re.lastIndex = 0;
    // (plain text goes in as typed: a "$1" in it is just "$1")
    const replaced = c.plain ? out.replace(c.re, () => c.replace) : out.replace(c.re, c.replace);
    // only names the rule matches are touched (spacing tidied where it cut something out)
    if (replaced === out) continue;
    const next = replaced.replace(/\s{2,}/g, ' ').trim();
    if (next) out = next;
  }
  return out;
}

/**
 * The rows with the rules applied: new objects only where a name changes, marked with what Last.fm
 * has (so History can show "was …"). Each distinct name is worked out once, not once per play.
 */
export function applyRules(rows: StoredScrobble[], rules: Rule[] | undefined): StoredScrobble[] {
  const all = compile(rules);
  if (!all.length) return rows;
  const by = { artist: all.filter((c) => c.fields.includes('artist')), album: all.filter((c) => c.fields.includes('album')), track: all.filter((c) => c.fields.includes('track')) };
  // a scoped rule depends on the artist too; an unscoped one only on the name
  const scoped = { artist: by.artist.some((c) => c.artist), album: by.album.some((c) => c.artist), track: by.track.some((c) => c.artist) };
  const caches = { artist: new Map<string, string>(), album: new Map<string, string>(), track: new Map<string, string>() };
  const get = (field: RuleField, name: string, artist: string) => {
    if (!by[field].length || !name) return name;
    const key = scoped[field] ? `${artist}\u0000${name}` : name;
    let v = caches[field].get(key);
    if (v === undefined) caches[field].set(key, (v = run(by[field], name, artist)));
    return v;
  };
  let out: StoredScrobble[] | null = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const ar = get('artist', r.ar, r.ar.toLowerCase());
    // album and song rules scoped to an artist go by the artist's name after the artist rules
    const a = ar.toLowerCase();
    const al = get('album', r.al, a);
    const tr = get('track', r.tr, a);
    if (ar === r.ar && al === r.al && tr === r.tr) continue;
    out ??= rows.slice();
    out[i] = { ...r, ar, al, tr, orig: r.orig ?? { ar: r.ar, tr: r.tr, al: r.al, merged: false } };
  }
  return out ?? rows;
}

/** Names as they are in a history, for previewing rules: per field, each distinct (artist, name) with its plays. */
export type NameIndex = Record<RuleField, { artist: string; name: string; plays: number }[]>;

export function nameIndex(rows: StoredScrobble[]): NameIndex {
  const maps = { artist: new Map<string, number>(), album: new Map<string, number>(), track: new Map<string, number>() };
  for (const r of rows) {
    maps.artist.set(`${r.ar}\u0000${r.ar}`, (maps.artist.get(`${r.ar}\u0000${r.ar}`) ?? 0) + 1);
    if (r.al) maps.album.set(`${r.ar}\u0000${r.al}`, (maps.album.get(`${r.ar}\u0000${r.al}`) ?? 0) + 1);
    maps.track.set(`${r.ar}\u0000${r.tr}`, (maps.track.get(`${r.ar}\u0000${r.tr}`) ?? 0) + 1);
  }
  const list = (m: Map<string, number>) =>
    [...m].map(([k, plays]) => {
      const [artist, name] = k.split('\u0000');
      return { artist, name, plays };
    });
  return { artist: list(maps.artist), album: list(maps.album), track: list(maps.track) };
}

export interface RulePreview {
  /** distinct (artist, name) pairs that change */
  names: number;
  plays: number;
  /** the most-played changes, before → after */
  examples: { field: RuleField; artist: string; from: string; to: string; plays: number }[];
}

type RuleShape = Pick<Rule, 'fields' | 'find' | 'replace'> & Partial<Pick<Rule, 'artist' | 'matchCase' | 'replaceAll' | 'plain'>>;

/** What one rule would change in a history (on its own, ignoring the other rules). */
export function previewRule(index: NameIndex, rule: RuleShape, examples = 8): RulePreview {
  const [c] = compile([{ ...rule, replaceAll: rule.replaceAll !== false, id: '', on: true, at: 0 }]);
  if (!c) return { names: 0, plays: 0, examples: [] };
  const hits: RulePreview['examples'] = [];
  let plays = 0;
  for (const field of rule.fields) {
    for (const x of index[field]) {
      const to = run([c], x.name, x.artist.toLowerCase());
      if (to === x.name) continue;
      plays += x.plays;
      hits.push({ field, artist: x.artist, from: x.name, to, plays: x.plays });
    }
  }
  hits.sort((a, b) => b.plays - a.plays);
  return { names: hits.length, plays, examples: hits.slice(0, examples) };
}

/** One name through one rule, for trying a rule out ('' pattern or a broken one: unchanged). */
export function tryRule(rule: RuleShape, text: string): string {
  const [c] = compile([{ ...rule, replaceAll: rule.replaceAll !== false, fields: ['track'], artist: undefined, id: '', on: true, at: 0 }]);
  return c ? run([c], text, '') : text;
}

const FIELDS: RuleField[] = ['track', 'album', 'artist'];

/**
 * Rules from storage or another device, kept only if they're well formed. Rules from before a rule
 * could cover several fields (`field: 'album'`) become `fields: ['album']`.
 */
export function sanitizeRules(v: unknown): Rule[] {
  if (!Array.isArray(v)) return [];
  const out: Rule[] = [];
  for (const x of v.slice(0, 200) as (Partial<Rule> & { field?: unknown })[]) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || typeof x.find !== 'string' || typeof x.replace !== 'string' || typeof x.on !== 'boolean') continue;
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
      replaceAll: x.replaceAll !== false,
      on: x.on,
      ...(typeof x.preset === 'string' ? { preset: x.preset } : {}),
      at: typeof x.at === 'number' ? x.at : 0,
    });
  }
  return out;
}
