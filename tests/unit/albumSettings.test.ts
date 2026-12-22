import { describe, expect, it } from 'vitest';
import { tidyNames } from '../../src/lib/tidy';
import { applyRules, applyRulesAfterMerges, sanitizeRules, type Rule } from '../../src/lib/rules';
import { ANY_ALBUM, applyFixes, type Fix } from '../../src/lib/mismatches';
import { addToAlbum, albumFixes, albumGroup, albumOfKeys, albumReport, keysOfAlbum, takeOffAlbum } from '../../src/lib/albumSettings';
import { songAlbumGroup, songReport } from '../../src/lib/songSettings';
import { buildLibrary, findEntity, type AlbumArtistList } from '../../src/lib/library';
import { play } from './helpers';

const rule = (r: Partial<Rule> & Pick<Rule, 'fields' | 'find' | 'replace'>): Rule => ({ id: r.find, replaceAll: true, on: true, at: 0, ...r });
type Rows = ReturnType<typeof play>[];
/** What the store does: tidy, rules, merges, rules again, build (with Last.fm's names kept for each play). */
function build(rows: Rows, rules: Rule[], fixes: Fix[], albumArtists?: AlbumArtistList) {
  const t = applyRules(tidyNames(rows), rules);
  const out = applyRulesAfterMerges(t, applyFixes(t, fixes), rules);
  const lib = buildLibrary(out, { hideSingles: false, albumArtists });
  lib.orig = new Map();
  out.forEach((r, i) => {
    if (!r.orig) return;
    const o = r.orig;
    lib.orig!.set(i, { merged: o.merged, ...(o.ar !== r.ar ? { ar: o.ar } : {}), ...(o.tr !== r.tr ? { tr: o.tr } : {}), ...(o.al !== r.al ? { al: o.al } : {}) });
  });
  return { lib, out };
}
const albums = (lib: ReturnType<typeof build>['lib']) => {
  const n = new Map<string, number>();
  for (let i = 0; i < lib.n; i++) {
    const al = lib.albums[lib.album[i]];
    const k = al ? `${al.name} / ${lib.artists[al.artist].name}` : '-';
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return Object.fromEntries(n);
};
const reportOf = (rows: Rows, rules: Rule[], fixes: Fix[], artist: string, name: string, aa?: AlbumArtistList) => {
  const { lib } = build(rows, rules, fixes, aa);
  const idx = findEntity(lib, 'album', name, artist);
  expect(idx).toBeGreaterThanOrEqual(0);
  return albumReport(tidyNames(rows), keysOfAlbum(lib, idx), rules, fixes);
};

describe("an album's settings", () => {
  const tape: AlbumArtistList = [['Tape', 'DJ Holiday', 3]];
  const rows = [play(1, 'Lucki', 'One', 'Tape'), play(2, 'Lucki', 'Two', 'Tape'), play(3, 'Future', 'Three', 'Tape'), play(4, 'Future', 'Own', 'DS2'), play(5, 'Future', 'Own 2', 'DS2')];

  it('renames an album for every artist on it, keeping it one album under its album artist, and undoes as one', () => {
    expect(albums(build(rows, [], [], tape).lib)).toEqual({ 'Tape / DJ Holiday': 3, 'DS2 / Future': 2 });
    const rep = reportOf(rows, [], [], 'DJ Holiday', 'Tape', tape);
    expect(rep.ways.map((w) => [w.ar, w.al, w.songs, w.plays])).toEqual([
      ['Lucki', 'Tape', 2, 2],
      ['Future', 'Tape', 1, 1],
    ]);
    const fixes = albumFixes([], rep.names, { artist: 'DJ Holiday', name: 'Tape' }, { artist: 'DJ Holiday', name: 'The Tape' });
    expect(new Set(fixes.map((f) => f.g))).toEqual(new Set([albumGroup('DJ Holiday', 'Tape')]));
    expect(albums(build(rows, [], fixes, tape).lib)).toEqual({ 'The Tape / DJ Holiday': 3, 'DS2 / Future': 2 });
    // and back to its first name from its new page
    const rep2 = reportOf(rows, [], fixes, 'DJ Holiday', 'The Tape', tape);
    expect(rep2.merges.map((m) => m.plays)).toEqual([3]);
    const back = albumFixes(fixes, rep2.names, { artist: 'DJ Holiday', name: 'The Tape' }, { artist: 'DJ Holiday', name: 'Tape' });
    expect(albums(build(rows, [], back, tape).lib)).toEqual({ 'Tape / DJ Holiday': 3, 'DS2 / Future': 2 });
  });

  it('credits it to someone else, joins it into another album, or into none', () => {
    const { names } = reportOf(rows, [], [], 'DJ Holiday', 'Tape', tape);
    const from = { artist: 'DJ Holiday', name: 'Tape' };
    expect(albums(build(rows, [], albumFixes([], names, from, { artist: 'Lucki', name: 'Tape' }), tape).lib)).toEqual({ 'Tape / Lucki': 3, 'DS2 / Future': 2 });
    expect(albums(build(rows, [], albumFixes([], names, from, { artist: 'Future', name: 'DS2' }, true), tape).lib)).toEqual({ 'DS2 / Future': 5 });
    expect(albums(build(rows, [], albumFixes([], names, from, { artist: 'DJ Holiday', name: '' }), tape).lib)).toEqual({ '-': 3, 'DS2 / Future': 2 });
  });

  it('takes songs pinned to it along, and leaves songs merged off it where they are', () => {
    const song = (t: string, from: string, to: string, g: string): Fix => ({ k: 'song-album', a: 'future', t, from, to, g, at: 0 });
    const fixes = [song('loose', ANY_ALBUM, 'DS2', songAlbumGroup('Future', 'Loose')), song('moved', 'ds2', 'Beast Mode', 'song-albums:x')];
    const more = [...rows, play(6, 'Future', 'Loose', ''), play(7, 'Future', 'Moved', 'DS2'), play(8, 'Future', 'Beast', 'Beast Mode')];
    const { names } = reportOf(more, [], fixes, 'Future', 'DS2', tape);
    const all = albumFixes(fixes, names, { artist: 'Future', name: 'DS2' }, { artist: 'Future', name: 'Dirty Sprite 2' });
    expect(albums(build(more, [], all, tape).lib)).toEqual({ 'Tape / DJ Holiday': 3, 'Dirty Sprite 2 / Future': 3, 'Beast Mode / Future': 2 });
  });

  it('keeps the cover on a rename, not when joining another album', () => {
    const withPic = [{ ...play(1, 'Future', 'Own', 'DS2'), img: 'pic' }];
    const names = [{ ar: 'Future', al: 'DS2' }];
    const to = { artist: 'Future', name: 'X' };
    const from = { artist: 'Future', name: 'DS2' };
    expect(applyFixes(withPic, albumFixes([], names, from, to))[0].img).toBe('pic');
    expect(applyFixes(withPic, albumFixes([], names, from, to, true))[0].img).toBeUndefined();
  });

  it('adds songs, takes them off, and lists the ones taken off', () => {
    const more = [...rows, play(6, 'Lucki', 'Loose', '')];
    const added = addToAlbum([], [{ artist: 'Lucki', title: 'Loose' }], { artist: 'DJ Holiday', name: 'Tape' });
    expect(albums(build(more, [], added, tape).lib)).toEqual({ 'Tape / DJ Holiday': 4, 'DS2 / Future': 2 });
    expect(takeOffAlbum(added, { artist: 'Lucki', title: 'Loose' })).toEqual([]);
    const off = takeOffAlbum([], { artist: 'Lucki', title: 'Two' });
    expect(albums(build(more, [], off, tape).lib)).toEqual({ 'Tape / DJ Holiday': 2, 'DS2 / Future': 2, '-': 2 });
    expect(reportOf(more, [], off, 'DJ Holiday', 'Tape', tape).away).toEqual([{ artist: 'Lucki', title: 'Two', plays: 1, to: '' }]);
    // the same thing from the song's side
    expect(songReport(tidyNames(more), new Set(['lucki\u0000two']), [], off).merges.map((m) => m.g)).toEqual([songAlbumGroup('Lucki', 'Two')]);
  });

  it("a rule can leave just this album's name alone", () => {
    const ep = [play(1, 'Yeat', 'A (Deluxe)', 'Lyfë (Deluxe)'), play(2, 'Yeat', 'B', 'Lyfë (Deluxe)'), play(3, 'Yeat', 'C', '2 Alivë (Deluxe)')];
    const r = rule({ fields: ['album', 'track'], find: ' \\(Deluxe\\)$', replace: '' });
    const rep = reportOf(ep, [r], [], 'Yeat', 'Lyfë');
    expect(rep.rules).toEqual([{ id: r.id, changes: [{ field: 'album', from: 'Lyfë (Deluxe)', to: 'Lyfë' }], plays: 2, skipped: false }]);
    const skip = sanitizeRules([{ ...r, skip: rep.skipKeys }]);
    const { out, lib } = build(ep, skip, []);
    expect(out.map((x) => `${x.tr}/${x.al}`)).toEqual(['A/Lyfë (Deluxe)', 'B/Lyfë (Deluxe)', 'C/2 Alivë']);
    expect(reportOf(ep, skip, [], 'Yeat', 'Lyfë (Deluxe)').rules[0].skipped).toBe(true);
    // its songs still say so, without being left out themselves
    const s = songReport(tidyNames(ep), new Set(['yeat\u0000a (deluxe)']), skip, []).rules[0];
    expect(s.skipped).toBe(false);
    expect(s.changes.map((c) => [c.field, !!c.off])).toEqual([['album', true], ['track', false]]);
    // followed to its new name
    const before = build(ep, [r], []).lib;
    expect(albumOfKeys(lib, keysOfAlbum(before, findEntity(before, 'album', 'Lyfë', 'Yeat')))).toEqual({ name: 'Lyfë (Deluxe)', artist: 'Yeat' });
  });
});
