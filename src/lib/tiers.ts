import { findEntity, getStats, type Library } from './library';
import { rangeLabel, resolveRange } from './range';
import type { EntityKind, RangeSpec } from './types';

/*
 * Tier lists: your artists, albums and songs (or anything you type or upload) sorted into rows like
 * S / A / B. Saved inside a project (Project.tiers), so they're kept and synced like wrappeds.
 */

export type TierItemKind = EntityKind | 'custom';

export interface TierPicture {
  src: string;
  zoom: number;
  x: number;
  y: number;
}

export interface TierItem {
  id: string;
  /** 'custom': typed in or uploaded, not from your history */
  kind: TierItemKind;
  /** the artist's, album's or song's real name (what finds its picture and plays) */
  name: string;
  /** its artist (an album's album artist); '' for an artist and most custom items */
  artist: string;
  /** the name as shown, written your way */
  title?: string;
  /** the line under it (the artist) written your way */
  sub?: string;
  /** a picture for this list only */
  pic?: TierPicture;
}

export interface Tier {
  id: string;
  label: string;
  color: string;
  /** the label's text colour (unset: dark or light, whichever reads on the colour) */
  textColor?: string;
  items: string[];
}

/** what each item shows: the picture only, with its name, or with its name and artist */
export type TierShow = 'pic' | 'name' | 'both';
export type TierSize = 's' | 'm' | 'l';
export type TierShape = 'square' | 'rounded' | 'round-artists';
/** where an item's name and artist go: under its picture, or on the bottom of it */
export type TierCaptionAt = 'below' | 'over';
export type TierBoardStyle = 'dark' | 'black' | 'light';

export interface TierList {
  tiers: Tier[];
  /** not ranked yet, in order */
  pool: string[];
  items: Record<string, TierItem>;
  show: TierShow;
  size: TierSize;
  shape: TierShape;
  /** plays (in `range`) on each picture */
  plays: boolean;
  /** what plays count, and where "Add top" picks from */
  range: RangeSpec;
  /** the description under the title (unset: what it's made of, "Songs") */
  subtitle?: string;
  /** what the exported picture includes, picked when you make it (each on unless turned off) */
  showTitle?: boolean;
  showDesc?: boolean;
  showRange?: boolean;
  showUser?: boolean;
  showMadeWith?: boolean;
  /** the picture has what's unranked too (off unless turned on) */
  showPool?: boolean;
  captionAt?: TierCaptionAt;
  labelWidth?: TierSize;
  board?: TierBoardStyle;
  /** what the list started as (for the subtitle and the add panel) */
  kind: EntityKind;
}

export const tid = () => Math.random().toString(36).slice(2, 10);

/* ---------------- tiers ---------------- */

export const TIER_COLORS = ['#ff7f7f', '#ffbf7f', '#ffdf7f', '#ffff7f', '#bfff7f', '#7fff7f', '#7fffff', '#7fbfff', '#7f7fff', '#ff7fff', '#bf7fbf', '#3b3b3b', '#cfcfcf'];

export interface TierPreset {
  id: string;
  name: string;
  labels: string[];
  colors?: string[];
}

export const TIER_PRESETS: TierPreset[] = [
  { id: 'sf', name: 'S to F', labels: ['S', 'A', 'B', 'C', 'D', 'F'], colors: ['#ff7f7f', '#ffbf7f', '#ffdf7f', '#ffff7f', '#bfff7f', '#7fbfff'] },
  { id: 'sd', name: 'S to D', labels: ['S', 'A', 'B', 'C', 'D'] },
  { id: 'vibes', name: 'Goated to trash', labels: ['GOATED', 'HARD', 'SOLID', 'MID', 'TRASH'], colors: ['#ff7f7f', '#ffbf7f', '#ffff7f', '#bfff7f', '#7fbfff'] },
  { id: 'plays', name: 'How often', labels: ['ON REPEAT', 'OFTEN', 'SOMETIMES', 'RARELY', 'NEVER AGAIN'], colors: ['#ff7fff', '#ff7f7f', '#ffdf7f', '#7fff7f', '#7fbfff'] },
  { id: 'num', name: '1 to 5', labels: ['1', '2', '3', '4', '5'], colors: ['#7fff7f', '#bfff7f', '#ffff7f', '#ffbf7f', '#ff7f7f'] },
];

export const makeTiers = (preset: TierPreset): Tier[] => preset.labels.map((label, i) => ({ id: tid(), label, color: preset.colors?.[i] ?? TIER_COLORS[i % TIER_COLORS.length], items: [] }));

