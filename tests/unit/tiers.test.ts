import { describe, expect, it } from 'vitest';
import { buildLibrary } from '../../src/lib/library';
import { addItems, addTier, applyPreset, footerLine, headerLine, labelColor, readableOn, editTier, autoTier, clearTier, deleteTier, moveItem, moveTier, newItem, newTierList, nextTop, placeOf, plainName, playsOf, removeItem, resetAll, sanitizeTierList, shufflePool, TIER_PRESETS, topItems } from '../../src/lib/tiers';
import { play } from './helpers';

const lib = () => {
  const rows = [];
  let ts = 1_700_000_000;
  // song i played 10 - i times
  for (let i = 0; i < 8; i++) for (let k = 0; k < 10 - i; k++) rows.push(play(ts++, `Artist ${i % 3}`, `Song ${i}`, `Album ${i}`));
  return buildLibrary(rows, { hideSingles: false });
};

describe('tier lists', () => {
  it('starts from your top songs in a range, unranked, in chart order', () => {
    const items = topItems(lib(), 'track', { preset: 'all' }, 5);
    const list = newTierList('track', { preset: 'all' }, TIER_PRESETS[0], items);
    expect(list.tiers.map((t) => t.label)).toEqual(['S', 'A', 'B', 'C', 'D', 'F']);
    expect(list.pool.map((id) => list.items[id].name)).toEqual(['Song 0', 'Song 1', 'Song 2', 'Song 3', 'Song 4']);
    expect(list.items[list.pool[0]].artist).toBe('Artist 0');
  });

  it('adds only what is not there yet, and the next ones down the chart', () => {
    const l = lib();
    let list = newTierList('track', { preset: 'all' }, TIER_PRESETS[0], topItems(l, 'track', { preset: 'all' }, 3));
    const again = addItems(list, topItems(l, 'track', { preset: 'all' }, 4));
    expect(again.added).toBe(1);
    list = again.list;
    expect(nextTop(l, list, 'track', 2).map((i) => i.name)).toEqual(['Song 4', 'Song 5']);
    // an artist and a typed one go in too
    const mixed = addItems(list, [newItem('artist', 'Artist 1', ''), newItem('custom', 'My demo', '')], list.tiers[1].id);
    expect(mixed.list.tiers[1].items.map((id) => mixed.list.items[id].name)).toEqual(['Artist 1', 'My demo']);
    expect(mixed.list.items[mixed.list.tiers[1].items[0]].artist).toBe('Artist 1');
  });

  it('moves items between tiers and back, reorders, removes, resets', () => {
    const list0 = newTierList('track', { preset: 'all' }, TIER_PRESETS[1], topItems(lib(), 'track', { preset: 'all' }, 4));
    const [a, b, c] = list0.pool;
    const s = list0.tiers[0].id;
    let list = moveItem(list0, a, s);
    list = moveItem(list, b, s, 0);
    expect(list.tiers[0].items).toEqual([b, a]);
    list = moveItem(list, a, s, 0); // reorder within
    expect(list.tiers[0].items).toEqual([a, b]);
    expect(placeOf(list, a)).toBe(s);
    list = moveItem(list, a, 'pool', 0);
    expect(list.pool[0]).toBe(a);
    expect(placeOf(list, a)).toBe('pool');
    list = removeItem(list, c);
    expect(list.items[c]).toBeUndefined();
    expect(placeOf(list, c)).toBeNull();
    expect(moveItem(list, 'nope', s)).toBe(list);
    const reset = resetAll(list);
    expect(reset.tiers.every((t) => !t.items.length)).toBe(true);
    expect(reset.pool[0]).toBe(b);
    expect(clearTier(list, s).tiers[0].items).toEqual([]);
  });

  it('edits the rows: add, move, delete (its items back to unranked)', () => {
    let list = newTierList('track', { preset: 'all' }, TIER_PRESETS[1], topItems(lib(), 'track', { preset: 'all' }, 2));
    list = moveItem(list, list.pool[0], list.tiers[1].id);
    list = addTier(list, 0, 'GOD');
    expect(list.tiers.map((t) => t.label)).toEqual(['GOD', 'S', 'A', 'B', 'C', 'D']);
    expect(new Set(list.tiers.map((t) => t.color)).size).toBe(6);
    list = moveTier(list, list.tiers[0].id, 1);
    expect(list.tiers[1].label).toBe('GOD');
    const a = list.tiers.find((t) => t.label === 'A')!;
    list = deleteTier(list, a.id);
    expect(list.tiers).toHaveLength(5);
    expect(list.pool).toHaveLength(2);
  });

  it('auto-tiers by plays like a pyramid, and keeps custom items unranked', () => {
    const l = lib();
    let list = newTierList('track', { preset: 'all' }, TIER_PRESETS[1], topItems(l, 'track', { preset: 'all' }, 8));
    list = addItems(list, [newItem('custom', 'Upload', '')]).list;
    const plays = playsOf(l, list);
    expect(plays.get(list.pool[0])).toBe(10);
    const tiered = autoTier(shufflePool(list, () => 0.3), plays);
    const counts = tiered.tiers.map((t) => t.items.length);
    expect(counts.reduce((x, y) => x + y)).toBe(8);
    expect(counts[0]).toBeLessThanOrEqual(counts[counts.length - 1]);
    expect(tiered.items[tiered.tiers[0].items[0]].name).toBe('Song 0');
    expect(tiered.pool.map((id) => tiered.items[id].name)).toEqual(['Upload']);
  });

  it('only keeps well-formed tier lists from storage', () => {
    const list = newTierList('album', { preset: 'all' }, TIER_PRESETS[0], topItems(lib(), 'album', { preset: 'all' }, 3));
    expect(sanitizeTierList(JSON.parse(JSON.stringify(list)))).toEqual(list);
    const broken = { ...list, tiers: [{ ...list.tiers[0], items: [list.pool[0], 'ghost'] }], pool: [list.pool[0]] };
    const fixed = sanitizeTierList(broken)!;
    expect(fixed.tiers[0].items).toEqual([list.pool[0]]);
    expect(fixed.pool).toEqual([list.pool[1], list.pool[2]]);
    expect(sanitizeTierList({ nope: 1 })).toBeNull();
  });

  it('swaps in a preset’s tiers, keeping what’s ranked, the rest back to unranked', () => {
    let list = newTierList('track', { preset: 'all' }, TIER_PRESETS[0], topItems(lib(), 'track', { preset: 'all' }, 3));
    list = moveItem(list, list.pool[0], list.tiers[0].id);
    list = moveItem(list, list.pool[0], list.tiers[5].id);
    list = editTier(list, list.tiers[0].id, { textColor: '#ffffff' });
    const five = applyPreset(list, TIER_PRESETS.find((p) => p.id === 'vibes')!);
    expect(five.tiers.map((t) => t.label)).toEqual(['GOATED', 'HARD', 'SOLID', 'MID', 'TRASH']);
    expect(five.tiers[0].items).toEqual(list.tiers[0].items);
    expect(five.tiers[0].textColor).toBeUndefined();
    expect(five.pool).toHaveLength(2);
    expect(editTier(list, list.tiers[0].id, { textColor: undefined }).tiers[0]).not.toHaveProperty('textColor');
  });

  it('readable label text, and the line under the title from what is shown', () => {
    expect(readableOn('#ffff7f')).toBe('#111111');
    expect(readableOn('#123456')).toBe('#ffffff');
    expect(labelColor({ id: 'a', label: 'S', color: '#123456', textColor: '#ff0000', items: [] })).toBe('#ff0000');
    const list = newTierList('album', { preset: 'all' });
    expect(headerLine(list)).toBe('Albums · All time');
    expect(headerLine({ ...list, showRange: false })).toBe('Albums');
    expect(headerLine({ ...list, subtitle: 'Mine', showRange: false })).toBe('Mine');
    expect(headerLine({ ...list, showDesc: false, showRange: false })).toBe('');
    // the bottom of the picture: your name and "made with Encore" on their own switches
    expect(footerLine(list, 'me')).toBe('me · made with Encore');
    expect(footerLine({ ...list, showUser: false }, 'me')).toBe('made with Encore');
    expect(footerLine({ ...list, showMadeWith: false }, 'me')).toBe('me');
    expect(footerLine({ ...list, showMadeWith: false })).toBe('');
    // a list from when one switch covered both
    expect(footerLine(sanitizeTierList({ ...list, showFooter: false })!, 'me')).toBe('');
    const kept = sanitizeTierList(JSON.parse(JSON.stringify({ ...list, showRange: false, captionAt: 'over', board: 'light', labelWidth: 'l', showUser: false, showPool: true, showTitle: false })))!;
    expect([kept.showRange, kept.captionAt, kept.board, kept.labelWidth, kept.showUser, kept.showMadeWith, kept.showPool, kept.showTitle]).toEqual([false, 'over', 'light', 'l', false, undefined, true, false]);
    // the time range isn't part of a name Encore gave
    expect(plainName('Songs tier list · 2026')).toBe('Songs tier list');
    expect(plainName('Best of · 2026')).toBe('Best of · 2026');
  });
});
