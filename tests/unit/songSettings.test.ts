import { describe, expect, it } from 'vitest';
import { tidyNames } from '../../src/lib/tidy';
import { applyRules, applyRulesAfterMerges, sanitizeRules, songKey, type Rule } from '../../src/lib/rules';
import { ANY_ALBUM, applyFixes, type Fix } from '../../src/lib/mismatches';
import { artistMergeFix } from '../../src/lib/artistMerge';
import { followMove, moveSongFixes, songAlbumArtistGroup, songAlbumGroup, songReport } from '../../src/lib/songSettings';
import { buildLibrary, findEntity } from '../../src/lib/library';
import { play } from './helpers';

const rule = (r: Partial<Rule> & Pick<Rule, 'fields' | 'find' | 'replace'>): Rule => ({ id: r.find, replaceAll: true, on: true, at: 0, ...r });
const pipeline = (rows: ReturnType<typeof play>[], rules: Rule[], fixes: Fix[]) => {
  const t = applyRules(tidyNames(rows), rules);
  return applyRulesAfterMerges(t, applyFixes(t, fixes), rules);
};

describe("a song's settings", () => {
  it('a rule can leave one song alone (keyed by how Last.fm has it), before and after merges', () => {
    const rows = [play(1, 'Yeat', 'Bend Ova - Single', 'X'), play(2, 'Yeat', 'Talk - Single', 'Y')];
    const r = rule({ fields: ['track'], find: ' - Single$', replace: '', skip: [songKey(rows[0])] });
    const out = pipeline(rows, [r], []);
    expect(out.map((x) => x.tr)).toEqual(['Bend Ova - Single', 'Talk']);
    // a merge landing on a name the rule changes: still skipped for that song
    const merged = pipeline(rows, [r], [{ k: 'track', a: 'yeat', from: 'bend ova - single', to: 'Bend Ova - Single', fn: 'x', g: 'g', at: 0 }]);
    expect(merged[0].tr).toBe('Bend Ova - Single');
    // kept through storage
    expect(sanitizeRules([r])[0].skip).toEqual(['yeat\u0000bend ova - single']);
  });

  it("sets a song's own album whatever it was scrobbled from, and who the album is credited to", () => {
    const rows = [play(1, 'Drake', 'Treasure', 'Treasure - Single'), play(2, 'Drake', 'Treasure', ''), play(3, 'Drake', 'Other', 'Iceman')];
    const g = songAlbumGroup('Drake', 'Treasure');
    const ga = songAlbumArtistGroup('Drake', 'Treasure');
    const fixes: Fix[] = [
      { k: 'song-album', a: 'drake', t: 'treasure', from: ANY_ALBUM, to: 'Iceman', g, at: 0 },
      { k: 'album-artist', a: 'drake', t: 'treasure', from: '', to: 'OVO', g: ga, at: 0 },
    ];
    const out = pipeline(rows, [], fixes);
    expect(out.map((x) => x.al)).toEqual(['Iceman', 'Iceman', 'Iceman']);
    expect(out.map((x) => x.aa)).toEqual(['OVO', 'OVO', undefined]);
    const lib = buildLibrary(out, { hideSingles: false });
    expect(findEntity(lib, 'track', 'Treasure', 'Drake')).toBeGreaterThanOrEqual(0);
    expect(lib.artists[lib.albums[lib.album[0]].artist].name).toBe('OVO');
    expect(lib.artists[lib.albums[lib.album[2]].artist].name).toBe('Drake');
    // "no album"
    expect(pipeline(rows, [], [{ ...fixes[0], to: '' }]).slice(0, 2).map((x) => x.al)).toEqual(['', '']);
  });

  it('reports how Last.fm has it, the tidy-ups, the rules and the merges that change it', () => {
    const rows = [play(1, 'yeat', 'GET BUSY - Single', 'Get Busy - Single'), play(2, 'Yeat', 'Get Busy - Single', 'Up 2 Më'), play(3, 'Yeat', 'Other', 'Up 2 Më')];
    const tidied = tidyNames(rows);
    const rules = [rule({ fields: ['track', 'album'], find: ' - Single$', replace: '' }), rule({ id: 'unused', fields: ['track'], find: 'zzz', replace: '' })];
    const fixes: Fix[] = [
      { k: 'song-album', a: 'yeat', t: 'get busy', from: 'get busy', to: 'Up 2 Më', g: 'song-albums:1', at: 0 },
      artistMergeFix('Lucky', 'Lucki'),
    ];
    const keys = new Set(['yeat\u0000get busy - single']);
    const rep = songReport(tidied, keys, rules, fixes);
    expect(rep.ways.map((w) => [w.ar, w.tr, w.al, w.plays])).toEqual([
      ['yeat', 'GET BUSY - Single', 'Get Busy - Single', 1],
      ['Yeat', 'Get Busy - Single', 'Up 2 Më', 1],
    ]);
    expect(rep.ways[0].tidy.map((t) => [t.field, t.kind])).toEqual([
      ['artist', 'capitals'],
      ['track', 'capitals'],
    ]);
    expect(rep.rules.map((r) => [r.id, r.plays, r.skipped])).toEqual([[' - Single$', 2, false]]);
    expect(rep.rules[0].changes).toContainEqual({ field: 'album', from: 'Get Busy - Single', to: 'Get Busy' });
    expect(rep.merges.map((m) => [m.g, m.plays])).toEqual([['song-albums:1', 1]]);
    expect(rep.ruled).toEqual([{ ar: 'Yeat', tr: 'Get Busy' }]);

    const skipped = songReport(tidied, keys, [{ ...rules[0], skip: [...keys] }], fixes);
    expect(skipped.rules[0].skipped).toBe(true);
  });

  it('moving a song replaces an earlier move of it, keys by the names merges see, and takes its album settings along', () => {
    const rows = [play(1, 'Lucky', 'Song', 'A'), play(2, 'Lucki', 'Song', 'A')];
    const fixes: Fix[] = [artistMergeFix('Lucky', 'Lucki'), { k: 'song-album', a: 'lucki', t: 'song', from: ANY_ALBUM, to: 'B', g: songAlbumGroup('Lucki', 'Song'), at: 0 }];
    const rep = songReport(tidyNames(rows), new Set(['lucky\u0000song', 'lucki\u0000song']), [], fixes);
    const moved = moveSongFixes(fixes, rep, { artist: 'Lucki', title: 'Song' }, { artist: 'Lil Lucki', title: 'Song!' });
    const out = pipeline(rows, [], moved);
    expect(out.map((x) => `${x.ar}/${x.tr}/${x.al}`)).toEqual(['Lil Lucki/Song!/B', 'Lil Lucki/Song!/B']);
    // and again from its new page: still one move per way it comes in
    const rep2 = songReport(tidyNames(rows), new Set(['lucky\u0000song', 'lucki\u0000song']), [], moved);
    const again = moveSongFixes(moved, rep2, { artist: 'Lil Lucki', title: 'Song!' }, { artist: 'Lucki', title: 'Song 2' });
    expect(again.filter((f) => f.k === 'song')).toHaveLength(2);
    expect(pipeline(rows, [], again).map((x) => `${x.ar}/${x.tr}/${x.al}`)).toEqual(['Lucki/Song 2/B', 'Lucki/Song 2/B']);
    expect(followMove([], { artist: 'a', title: 'b' }, { artist: 'c', title: 'd' })).toEqual([]);
  });
});
