import { describe, expect, it } from 'vitest';
import { buildLibrary, dayToDate, getStats, monthOfDay, entityAllTime, findEntity, milestones } from '../../src/lib/library';
import { generateDemo } from '../../src/lib/demo';
import { at, play } from './helpers';

const ALL = { from: 0, to: Infinity };

describe('monthOfDay', () => {
  it('matches the calendar month of every day from 1901 to 2200', () => {
    for (let d = -25000; d < 84000; d++) {
      const x = dayToDate(d);
      expect.soft(monthOfDay(d)).toBe(x.getFullYear() * 12 + x.getMonth());
      if (monthOfDay(d) !== x.getFullYear() * 12 + x.getMonth()) break;
    }
  });
});

describe('buildLibrary', () => {
  const rows = [
    play(at(2024, 1, 1, 10), 'Carti', 'Sky', 'Whole Lotta Red'),
    play(at(2024, 1, 1, 11), 'Carti', 'Sky', 'Whole Lotta Red'),
    play(at(2024, 1, 1, 12), 'carti', 'Stop Breathing', 'Whole Lotta Red'),
    play(at(2024, 1, 2, 9), 'Ken Carson', 'Rock N Roll', 'A Great Chaos'),
    play(at(2024, 2, 3, 9), 'Ken Carson', 'Fighting My Demons', 'A Great Chaos'),
    play(at(2024, 2, 4, 9), 'Mario Judah', 'Die Very Rough', 'Whole Lotta Red', { aa: 'Mario Judah' }),
  ];
  // singles shown as albums here, so the one-song Mario Judah album is listed
  const lib = buildLibrary(rows.map((r) => ({ ...r })), { hideSingles: false });

  it('counts every play and joins names that differ only in capitals', () => {
    expect(lib.n).toBe(6);
    // "Carti" and "carti" are one artist, shown as the latest spelling
    expect(lib.artists.filter((a) => a.name.toLowerCase() === 'carti')).toHaveLength(1);
  });

  it('keeps an album artist given on the play apart from the same-named album', () => {
    const wlr = lib.albums.filter((a) => a.name === 'Whole Lotta Red').map((a) => lib.artists[a.artist].name.toLowerCase());
    expect(wlr.sort()).toEqual(['carti', 'mario judah']);
  });

  it('treats an album you only played one song from as a single', () => {
    const hidden = buildLibrary(rows.map((r) => ({ ...r })));
    const song = hidden.tracks.find((t) => t.name === 'Die Very Rough')!;
    expect(song.album).toBe(-1);
    expect(hidden.singles.map((x) => x.name)).toContain('Whole Lotta Red');
  });

  it('ranks, totals and finds records', () => {
    const s = getStats(lib, ALL);
    expect(s.total).toBe(6);
    expect(s.top('artist', 1)[0]).toMatchObject({ name: 'carti', count: 3 });
    expect(s.obsession()).toMatchObject({ count: 2 });
    expect(lib.tracks[s.obsession()!.track].name).toBe('Sky');
    expect(s.busiestDay()?.count).toBe(3);
    expect(s.longestStreak()?.days).toBe(2);
  });

  it('picks the #1 of every month', () => {
    const months = getStats(lib, ALL).topPerMonth('artist');
    expect(months.map((m) => [m.month.getMonth(), m.item?.name.toLowerCase(), m.count])).toEqual([
      [0, 'carti', 3],
      [1, 'ken carson', 1],
    ]);
  });

  it('limits stats to a range', () => {
    const feb = getStats(lib, { from: at(2024, 2, 1, 0), to: at(2024, 3, 1, 0) });
    expect(feb.total).toBe(2);
    expect(feb.unique('artist')).toBe(2);
  });

  it('gives an artist page its all-time numbers', () => {
    const i = findEntity(lib, 'artist', 'Ken Carson', 'Ken Carson');
    const e = entityAllTime(lib, 'artist', i);
    expect(e.plays).toBe(2);
    expect(e.months.filter((m) => m.value).length).toBe(2);
  });
});

describe('on the demo history', () => {
  const lib = buildLibrary(generateDemo());
  const s = getStats(lib, ALL);

  it('rankings add up to the total', () => {
    const sum = s.ranking('artist').reduce((n, r) => n + r.count, 0);
    expect(sum).toBe(s.total);
  });

  it('month table and timeline add up to the total', () => {
    expect(s.monthTable().reduce((n, m) => n + m.plays, 0)).toBe(s.total);
    expect(s.timeline('month').reduce((n, m) => n + m.value, 0)).toBe(s.total);
  });

  it('every month has a #1 who really was played most that month', () => {
    for (const m of s.topPerMonth('track').slice(-6)) {
      const from = m.month.getTime() / 1000;
      const to = new Date(m.month.getFullYear(), m.month.getMonth() + 1, 1).getTime() / 1000;
      expect(getStats(lib, { from, to }).top('track', 1)[0].count).toBe(m.count);
    }
  });

  it('milestones land on the right play numbers', () => {
    const { hit } = milestones(lib, 1000);
    expect(hit.length).toBe(Math.floor(lib.n / 1000) + (hit[0]?.n === 1 ? 1 : 0));
    for (const h of hit) expect(lib.ts[h.n - 1]).toBe(h.ts);
  });
});
