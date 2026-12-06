import { describe, expect, it } from 'vitest';
import { decodeName, findBatches, tidyNames } from '../../src/lib/tidy';
import { applyRules, applyRulesAfterMerges, nameIndex, previewRule, tryRule, importRules, exportRules, patternProblem, type Rule } from '../../src/lib/rules';
import { applyFixes, norm, type Fix } from '../../src/lib/mismatches';
import { parseImport, importRows } from '../../src/lib/imports';
import { at, play } from './helpers';

const rule = (r: Partial<Rule> & Pick<Rule, 'fields' | 'find' | 'replace'>): Rule => ({ id: r.find, replaceAll: true, on: true, at: 0, ...r });

describe('tidying names', () => {
  it('decodes escapes some scrobblers leave in', () => {
    expect(decodeName('Soda &amp; Syrup')).toBe('Soda & Syrup');
    expect(decodeName('Beyonc\\u00e9')).toBe('Beyoncé');
    expect(decodeName('Fine & dandy')).toBe('Fine & dandy');
  });

  it('joins names that differ only in capitals under the newest spelling, per artist', () => {
    const rows = [play(1, 'Yeat', 'GET BUSY', 'Up 2 Më'), play(2, 'yeat', 'Get Busy', 'Up 2 Më'), play(3, 'Other', 'get busy')];
    const out = tidyNames(rows);
    expect(out.slice(0, 2).map((r) => `${r.ar}/${r.tr}`)).toEqual(['yeat/Get Busy', 'yeat/Get Busy']);
    // another artist's song of the same name is left alone
    expect(out[2].tr).toBe('get busy');
    // the change is marked, so History can show what Last.fm has
    expect(out[0].orig).toMatchObject({ ar: 'Yeat', tr: 'GET BUSY' });
  });

  it('finds batch-scrobbled runs, and leaves them out only when asked', () => {
    const t = at(2024, 5, 1);
    const rows = [play(t, 'A', '1'), ...[0, 5, 10, 15, 20].map((s) => play(t + 1000 + s, 'B', `s${s}`)), play(t + 5000, 'C', '2')];
    const kept = findBatches(rows, false);
    expect(kept.batches.total).toBe(5);
    expect(kept.rows).toHaveLength(7);
    expect(findBatches(rows, true).rows.map((r) => r.ar)).toEqual(['A', 'C']);
  });
});

describe('rename rules', () => {
  const single = rule({ fields: ['album'], find: ' - Single$', replace: '' });

  it('rewrite names in the fields they name', () => {
    const [r] = applyRules([play(1, 'X', 'Song - Single', 'Song - Single')], [single]);
    expect(r).toMatchObject({ tr: 'Song - Single', al: 'Song' });
  });

  it('can be plain text, case-sensitive, or for one artist only', () => {
    expect(tryRule({ fields: ['track'], find: '(feat. X)', replace: '', plain: true }, 'Song (feat. X)')).toBe('Song'); // and the space left behind is trimmed
    expect(tryRule({ fields: ['track'], find: 'single', replace: 'S', matchCase: true }, 'Single')).toBe('Single');
    const only = rule({ fields: ['track'], find: 'a', replace: 'b', artist: 'yeat' });
    const out = applyRules([play(1, 'Yeat', 'a'), play(2, 'Ken', 'a')], [only]);
    expect(out.map((r) => r.tr)).toEqual(['b', 'a']);
  });

  it('skip rules that are switched off, and stop when a rule says so', () => {
    const off = { ...single, on: false };
    expect(applyRules([play(1, 'X', 't', 'A - Single')], [off])[0].al).toBe('A - Single');
    const first = rule({ fields: ['track'], find: 'a', replace: 'b', stop: true });
    const second = rule({ fields: ['track'], find: 'b', replace: 'c' });
    expect(applyRules([play(1, 'X', 'a'), play(2, 'X', 'b')], [first, second]).map((r) => r.tr)).toEqual(['b', 'c']);
  });

  it('flag broken patterns instead of crashing', () => {
    expect(patternProblem('(')).not.toBe('');
    expect(patternProblem('ok')).toBe('');
    expect(() => applyRules([play(1, 'X', 'a')], [rule({ fields: ['track'], find: '(', replace: '' })])).not.toThrow();
  });

  it('preview what they would change, most-played first', () => {
    const rows = [play(1, 'X', 'a', 'One - Single'), play(2, 'X', 'b', 'One - Single'), play(3, 'Y', 'c', 'Two - Single'), play(4, 'Y', 'd', 'Album')];
    const p = previewRule(nameIndex(rows), single);
    expect(p).toMatchObject({ names: 2, plays: 3 });
    expect(p.examples[0]).toMatchObject({ from: 'One - Single', to: 'One', plays: 2 });
  });

  it('survive an export and import', () => {
    const rules = [single, rule({ fields: ['track', 'album'], find: 'x', replace: 'y', artist: 'z', plain: true })];
    const back = importRules(exportRules(rules));
    expect(back.skipped).toBe(0);
    expect(back.rules.map((r) => [r.fields, r.find, r.replace, r.artist ?? null, !!r.plain])).toEqual(rules.map((r) => [r.fields, r.find, r.replace, r.artist ?? null, !!r.plain]));
  });

  it('get the last word after merges', () => {
    const before = [play(1, 'X', 't', 'Bleh')];
    const merged = applyFixes(before, [{ k: 'album', a: 'x', from: 'bleh', to: 'Bleh - Single', g: 'g', at: 0 }]);
    expect(merged[0].al).toBe('Bleh - Single');
    expect(applyRulesAfterMerges(before, merged, [single])[0].al).toBe('Bleh');
  });
});