export function newTierList(kind: EntityKind, range: RangeSpec, preset: TierPreset = TIER_PRESETS[0], items: TierItem[] = []): TierList {
  return {
    tiers: makeTiers(preset),
    pool: items.map((i) => i.id),
    items: Object.fromEntries(items.map((i) => [i.id, i])),
    show: kind === 'artist' ? 'name' : 'both',
    size: 'm',
    shape: 'round-artists',
    plays: false,
    range,
    kind,
  };
}

/* ---------------- items ---------------- */

/** One artist, album or song (or custom item) only once per list. */
export const itemKey = (i: Pick<TierItem, 'kind' | 'name' | 'artist'>) => `${i.kind}\u0000${i.name.toLowerCase()}\u0000${i.artist.toLowerCase()}`;

export const newItem = (kind: TierItemKind, name: string, artist: string, extra: Partial<TierItem> = {}): TierItem => ({ id: tid(), kind, name, artist: kind === 'artist' ? name : artist, ...extra });

/** Your top `n` (skipping `offset`) of a kind in a time range, as items. */
export function topItems(lib: Library, kind: EntityKind, range: RangeSpec, n: number, offset = 0): TierItem[] {
  return getStats(lib, resolveRange(range))
    .top(kind, n, { offset })
    .map((r) => newItem(kind, r.name, r.artist));
}

/** Items not in the list yet (the rest are already there). */
export function addItems(list: TierList, items: TierItem[], to: 'pool' | string = 'pool'): { list: TierList; added: number } {
  const have = new Set(Object.values(list.items).map(itemKey));
  const fresh: TierItem[] = [];
  for (const it of items) {
    const k = itemKey(it);
    if (have.has(k)) continue;
    have.add(k);
    fresh.push(it);
  }
  if (!fresh.length) return { list, added: 0 };
  const ids = fresh.map((i) => i.id);
  const next: TierList = { ...list, items: { ...list.items, ...Object.fromEntries(fresh.map((i) => [i.id, i])) } };
  if (to === 'pool') next.pool = [...list.pool, ...ids];
  else next.tiers = list.tiers.map((t) => (t.id === to ? { ...t, items: [...t.items, ...ids] } : t));
  return { list: next, added: fresh.length };
}

/** The top `n` not in the list yet, going further down your chart past what's already there. */
export function nextTop(lib: Library, list: TierList, kind: EntityKind, n: number): TierItem[] {
  const have = new Set(Object.values(list.items).map(itemKey));
  const all = topItems(lib, kind, list.range, n + have.size);
  return all.filter((i) => !have.has(itemKey(i))).slice(0, n);
}

/** Where an item is: a tier's id or 'pool' (null when it isn't in the list). */
export function placeOf(list: TierList, id: string): string | null {
  if (list.pool.includes(id)) return 'pool';
  return list.tiers.find((t) => t.items.includes(id))?.id ?? null;
}

const without = (list: TierList, id: string): TierList => ({
  ...list,
  pool: list.pool.filter((x) => x !== id),
  tiers: list.tiers.map((t) => (t.items.includes(id) ? { ...t, items: t.items.filter((x) => x !== id) } : t)),
});

/** Move an item into a tier (or the pool) at `index` (the end when left out). */
export function moveItem(list: TierList, id: string, to: string, index?: number): TierList {
  if (!list.items[id]) return list;
  const out = without(list, id);
  const put = (arr: string[]) => {
    const a = arr.slice();
    a.splice(index === undefined ? a.length : Math.max(0, Math.min(index, a.length)), 0, id);
    return a;
  };
  if (to === 'pool') return { ...out, pool: put(out.pool) };
  if (!out.tiers.some((t) => t.id === to)) return list;
  return { ...out, tiers: out.tiers.map((t) => (t.id === to ? { ...t, items: put(t.items) } : t)) };
}

export function removeItem(list: TierList, id: string): TierList {
  const out = without(list, id);
  const items = { ...out.items };
  delete items[id];
  return { ...out, items };
}

/** Everything back to unranked (in the order it was ranked, best first). */
export const resetAll = (list: TierList): TierList => ({ ...list, pool: [...list.tiers.flatMap((t) => t.items), ...list.pool], tiers: list.tiers.map((t) => ({ ...t, items: [] })) });

