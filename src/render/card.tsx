import type { CSSProperties, ReactNode } from 'react';
import type { CardBlock } from '../editor/model';
import type { EntityKind, RankedItem } from '../lib/types';
import { EmptyNote, PICK_NOUN, blockRange, fillTokens, innerSize, palette, pickItem, withAlpha, type RenderCtx } from './blocks';
import { EmptyPicture, EntityImg, OwnPicture, fmtNum } from './primitives';

/* A card: one artist, album or song, its picture fading into a caption. */

/** Who the card is about: your #1 (#2, …), or the one picked. null: nothing played in this range. */
export function cardItem(ctx: RenderCtx, b: CardBlock): RankedItem | null {
  const { stats } = blockRange(ctx, b);
  if (b.source === 'pick') return pickItem(ctx, stats, b.pick);
  return stats.top(b.entity, 1, { offset: Math.max(0, b.rank - 1) })[0] ?? null;
}

/** Whose picture it shows: its own, or its artist's photo. */
export function cardPicture(b: CardBlock, it: RankedItem): { kind: EntityKind; name: string; artist: string } {
  return b.photo === 'artist' && it.kind !== 'artist' ? { kind: 'artist', name: it.artist, artist: it.artist } : { kind: it.kind, name: it.name, artist: it.artist };
}

/** The caption's usual lines, before any of your own. */
export function usualCaption(b: CardBlock, it: RankedItem): { title: string; sub: string } {
  if (it.empty) return { title: `Pick ${PICK_NOUN[it.kind]}`, sub: '' };
  const plays = b.showPlays && it.count ? `${fmtNum(it.count)} ${it.count === 1 ? 'play' : 'plays'}` : '';
  return { title: it.name, sub: [it.kind === 'artist' ? '' : it.artist, plays].filter(Boolean).join(' · ') };
}

/** The caption as shown: your own lines where written ({name}, {artist}, {plays} and the text block's tokens fill in). */
export function cardCaption(ctx: RenderCtx, b: CardBlock, it: RankedItem): { kicker: string; title: string; sub: string } {
  const { spec, stats } = blockRange(ctx, b);
  const own: Record<string, string> = { name: it.name, artist: it.artist, plays: fmtNum(it.count) };
  const fill = (t: string) => fillTokens(t.replace(/\{(name|artist|plays)\}/g, (_, k: string) => own[k]), ctx, spec, stats);
  const usual = usualCaption(b, it);
  return {
    kicker: fill(b.kicker),
    title: b.captionTitle === undefined ? usual.title : fill(b.captionTitle),
    sub: !b.showSub ? '' : b.captionSub === undefined ? usual.sub : fill(b.captionSub),
  };
}

/** Black or white, whichever reads better on a color. */
export function readableOver(color: string) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return '#ffffff';
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#000000' : '#ffffff';
}

/** The fade: solid behind the caption, then easing out (a straight one shows a visible edge). */
export function fadeCss(b: Pick<CardBlock, 'captionAt' | 'fadeColor' | 'fadeHeight' | 'fadeStrength'>) {
  const stops = [
    [0, 1],
    [0.22, 0.97],
    [0.42, 0.8],
    [0.62, 0.48],
    [0.8, 0.18],
    [1, 0],
  ];
  return `linear-gradient(to ${b.captionAt === 'top' ? 'bottom' : 'top'}, ${stops.map(([at, a]) => `${withAlpha(b.fadeColor, Math.round(a * b.fadeStrength * 1000) / 1000)} ${Math.round(at * b.fadeHeight * 10) / 10}%`).join(', ')})`;
}

/** Roughly how wide a character is in each font, in em (the rest are about 0.56). */
const CHAR_EM: Record<string, number> = { bebas: 0.42, anton: 0.46, cormorant: 0.47, instrument: 0.45, dmserif: 0.53, archivo: 0.68, unbounded: 0.78, mono: 0.61, dmmono: 0.61 };
/** Fonts with only one weight: a bolder one would be faked by the browser. */
const ONE_WEIGHT = new Set(['bebas', 'anton', 'archivo', 'instrument', 'dmserif']);

/** The size asked for, or as much smaller as a long name needs to fit in about three lines, no word cut. */
export function fitTitle(text: string, want: number, width: number, height: number, em: number): number {
  const paragraphs = text.split('\n').map((l) => l.split(/\s+/).filter(Boolean));
  const allowed = Math.max(3, paragraphs.length);
  for (let font = want; font > want * 0.25; font *= 0.95) {
    const perLine = width / (font * em);
    let lines = 0;
    let fits = true;
    for (const words of paragraphs) {
      lines++;
      let used = 0;
      for (const w of words) {
        if (w.length > perLine) fits = false;
        if (used && used + 1 + w.length > perLine) {
          lines++;
          used = w.length;
        } else used += (used ? 1 : 0) + w.length;
      }
    }
    if (fits && lines <= allowed && lines * font * 1.04 <= height) return font;
  }
  return want * 0.25;
}

