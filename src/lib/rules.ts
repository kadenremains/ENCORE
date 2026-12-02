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
  /**
   * replace (default): find and replace in each of `fields`. split: take `fields[0]` apart with named
   * groups, (?<artist>…) (?<track>…) (?<album>…), each setting that name ("Artist - Song" in a song name)
   */
  mode?: 'replace' | 'split';
  /** once this rule changes a name, the rules below it leave that name alone */
  stop?: boolean;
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
const GROUPS = ['artist', 'track', 'album'] as const;

/**
 * Why a pattern can't be used ('' when it can). Plain text always can; a split rule has to name at
 * least one group to put somewhere.
 */
export function patternProblem(find: string, plain = false, mode: Rule['mode'] = 'replace'): string {
  if (!find) return 'Type what to find.';
  if (find.length > MAX_FIND) return `Keep it under ${MAX_FIND} characters.`;
  if (plain && mode !== 'split') return '';
  try {
    new RegExp(find, 'giu');
  } catch (e) {
    return `That pattern doesn't work: ${(e as Error).message.replace(/^Invalid regular expression: (\/.*\/[a-z]*: )?/, '')}`;
  }
  if (mode === 'split' && !GROUPS.some((g) => find.includes(`(?<${g}>`))) return 'Name at least one group: (?<artist>…), (?<track>…) for the song, or (?<album>…).';
  return '';
}

interface Compiled {
  mode: 'replace' | 'split';
  fields: RuleField[];
  re: RegExp;
  /** a regular expression's replacement ($1 and so on), or, for plain text, exactly this */
  replace: string;
  plain: boolean;
  artist?: string;
  stop: boolean;
}

const flags = (r: Pick<Rule, 'matchCase' | 'replaceAll'>) => `${r.replaceAll === false ? '' : 'g'}${r.matchCase ? '' : 'i'}u`;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(rules: Rule[] | undefined): Compiled[] {
  const out: Compiled[] = [];
  for (const r of rules ?? []) {
    const mode = r.mode === 'split' ? 'split' : 'replace';
    if (!r.on || !r.fields.length || patternProblem(r.find, r.plain, mode)) continue;
    out.push({
      mode,
      fields: mode === 'split' ? r.fields.slice(0, 1) : r.fields,
      // (a split takes the first match only: there's one name to take apart)
      re: new RegExp(r.plain && mode !== 'split' ? escapeRe(r.find) : r.find, mode === 'split' ? flags({ ...r, replaceAll: false }) : flags(r)),
      replace: r.replace,
      plain: !!r.plain && mode !== 'split',
      artist: r.artist || undefined,
      stop: !!r.stop,
    });
  }
  return out;
}

