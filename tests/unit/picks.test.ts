import './browser-shims';
import { describe, expect, it } from 'vitest';
import { buildLibrary } from '../../src/lib/library';
import { makeBlock, newProject, type PicksBlock } from '../../src/editor/model';
import { pickItems, type RenderCtx } from '../../src/render/blocks';
import { searchLibrary } from '../../src/lib/pickSearch';
import { SLIDE_PRESETS } from '../../src/editor/presets';
import { FORMATS } from '../../src/editor/model';
import { at, play } from './helpers';

const lib = buildLibrary([
  play(at(2025, 6, 1), 'Tezzus', 'Gourmet', 'GOURMET'),
  play(at(2026, 2, 1), 'Tezzus', 'Gourmet', 'GOURMET'),
  play(at(2026, 2, 2), 'Tezzus', 'Gourmet', 'GOURMET'),
  play(at(2026, 3, 1), 'Che', 'REST IN BASS', 'REST IN BASS'),
  play(at(2025, 3, 1), 'Lancey Foux', 'BODY', 'BODY'),
], { hideSingles: false });
const project = { ...newProject('blank', { preset: 'custom', start: '2026-01-01', end: '2026-12-31' }) };
const ctx: RenderCtx = { lib, project, theme: project.theme, username: 'me' };
const block = (over: Partial<PicksBlock>) => makeBlock('picks', over) as PicksBlock;

describe('picks', () => {
  it('count plays in the range, show a featured artist first, and mark empty spots', () => {
    const b = block({
      picks: [
        { id: 'a', kind: 'track', name: 'Gourmet', artist: 'Tezzus', feat: 'Che' },
        { id: 'b', kind: 'artist', name: 'NateCXO', artist: 'NateCXO' },
        { id: 'c', kind: 'album', name: '', artist: '' },
      ],
    });
    const [feat, typed, empty] = pickItems(ctx, b);
    expect(feat).toMatchObject({ label: 'Che', sub: 'on Gourmet by Tezzus', count: 2, kind: 'track', name: 'Gourmet' });
    expect(typed).toMatchObject({ name: 'NateCXO', count: 0 });
    expect(empty).toMatchObject({ empty: true, label: 'Pick an album' });
  });

  it('show your own name and line when written, the real ones otherwise', () => {
    const b = block({ picks: [{ id: 'a', kind: 'track', name: 'Gourmet', artist: 'Tezzus', feat: 'Che', title: 'GOURMET!!', sub: 'Tezzus & Che' }] });
    expect(pickItems(ctx, b)[0]).toMatchObject({ label: 'GOURMET!!', sub: 'Tezzus & Che', name: 'Gourmet', count: 2 });
  });

  it('use a block\'s own range over the wrapped\'s', () => {
    const b = block({ range: { preset: 'custom', start: '2025-01-01', end: '2025-12-31' }, picks: [{ id: 'a', kind: 'track', name: 'Gourmet', artist: 'Tezzus' }] });
    expect(pickItems(ctx, b)[0].count).toBe(1);
  });

  it('search puts what you played in the range first, then everything else', () => {
    const r = searchLibrary(lib, 'artist', '', { from: at(2026, 1, 1, 0), to: at(2027, 1, 1, 0) });
    expect(r.map((x) => [x.name, x.inRange])).toEqual([
      ['Tezzus', true],
      ['Che', true],
      ['Lancey Foux', false],
    ]);
    expect(searchLibrary(lib, 'track', 'tezz', { from: 0, to: Infinity }).map((x) => x.name)).toEqual(['Gourmet']); // by artist too
  });
});

describe('slide presets', () => {
  it('fit inside every format', () => {
    for (const f of FORMATS)
      for (const p of SLIDE_PRESETS)
        for (const b of p.build(f).blocks) {
          expect(b.x + b.w, `${p.id} in ${f.id}`).toBeLessThanOrEqual(f.w + 1);
          expect(b.y + b.h, `${p.id} in ${f.id}: ${b.name}`).toBeLessThanOrEqual(f.h + 1);
        }
  });
});
