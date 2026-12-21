import type { CSSProperties } from 'react';
import { EntityImg, OwnPicture, Placeholder, fmtNum, shapeRadius } from '../../render/primitives';
import type { ImageShape } from '../../editor/model';
import { shownName, shownSub, type TierItem, type TierList, type TierSize } from '../../lib/tiers';

/* How a tier list's items look: on the board, in the export and in the pop-ups. */

export const TILE_PX: Record<TierSize, number> = { s: 64, m: 88, l: 120 };

/** An item's picture shape: artists round when the list says so. */
export const shapeFor = (list: Pick<TierList, 'shape'>, it: TierItem): ImageShape =>
  list.shape === 'square' ? 'square' : list.shape === 'round-artists' && it.kind === 'artist' ? 'circle' : 'rounded';

export function ItemPicture({ it, size, shape, style }: { it: TierItem; size: number; shape: ImageShape; style?: CSSProperties }) {
  if (it.pic) return <OwnPicture pic={it.pic} size={size} shape={shape} style={style} />;
  if (it.kind === 'custom')
    return <Placeholder label={shownName(it) || '?'} style={{ width: size, height: size, flex: `0 0 ${size}px`, borderRadius: shape === 'circle' ? '50%' : shape === 'rounded' ? size * 0.1 : 0, ...style }} />;
  return <EntityImg kind={it.kind} name={it.name} artist={it.artist} size={size} shape={shape} style={style} />;
}

/**
 * One item: its picture, plays on it if asked, and its name / artist under it or on the bottom of
 * the picture.
 */
export function Tile({ it, list, plays, size, scale = 1 }: { it: TierItem; list: TierList; plays?: number; size?: number; scale?: number }) {
  const px = (size ?? TILE_PX[list.size]) * scale;
  const shape = shapeFor(list, it);
  const sub = list.show === 'both' ? shownSub(it) : '';
  const over = list.captionAt === 'over';
  const font = Math.max(over ? 9 : 10, px * (over ? 0.12 : 0.135));
  const caption =
    list.show !== 'pic' ? (
      <span className={`tier-cap ${over ? 'over' : ''}`} style={{ fontSize: font }}>
        <span className="tier-cap-name">{shownName(it)}</span>
        {sub && <span className="tier-cap-sub">{sub}</span>}
      </span>
    ) : null;
  return (
    <span className="tier-tile-inner" style={{ width: px }}>
      <span className={`tier-pic ${over && shape === 'circle' ? 'round' : ''}`} style={{ width: px, height: px, borderRadius: shapeRadius(shape, px) }}>
        <ItemPicture it={it} size={px} shape={shape} />
        {over && caption}
        {list.plays && plays !== undefined && it.kind !== 'custom' && (
          <span className={`tier-plays ${over && caption ? 'top' : ''}`} style={{ fontSize: Math.max(9, px * 0.13) }}>
            {fmtNum(plays)}
          </span>
        )}
      </span>
      {!over && caption}
    </span>
  );
}

/** A tier's label cell: big for short labels, smaller as they get longer. */
export function labelSize(label: string, base: number) {
  const n = Math.max(1, label.length);
  return n <= 2 ? base : n <= 4 ? base * 0.7 : n <= 8 ? base * 0.48 : base * 0.36;
}