type Names = Record<RuleField, string>;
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
function runRules(list: Compiled[], start: Names): Names {
  const v = { ...start };
  const done = new Set<RuleField>();
  for (const c of list) {
    if (c.artist && c.artist !== v.artist.toLowerCase()) continue;
    if (c.mode === 'split') {
      const from = c.fields[0];
      if (done.has(from) || !v[from]) continue;
      c.re.lastIndex = 0;
      const groups = c.re.exec(v[from])?.groups;
      if (!groups) continue;
      for (const g of GROUPS) {
        const part = groups[g] === undefined ? '' : tidy(groups[g]);
        if (!part || done.has(g) || part === v[g]) continue;
        v[g] = part;
        if (c.stop) done.add(g);
      }
      continue;
    }
    for (const f of c.fields) {
      if (done.has(f) || !v[f]) continue;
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
  const cache = new Map<string, Names>();
  let out: StoredScrobble[] | null = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const key = `${r.ar}\u0000${r.tr}\u0000${r.al}`;
    let v = cache.get(key);
    if (!v) cache.set(key, (v = runRules(list, { artist: r.ar, track: r.tr, album: r.al })));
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
  const cache = new Map<string, Names>();
  let out: StoredScrobble[] | null = null;
  for (let i = 0; i < merged.length; i++) {
    const m = merged[i];
    const b = before[i];
    if (m === b) continue;
    const key = `${m.ar}\u0000${m.tr}\u0000${m.al}`;
    let v = cache.get(key);
    if (!v) cache.set(key, (v = runRules(list, { artist: m.ar, track: m.tr, album: m.al })));
    const ar = m.ar !== b.ar ? v.artist : m.ar;
    const tr = m.tr !== b.tr ? v.track : m.tr;
    const al = m.al !== b.al ? v.album : m.al;
    if (ar === m.ar && tr === m.tr && al === m.al) continue;
    out ??= merged.slice();
    out[i] = { ...m, ar, tr, al };
  }
  return out ?? merged;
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
  /** the most-played changes, before → after ("artist: X · song: Y" for a split) */
  examples: { field: RuleField; artist: string; from: string; to: string; plays: number }[];
}

export type RuleShape = Pick<Rule, 'fields' | 'find' | 'replace'> & Partial<Pick<Rule, 'artist' | 'matchCase' | 'replaceAll' | 'plain' | 'mode' | 'stop'>>;

const GROUP_LABEL: Record<RuleField, string> = { artist: 'artist', track: 'song', album: 'album' };
/** What a split made of a name, in words ("artist: X · song: Y"). */
const describeSplit = (before: Names, after: Names) =>
  GROUPS.filter((g) => after[g] !== before[g])
    .map((g) => `${GROUP_LABEL[g]}: ${after[g]}`)
    .join(' · ');

/** What one rule would change in a history (on its own, ignoring the other rules). */
export function previewRule(index: NameIndex, rule: RuleShape, examples = 8): RulePreview {
  const list = compile([{ ...rule, replaceAll: rule.replaceAll !== false, id: '', on: true, at: 0 }]);
  if (!list.length) return { names: 0, plays: 0, examples: [] };
  const hits: RulePreview['examples'] = [];
  let plays = 0;
  for (const field of list[0].fields) {
    for (const x of index[field]) {
      // the name in its own field, with the artist it's by (for "only for artist", and splits)
      const before: Names = { artist: x.artist, track: '', album: '', [field]: x.name };
      const after = runRules(list, before);
      if (GROUPS.every((g) => after[g] === before[g])) continue;
      plays += x.plays;
      hits.push({ field, artist: x.artist, from: x.name, to: list[0].mode === 'split' ? describeSplit(before, after) : after[field], plays: x.plays });
    }
  }
  hits.sort((a, b) => b.plays - a.plays);
  return { names: hits.length, plays, examples: hits.slice(0, examples) };
}

/** One name through one rule, for trying a rule out: the new name, or for a split what it becomes. */
export function tryRule(rule: RuleShape, text: string): string {
  const list = compile([{ ...rule, replaceAll: rule.replaceAll !== false, fields: rule.fields.length ? rule.fields : ['track'], artist: undefined, id: '', on: true, at: 0 }]);
  if (!list.length) return text;
  const field = list[0].fields[0];
  const before: Names = { artist: '', track: '', album: '', [field]: text };
  const after = runRules(list, before);
  if (list[0].mode === 'split') return GROUPS.every((g) => after[g] === before[g]) ? text : describeSplit(before, after);
  return after[field];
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
      ...(x.mode === 'split' ? { mode: 'split' as const } : {}),
      ...(x.stop === true ? { stop: true } : {}),
      replaceAll: x.replaceAll !== false,
      on: x.on,
      ...(typeof x.preset === 'string' ? { preset: x.preset } : {}),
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
    const [rule] = sanitizeRules([
      {
        id: `rule:${now.toString(36)}:${i}`,
        name: typeof x?.name === 'string' ? x.name : undefined,
        fields: named.length ? named : ['track'],
        find,
        replace,
        artist: typeof x?.artist === 'string' ? x.artist : undefined,
        matchCase: x?.matchCase === true || x?.caseSensitive === true,
        plain: x?.plain === true || x?.regex === false,
        mode: x?.mode === 'split' || x?.mode === 'extract' ? 'split' : 'replace',
        stop: x?.stop === true || x?.continueMatching === false,
        replaceAll: x?.replaceAll !== false,
        on: x?.on !== false && x?.enabled !== false,
        at: now,
      },
    ]);
    if (rule && !patternProblem(rule.find, rule.plain, rule.mode)) rules.push(rule);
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
  (a.mode ?? 'replace') === (b.mode ?? 'replace') &&
  a.replaceAll === b.replaceAll;