describe('merges from Clean up', () => {
  const fixes: Fix[] = [
    { k: 'artist', from: 'des', to: 'Destroy Lonely', g: '1', at: 0 },
    { k: 'track', a: 'destroy lonely', from: 'if lookin was a crime', to: 'If Looks Could Kill', g: '2', at: 0 },
    { k: 'album', a: 'yeat', from: 'up 2 me', to: 'Up 2 Më', g: '3', at: 0 },
    { k: 'song', a: 'channel', from: 'yhapojj - tummy ache', to: 'Tummy Ache', ta: 'Yhapojj', g: '4', at: 0 },
  ];
  it('rename artists, then songs and albums under the new artist', () => {
    const out = applyFixes([play(1, 'Des', 'If Lookin Was A Crime'), play(2, 'Yeat', 'x', 'Up 2 Me', { img: 'old.jpg' })], fixes);
    expect(out[0]).toMatchObject({ ar: 'Destroy Lonely', tr: 'If Looks Could Kill', orig: { ar: 'Des', merged: true } });
    expect(out[1].al).toBe('Up 2 Më');
    // the old release's cover doesn't follow the song to another album
    expect(out[1].img).toBeUndefined();
  });

  it('move a song to another artist', () => {
    expect(applyFixes([play(1, 'Channel', 'Yhapojj - Tummy Ache')], fixes)[0]).toMatchObject({ ar: 'Yhapojj', tr: 'Tummy Ache' });
  });

  it('follow chains of merges to the last name', () => {
    const chain: Fix[] = [
      { k: 'artist', from: 'a', to: 'B', g: '1', at: 0 },
      { k: 'artist', from: 'b', to: 'C', g: '2', at: 0 },
    ];
    expect(applyFixes([play(1, 'A', 't')], chain)[0].ar).toBe('C');
  });

  it('leave untouched plays as the same objects', () => {
    const r = play(1, 'Nobody', 't');
    expect(applyFixes([r], fixes)[0]).toBe(r);
  });

  it('compare names without accents, quotes or extra spaces getting in the way', () => {
    expect(norm('Up 2 Më')).toBe(norm('up 2 me'));
    expect(norm('Don’t  Stop')).toBe(norm("don't stop"));
  });
});

describe('imported plays', () => {
  const file = { v: 1, label: 'YouTube Music', names: ['Mario Judah', 'Die Very Rough', 'Whole Lotta Red', ''], plays: [100, 0, 1, 2, 0, 200, 0, 1, 3, -1] };

  it('read back as scrobbles marked with their source and album artist', () => {
    const rows = importRows(parseImport(JSON.stringify(file)), 'ytm');
    expect(rows).toEqual([
      { ts: 100, ar: 'Mario Judah', tr: 'Die Very Rough', al: 'Whole Lotta Red', aa: 'Mario Judah', src: 'ytm' },
      { ts: 200, ar: 'Mario Judah', tr: 'Die Very Rough', al: '', src: 'ytm' },
    ]);
  });

  it('refuse anything malformed', () => {
    expect(() => parseImport(JSON.stringify({ ...file, v: 2 }))).toThrow();
    expect(() => parseImport(JSON.stringify({ ...file, plays: [100, 0, 1, 2] }))).toThrow();
    expect(() => parseImport(JSON.stringify({ ...file, plays: [100, 9, 1, 2, -1] }))).toThrow();
    expect(() => parseImport(JSON.stringify({ ...file, plays: [100, 3, 1, 2, -1] }))).toThrow(); // no artist
  });
});

describe('patterns written for newer browsers', () => {
  const extra = rule({ fields: ['album'], find: '\\s*[\\(\\[](?i:Remaster|Deluxe(?: (?:Edition|Version))?|Bonus Tracks?(?: (?:Edition|Version))?|FLXTRA|Bloodluxe)[\\)\\]]', replace: '' });
  it('a "(?i:…)" group still works in a rule that ignores capitals', () => {
    expect(patternProblem(extra.find)).toBe('');
    const out = applyRules([play(1, 'Kendrick Lamar', 'x', 'good kid, m.A.A.d city (Deluxe Version)'), play(2, 'Drake', 'y', 'Take Care (deluxe version)')], [extra]);
    expect(out.map((r) => r.al)).toEqual(['good kid, m.A.A.d city', 'Take Care']);
  });
});

describe('names that differ only in spacing', () => {
  it('are one album, under the newest spelling', () => {
    const out = tidyNames([play(1, 'Tezzus', 'DAMN', 'KING   PHØNK'), play(2, 'Tezzus', 'x', 'KING PHØNK')]);
    expect(out.map((r) => r.al)).toEqual(['KING PHØNK', 'KING PHØNK']);
  });
});