/** One tier's items back to unranked. */
export const clearTier = (list: TierList, tierId: string): TierList => {
  const t = list.tiers.find((x) => x.id === tierId);
  if (!t?.items.length) return list;
  return { ...list, pool: [...t.items, ...list.pool], tiers: list.tiers.map((x) => (x.id === tierId ? { ...x, items: [] } : x)) };
};

export function shufflePool(list: TierList, rand = Math.random): TierList {
  const a = list.pool.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return { ...list, pool: a };
}

/* ---------------- tier rows ---------------- */

export function addTier(list: TierList, at: number, label = 'NEW'): TierList {
  const tiers = list.tiers.slice();
  const used = new Set(tiers.map((t) => t.color));
  tiers.splice(at, 0, { id: tid(), label, color: TIER_COLORS.find((c) => !used.has(c)) ?? TIER_COLORS[0], items: [] });
  return { ...list, tiers };
}

/** Delete a tier: its items go back to unranked. */
export function deleteTier(list: TierList, tierId: string): TierList {
  const t = list.tiers.find((x) => x.id === tierId);
  if (!t) return list;
  return { ...list, pool: [...t.items, ...list.pool], tiers: list.tiers.filter((x) => x.id !== tierId) };
}

export function moveTier(list: TierList, tierId: string, by: -1 | 1): TierList {
  const i = list.tiers.findIndex((t) => t.id === tierId);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.tiers.length) return list;
  const tiers = list.tiers.slice();
  [tiers[i], tiers[j]] = [tiers[j], tiers[i]];
  return { ...list, tiers };
}

export const editTier = (list: TierList, tierId: string, patch: Partial<Pick<Tier, 'label' | 'color' | 'textColor'>>): TierList => ({
  ...list,
  tiers: list.tiers.map((t) => {
    if (t.id !== tierId) return t;
    const next = { ...t, ...patch };
    if (next.textColor === undefined) delete next.textColor;
    return next;
  }),
});

/* ---------------- plays ---------------- */

/** Each item's plays in the list's range (custom items and ones not in your history: 0). */
export function playsOf(lib: Library, list: TierList): Map<string, number> {
  const stats = getStats(lib, resolveRange(list.range));
  const maps = { artist: stats.rankMap('artist'), album: stats.rankMap('album'), track: stats.rankMap('track') };
  const out = new Map<string, number>();
  for (const it of Object.values(list.items)) {
    if (it.kind === 'custom') {
      out.set(it.id, 0);
      continue;
    }
    const idx = findEntity(lib, it.kind, it.name, it.artist);
    out.set(it.id, idx >= 0 ? (maps[it.kind].get(idx)?.count ?? 0) : 0);
  }
  return out;
}

/**
 * A starting point: every item placed by its plays, most played in the top tier. Tiers fill like a
 * pyramid (fewer at the top), so S isn't half the list. Custom items stay unranked.
 */
