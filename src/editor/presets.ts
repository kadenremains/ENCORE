import { emptyPick, makeBlock, uid, type Block, type CardBlock, type Format, type Pick, type PicksBlock, type Slide, type TextBlock } from './model';
import type { EntityKind } from '../lib/types';

/**
 * Ready-made slides, added from the slide strip's "+ New" menu and used by the Awards template:
 * award categories (one, two or three to a slide, sized to fit), teams of five, a winner
 * spotlight and a cover. Every category is a title, a thin rule and a Picks block you fill in.
 */

/** One category on a slide: its title, and the picks (what kind, how many, any already chosen). */
export interface Category {
  title: string;
  kind: EntityKind;
  count: number;
  picks?: Partial<Pick>[];
}

const margin = (f: Format) => Math.round(Math.min(f.w, f.h) * 0.075);

const heading = (f: Format, over: Partial<TextBlock>) =>
  makeBlock('text', { size: Math.round(f.w * 0.05), weight: 800, letterSpacing: 0, lineHeight: 1.05, fontRole: 'heading', h: Math.round(f.w * 0.075), ...over }) as TextBlock;

/** The categories stacked in the space from `top` to `bottom`, each getting room in proportion to its picks. */
function categoryBlocks(f: Format, cats: Category[], top: number, bottom: number): Block[] {
  const P = margin(f);
  const W = f.w - P * 2;
  const gap = Math.round(f.h * 0.035);
  const titleH = Math.round(f.w * 0.06);
  const ruleGap = Math.round(f.w * 0.018);
  const total = cats.reduce((n, c) => n + c.count, 0);
  const free = bottom - top - gap * (cats.length - 1) - cats.length * (titleH + ruleGap * 2);
  // rows can't get silly-tall on a slide with one small category
  const rowH = Math.min(free / Math.max(1, total), f.w * 0.16);
  const out: Block[] = [];
  let y = top;
  for (const c of cats) {
    out.push(heading(f, { x: P, y, w: W, h: titleH, text: c.title, size: Math.round(titleH * 0.72), name: c.title }));
    y += titleH;
    out.push(makeBlock('shape', { x: P, y: y + ruleGap / 2, w: W, h: 4, shape: 'line', stroke: 3, useAccent: true, name: 'Rule' }));
    y += ruleGap * 2;
    const h = Math.round(rowH * c.count);
    const picks = Array.from({ length: c.count }, (_, i) => ({ ...emptyPick(c.kind), ...(c.picks?.[i] ?? {}), id: uid() }));
    out.push(
      makeBlock('picks', {
        x: P,
        y,
        w: W,
        h,
        entity: c.kind,
        picks,
        gap: Math.round(rowH * 0.16),
        itemScale: 1,
        name: `${c.title} · picks`,
      } as Partial<PicksBlock>),
    );
    y += h + gap;
  }
  return out;
}

/** A slide of one or more award categories (they share the room, bigger ones get more). */
export function categoriesSlide(f: Format, name: string, cats: Category[]): Slide {
  const P = margin(f);
  return { id: uid(), name, blocks: categoryBlocks(f, cats, P * 1.4, f.h - P * 1.4) };
}

/** A cover: a big title (two lines fit), your name under it. */
export function coverSlide(f: Format, title: string): Slide {
  const P = margin(f);
  return {
    id: uid(),
    name: 'Cover',
    blocks: [
      heading(f, { x: P, y: f.h * 0.3, w: f.w - P * 2, h: f.h * 0.26, text: title, size: Math.round(f.w * 0.105), lineHeight: 0.95, valign: 'bottom', name: 'Title' }),
      makeBlock('text', { x: P, y: f.h * 0.58, w: f.w - P * 2, h: f.w * 0.06, text: '{user}', size: Math.round(f.w * 0.035), weight: 500, fontRole: 'body', letterSpacing: 0, useAccent: true, name: 'Name' }),
    ],
  };
}

/** One artist, album or song as the whole slide: starts as your #1, then pick any. */
export function cardSlide(f: Format, entity: EntityKind): Slide {
  const name = { artist: 'Artist card', album: 'Album card', track: 'Song card' }[entity];
  return { id: uid(), name, blocks: [makeBlock('card', { x: 0, y: 0, w: f.w, h: f.h, radius: 0, entity } as Partial<CardBlock>)] };
}

export interface SlidePreset {
  id: string;
  label: string;
  desc: string;
  build: (f: Format) => Slide;
}

const cat = (title: string, kind: EntityKind, count = 3): Category => ({ title, kind, count });

export const SLIDE_PRESETS: SlidePreset[] = [
  { id: 'blank', label: 'Blank', desc: 'An empty slide', build: () => ({ id: uid(), name: 'Slide', blocks: [] }) },
  { id: 'cover', label: 'Cover', desc: 'A big title, your name under it', build: (f) => coverSlide(f, 'My {year}\nMusic Awards') },
  { id: 'card', label: 'Card', desc: 'One artist, album or song, the whole slide', build: (f) => cardSlide(f, 'artist') },
  { id: 'award-1', label: '1 category', desc: 'A title and 3 nominees, big', build: (f) => categoriesSlide(f, 'Category', [cat('Album Of The Year', 'album')]) },
  { id: 'award-2', label: '2 categories', desc: 'Two titles, 3 nominees each', build: (f) => categoriesSlide(f, 'Categories', [cat('Album Of The Year', 'album'), cat('Song Of The Year', 'track')]) },
  { id: 'award-3', label: '3 categories', desc: 'Three titles, 3 nominees each', build: (f) => categoriesSlide(f, 'Categories', [cat('Album Of The Year', 'album'), cat('Song Of The Year', 'track'), cat('Artist Of The Year', 'artist')]) },
  { id: 'team-1', label: 'Team of 5', desc: 'A title and 5 artists', build: (f) => categoriesSlide(f, 'Team', [cat('First Team', 'artist', 5)]) },
  { id: 'team-2', label: '2 teams of 5', desc: 'Two titles, 5 artists each', build: (f) => categoriesSlide(f, 'Teams', [cat('First Team', 'artist', 5), cat('Second Team', 'artist', 5)]) },
  {
    id: 'winner',
    label: 'Winner',
    desc: 'One pick, as big as it gets',
    build: (f) => {
      const P = margin(f);
      const titleH = Math.round(f.w * 0.07);
      return {
        id: uid(),
        name: 'Winner',
        blocks: [
          heading(f, { x: P, y: P * 1.4, w: f.w - P * 2, h: titleH, text: 'Artist Of The Year', size: Math.round(titleH * 0.75), name: 'Title' }),
          makeBlock('picks', { x: P, y: P * 1.4 + titleH + P * 0.5, w: f.w - P * 2, h: f.h - P * 3.4 - titleH, entity: 'artist', picks: [emptyPick('artist')], layout: 'hero', name: 'Winner' } as Partial<PicksBlock>),
        ],
      };
    },
  },
];
