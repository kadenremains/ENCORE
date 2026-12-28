import './browser-shims';
import { describe, expect, it } from 'vitest';
import { buildLibrary } from '../../src/lib/library';
import { DEFAULT_WATERMARK, FORMATS, makeBlock, newProject, type CardBlock } from '../../src/editor/model';
import { cardSlide } from '../../src/editor/presets';
import type { RenderCtx } from '../../src/render/blocks';
import { cardCaption, cardItem, cardPicture, fadeCss, fitTitle, readableOver } from '../../src/render/card';
import { overPicture } from '../../src/render/Watermark';
import { at, play } from './helpers';

const lib = buildLibrary([
  play(at(2025, 6, 1), 'Tezzus', 'Gourmet', 'GOURMET'),
  play(at(2026, 2, 1), 'Tezzus', 'Gourmet', 'GOURMET'),
  play(at(2026, 2, 2), 'Tezzus', 'Gourmet', 'GOURMET'),
  play(at(2026, 3, 1), 'Che', 'REST IN BASS', 'REST IN BASS'),
], { hideSingles: false });
const project = { ...newProject('blank', { preset: 'custom', start: '2026-01-01', end: '2026-12-31' }) };
const ctx: RenderCtx = { lib, project, theme: project.theme, username: 'me' };
const card = (over: Partial<CardBlock> = {}) => makeBlock('card', over) as CardBlock;
const caption = (b: CardBlock) => cardCaption(ctx, b, cardItem(ctx, b)!);

describe('cards', () => {
  it('show your #1 until you pick someone', () => {
    expect(caption(card())).toEqual({ kicker: '', title: 'Tezzus', sub: '2 plays' });
    expect(caption(card({ rank: 2 }))).toMatchObject({ title: 'Che', sub: '1 play' });
    expect(caption(card({ entity: 'track' }))).toMatchObject({ title: 'Gourmet', sub: 'Tezzus · 2 plays' });
    expect(cardItem(ctx, card({ rank: 9 }))).toBeNull();
    const pick = { id: 'a', kind: 'track' as const, name: 'REST IN BASS', artist: 'Che' };
    expect(caption(card({ source: 'pick', pick }))).toMatchObject({ title: 'REST IN BASS', sub: 'Che · 1 play' });
    // typed in, never played: no "0 plays"
    expect(caption(card({ source: 'pick', pick: { id: 'b', kind: 'artist', name: 'NateCXO', artist: 'NateCXO' } }))).toMatchObject({ title: 'NateCXO', sub: '' });
  });

  it('take captions written your way', () => {
    const b = card({ kicker: 'Artist of {year}', captionTitle: '{name} wins', captionSub: '{plays} plays, says {user}' });
    expect(caption(b)).toEqual({ kicker: 'Artist of 2026', title: 'Tezzus wins', sub: '2 plays, says me' });
    expect(caption(card({ showSub: false, captionSub: 'x' })).sub).toBe('');
    expect(caption(card({ entity: 'track', showPlays: false })).sub).toBe('Tezzus');
  });

  it("an album or song can show its artist's photo", () => {
    const b = card({ entity: 'track', photo: 'artist' });
    expect(cardPicture(b, cardItem(ctx, b)!)).toEqual({ kind: 'artist', name: 'Tezzus', artist: 'Tezzus' });
  });

  it('fade to black from the caption by default', () => {
    expect(card()).toMatchObject({ fade: true, fadeColor: '#000000', caption: true });
    expect(fadeCss(card())).toMatch(/^linear-gradient\(to top, rgba\(0,0,0,1\) 0%.*rgba\(0,0,0,0\) 60%\)$/);
    expect(fadeCss(card({ captionAt: 'top' }))).toContain('to bottom');
    expect([readableOver('#000000'), readableOver('#ffffff')]).toEqual(['#ffffff', '#000000']);
  });

  it('shrink long names to fit, never short ones', () => {
    expect(fitTitle('Che', 100, 900, 600, 0.56)).toBe(100);
    const size = fitTitle('Supercalifragilisticexpialidocious', 100, 900, 600, 0.56);
    expect(size).toBeLessThan(50);
    expect(34 * 0.56 * size).toBeLessThanOrEqual(900);
  });

  it('fill the whole slide in every format', () => {
    for (const f of FORMATS) expect(cardSlide(f, 'album').blocks[0]).toMatchObject({ x: 0, y: 0, w: f.w, h: f.h, entity: 'album' });
  });
});

describe('watermark', () => {
  it('knows when a picture is behind its corner', () => {
    const slide = (blocks: CardBlock[]) => ({ id: 's', name: '', blocks });
    const full = card({ x: 0, y: 0, w: 1000, h: 1000 });
    expect(overPicture(slide([full]), DEFAULT_WATERMARK, 1000, 1000)).toBe(true);
    expect(overPicture(slide([{ ...full, hidden: true }]), DEFAULT_WATERMARK, 1000, 1000)).toBe(false);
    expect(overPicture(slide([card({ x: 0, y: 500, w: 1000, h: 500 })]), DEFAULT_WATERMARK, 1000, 1000)).toBe(false);
    expect(overPicture(slide([card({ x: 0, y: 500, w: 1000, h: 500 })]), { ...DEFAULT_WATERMARK, pos: 'bl' }, 1000, 1000)).toBe(true);
  });
});