export function autoTier(list: TierList, plays: Map<string, number>): TierList {
  const all = [...list.tiers.flatMap((t) => t.items), ...list.pool];
  const ranked = all.filter((id) => list.items[id]?.kind !== 'custom').sort((a, b) => (plays.get(b) ?? 0) - (plays.get(a) ?? 0));
  const rest = all.filter((id) => list.items[id]?.kind === 'custom');
  const n = list.tiers.length;
  if (!n) return list;
  // tier i gets a share growing with i: 1, 2, 3, … (the last one takes what's left)
  const weights = list.tiers.map((_, i) => i + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const tiers = list.tiers.map((t) => ({ ...t, items: [] as string[] }));
  let at = 0;
  for (let i = 0; i < n; i++) {
    const take = i === n - 1 ? ranked.length - at : Math.round((ranked.length * weights[i]) / total);
    tiers[i].items = ranked.slice(at, at + take);
    at += take;
  }
  return { ...list, tiers, pool: rest };
}

/* ---------------- shown text ---------------- */

export const shownName = (it: TierItem) => it.title ?? it.name;
export function shownSub(it: TierItem): string {
  if (it.sub !== undefined) return it.sub;
  return it.kind === 'artist' ? '' : it.artist;
}

export const KIND_PLURAL: Record<EntityKind, string> = { artist: 'Artists', album: 'Albums', track: 'Songs' };

/** A tier list from storage or another device, kept only if it's well formed (bad parts dropped). */
export function sanitizeTierList(v: unknown): TierList | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Partial<TierList>;
  if (!Array.isArray(x.tiers) || !Array.isArray(x.pool) || !x.items || typeof x.items !== 'object') return null;
  const items: Record<string, TierItem> = {};
  for (const [id, it] of Object.entries(x.items as Record<string, Partial<TierItem>>)) {
    if (!it || typeof it.name !== 'string' || typeof it.artist !== 'string' || !['artist', 'album', 'track', 'custom'].includes(it.kind as string)) continue;
    items[id] = { ...(it as TierItem), id };
  }
  const seen = new Set<string>();
  const keep = (ids: unknown) => (Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && !!items[id] && !seen.has(id) && !!seen.add(id)) : []);
  const tiers = x.tiers
    .filter((t): t is Tier => !!t && typeof t === 'object' && typeof t.id === 'string')
    .map((t) => ({
      id: t.id,
      label: typeof t.label === 'string' ? t.label : '',
      color: typeof t.color === 'string' ? t.color : TIER_COLORS[0],
      ...(typeof t.textColor === 'string' ? { textColor: t.textColor } : {}),
      items: keep(t.items),
    }));
  const pool = keep(x.pool);
  // items in no row at all: back to unranked
  for (const id of Object.keys(items)) if (!seen.has(id)) pool.push(id);
  return {
    tiers,
    pool,
    items,
    show: x.show === 'pic' || x.show === 'name' ? x.show : 'both',
    size: x.size === 's' || x.size === 'l' ? x.size : 'm',
    shape: x.shape === 'square' || x.shape === 'rounded' ? x.shape : 'round-artists',
    plays: x.plays === true,
    range: x.range && typeof x.range === 'object' ? x.range : { preset: 'all' },
    ...(typeof x.subtitle === 'string' ? { subtitle: x.subtitle } : {}),
    ...(x.showTitle === false ? { showTitle: false } : {}),
    ...(x.showDesc === false ? { showDesc: false } : {}),
    ...(x.showRange === false ? { showRange: false } : {}),
    // (one switch for both, in lists from before 3.5)
    ...(x.showUser === false || (x as { showFooter?: boolean }).showFooter === false ? { showUser: false } : {}),
    ...(x.showMadeWith === false || (x as { showFooter?: boolean }).showFooter === false ? { showMadeWith: false } : {}),
    ...(x.showPool === true ? { showPool: true } : {}),
    ...(x.captionAt === 'over' ? { captionAt: 'over' as const } : {}),
    ...(x.labelWidth === 's' || x.labelWidth === 'l' ? { labelWidth: x.labelWidth } : {}),
    ...(x.board === 'black' || x.board === 'light' ? { board: x.board } : {}),
    kind: x.kind === 'artist' || x.kind === 'album' ? x.kind : 'track',
  };
}

/* ---------------- looks ---------------- */

/** Dark text on a light colour, light text on a dark one. */
export function readableOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#111111';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.25 ? '#111111' : '#ffffff';
}

export const labelColor = (t: Tier) => t.textColor ?? readableOn(t.color);

/**
 * A list's name without the time range new ones used to get in it ("Songs tier list · 2026"): the
 * range has its own line, which can be turned off.
 */
export const plainName = (name: string) => name.replace(/^((?:Songs|Albums|Artists) tier list) · .+$/, '$1');

/** The line under the title: the description and the time range, each only if it's shown. */
export function headerLine(list: TierList, firstScrobble?: number): string {
  const parts: string[] = [];
  if (list.showDesc !== false) {
    const d = list.subtitle ?? KIND_PLURAL[list.kind];
    if (d.trim()) parts.push(d.trim());
  }
  if (list.showRange !== false) parts.push(rangeLabel(list.range, resolveRange(list.range), firstScrobble));
  return parts.join(' · ');
}

/** The line at the bottom of the picture: whose list it is, and what made it, each only if it's shown. */
export const footerLine = (list: TierList, username?: string): string => [list.showUser !== false && username, list.showMadeWith !== false && 'made with Encore'].filter(Boolean).join(' · ');

/**
 * The rows from a preset, keeping what's ranked: row 1 stays row 1 (with the preset's label and
 * colour), new rows are added at the bottom, and the items of rows the preset doesn't have go back
 * to unranked.
 */
export function applyPreset(list: TierList, preset: TierPreset): TierList {
  const fresh = makeTiers(preset);
  const tiers = fresh.map((t, i) => (list.tiers[i] ? { ...list.tiers[i], label: t.label, color: t.color, textColor: undefined } : t)).map((t) => {
    const { textColor, ...rest } = t;
    return textColor ? t : rest;
  });
  const dropped = list.tiers.slice(fresh.length).flatMap((t) => t.items);
  return { ...list, tiers, pool: [...dropped, ...list.pool] };
}