export function CardView({ ctx, b }: { ctx: RenderCtx; b: CardBlock }) {
  const p = palette(ctx, b);
  const w = Math.max(10, b.w - b.padding * 2);
  const { h } = innerSize({ ...b, showTitle: false });
  const it = cardItem(ctx, b);
  if (!it) return <EmptyNote p={p} />;

  const tone = [b.grayscale ? `grayscale(${b.grayscale})` : '', b.brightness !== 1 ? `brightness(${b.brightness})` : ''].filter(Boolean).join(' ');
  const filter = [tone, b.blur ? `blur(${b.blur}px)` : ''].filter(Boolean).join(' ') || undefined;
  const whole = b.fit === 'whole';
  // the whole picture sits against the edge away from the caption, unless it's been moved
  const frame = whole ? { x: b.fx ?? 50, y: b.fy ?? (b.captionAt === 'top' ? 100 : 0) } : undefined;
  const who = cardPicture(b, it);
  const picture = (fit: 'cover' | 'contain', at: typeof frame, zoom: number, f: string | undefined, style?: CSSProperties): ReactNode => {
    if (it.pic) return <OwnPicture pic={{ src: it.pic.src, zoom: (fit === 'contain' ? 1 : it.pic.zoom) * zoom, x: at?.x ?? b.fx ?? it.pic.x, y: at?.y ?? b.fy ?? it.pic.y }} fit={fit} filter={f} style={style} />;
    return <EntityImg {...who} fit={fit} filter={f} extraZoom={zoom} frame={at ?? (b.fx !== undefined && b.fy !== undefined ? { x: b.fx, y: b.fy } : undefined)} style={style} />;
  };

  const cap = cardCaption(ctx, b, it);
  const fontId = b.font || ctx.theme.headingFont;
  const pad = Math.min(w, h) * 0.065;
  const em = (CHAR_EM[fontId] ?? 0.56) * (b.uppercase && fontId !== 'bebas' ? 1.15 : 1) + (b.font ? 0 : p.trackingEm);
  const unit = Math.min(w, h * 0.9) * 0.1 * b.captionScale;
  const size = fitTitle(cap.title, unit, w - pad * 2, h * 0.5, em);
  // the small lines follow the size asked for, not a long name's smaller one
  const small = Math.max(size, unit * 0.7) * 0.4;
  const color = b.color || (b.fade ? readableOver(b.fadeColor) : '#ffffff');
  const top = b.captionAt === 'top';

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', borderRadius: Math.max(0, b.radius - b.padding) }}>
      {it.empty ? (
        <EmptyPicture color={p.muted} />
      ) : whole ? (
        <>
          <div style={{ position: 'absolute', inset: 0 }}>{picture('cover', { x: 50, y: 50 }, 1.25, `${tone} brightness(0.6) blur(${Math.round(Math.min(w, h) * 0.04)}px)`.trim())}</div>
          <div style={{ position: 'absolute', inset: 0 }}>{picture('contain', frame, b.zoom, filter, { background: 'none' })}</div>
        </>
      ) : (
        picture('cover', undefined, b.zoom, filter)
      )}
      {b.fade && !it.empty && <div data-card-fade="" style={{ position: 'absolute', inset: 0, background: fadeCss(b) }} />}
      {b.caption && (
        <div style={{ position: 'absolute', left: pad, right: pad, [top ? 'top' : 'bottom']: pad, color: it.empty ? p.text : color, textAlign: b.align, textShadow: b.fade || it.empty ? undefined : '0 2px 18px rgba(0,0,0,0.5)', overflowWrap: 'break-word' }}>
          {cap.kicker && <div style={{ fontSize: small * 0.78, fontWeight: 600, letterSpacing: '0.12em', textTransform: 'uppercase', color: b.accent, opacity: b.accent ? 1 : 0.85, lineHeight: 1.25, marginBottom: size * 0.16 }}>{cap.kicker}</div>}
          {cap.title && (
            <div
              style={{
                fontFamily: b.font ? p.body : p.heading,
                fontSize: size,
                fontWeight: ONE_WEIGHT.has(fontId) ? 400 : 800,
                lineHeight: 1.04,
                letterSpacing: !b.font && p.trackingEm ? p.tracking : '-0.015em',
                textTransform: b.uppercase ? 'uppercase' : undefined,
                whiteSpace: 'pre-wrap',
              }}
            >
              {cap.title}
            </div>
          )}
          {cap.sub && <div style={{ fontSize: small, opacity: 0.86, lineHeight: 1.3, marginTop: size * 0.16, whiteSpace: 'pre-wrap' }}>{cap.sub}</div>}
        </div>
      )}
    </div>
  );
}
