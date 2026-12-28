import type { CSSProperties } from 'react';
import { fontFamily, type Slide, type Watermark } from '../editor/model';
import { bigAvatar, reportBroken, useWorkingPicture } from '../lib/images';
import { getStats } from '../lib/library';
import { resolveRange } from '../lib/range';
import { useApp } from '../store';
import { fillTokens, type RenderCtx } from './blocks';

/** Is there a picture (a card, an image) behind the watermark's corner? The topmost block there decides. */
export function overPicture(slide: Slide, mark: Pick<Watermark, 'pos' | 'margin'>, w: number, h: number): boolean {
  const m = (Math.min(w, h) * mark.margin) / 100 + Math.min(w, h) * 0.02;
  const x = mark.pos[1] === 'l' ? m : mark.pos[1] === 'r' ? w - m : w / 2;
  const y = mark.pos[0] === 't' ? m : h - m;
  const there = slide.blocks.filter((b) => !b.hidden && (b.type === 'card' || b.type === 'image' || (b.type === 'shape' && b.shape !== 'line' && !b.stroke)) && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  const last = there[there.length - 1];
  return !!last && last.type !== 'shape';
}

/** Your logo and / or handle, over everything on the slide. */
export function WatermarkView({ ctx, mark, slide }: { ctx: RenderCtx; mark: Watermark; slide: Slide }) {
  const avatar = useApp((s) => s.user?.image);
  const src = useWorkingPicture(mark.logo === 'upload' ? mark.src : mark.logo === 'avatar' ? bigAvatar(avatar) : undefined);
  const { w, h } = ctx.project.format;
  const short = Math.min(w, h);
  const font = short * 0.028 * mark.size;
  const m = (short * mark.margin) / 100;
  const range = ctx.project.range;
  const text = mark.text.trim() && fillTokens(mark.text.trim(), ctx, range, getStats(ctx.lib, resolveRange(range), ctx.project.hideArtists));
  if (!text && !src) return null;
  const onPicture = !mark.box && overPicture(slide, mark, w, h);
  const logo = font * (text ? 1.7 : 3) * mark.logoScale;
  const side = mark.pos[1];
  const place: CSSProperties = {
    [mark.pos[0] === 't' ? 'top' : 'bottom']: m,
    ...(side === 'l' ? { left: m } : side === 'r' ? { right: m } : { left: '50%', transform: 'translateX(-50%)' }),
  };
  return (
    <div
      data-watermark=""
      style={{
        position: 'absolute',
        ...place,
        maxWidth: w - m * 2,
        display: 'flex',
        alignItems: 'center',
        gap: font * 0.5,
        opacity: mark.opacity,
        color: mark.color || (mark.box || onPicture ? '#ffffff' : ctx.theme.text),
        fontFamily: fontFamily(mark.font || ctx.theme.bodyFont),
        fontSize: font,
        fontWeight: 600,
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
        textShadow: onPicture ? `0 ${font * 0.04}px ${font * 0.4}px rgba(0,0,0,0.55)` : undefined,
        pointerEvents: 'none',
        ...(mark.box ? { background: 'rgba(0,0,0,0.55)', padding: `${font * 0.4}px ${font * 0.7}px`, borderRadius: ctx.theme.sharp ? 3 : font * 0.6 } : {}),
      }}
    >
      {src && (
        <img
          src={src}
          alt=""
          crossOrigin={src.startsWith('data:') ? undefined : 'anonymous'}
          onError={() => reportBroken(src)}
          style={{
            height: logo,
            flex: 'none',
            display: 'block',
            // a logo keeps its own shape; a round or rounded one is cropped to a square
            ...(mark.logoShape === 'original' ? { width: 'auto', maxWidth: w * 0.5, objectFit: 'contain' } : { width: logo, objectFit: 'cover', borderRadius: mark.logoShape === 'circle' ? '50%' : logo * 0.2 }),
          }}
        />
      )}
      {text && <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{text}</span>}
    </div>
  );
}
