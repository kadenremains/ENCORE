import { useEffect, useState } from 'react';
import { ImageEditor } from '../../ui/ImageEditor';
import { entityPath } from '../../router';
import { fmtNum } from '../../render/primitives';
import { ColorInput } from '../../ui/controls';
import { shownName, shownSub, TIER_COLORS, type Tier, type TierItem, type TierList } from '../../lib/tiers';
import { ItemPicture, shapeFor } from './tiles';

const useEscape = (onClose: () => void) =>
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

/** One item: its texts written your way (reset to the real ones), its picture, where it goes. */
export function ItemSheet({
  it,
  list,
  plays,
  onChange,
  onRemove,
  onClose,
}: {
  it: TierItem;
  list: TierList;
  plays: number | undefined;
  onChange: (patch: Partial<TierItem>, merge?: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [pic, setPic] = useState(false);
  useEscape(onClose);
  const realSub = it.kind === 'artist' ? '' : it.artist;
  const custom = it.kind === 'custom';
  return (
    <>
      <div className="modal-backdrop" onPointerDown={onClose}>
        <div className="modal tier-sheet" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit item">
          <div className="modal-head">
            <h3>{shownName(it)}</h3>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
          <div className="tier-sheet-pic">
            <button className="tier-sheet-thumb" onClick={() => setPic(true)} title="Change the picture">
              <ItemPicture it={it} size={96} shape={shapeFor(list, it)} />
            </button>
            <div className="tier-sheet-meta">
              <button className="btn small" onClick={() => setPic(true)}>
                Change picture
              </button>
              {it.pic && !custom && (
                <button className="btn small" onClick={() => onChange({ pic: undefined })}>
                  Use the usual picture
                </button>
              )}
              {!custom && plays !== undefined && <span className="muted small">{fmtNum(plays)} plays in this list’s time range</span>}
              {!custom && (
                <a className="small" href={entityPath(it.kind as 'artist', it.name, it.artist)}>
                  Open its page →
                </a>
              )}
            </div>
          </div>
          <label className="field-label" htmlFor="tier-name">
            Name
          </label>
          <div className="tier-sheet-field">
            <input
              id="tier-name"
              className="text-input"
              value={shownName(it)}
              onChange={(e) => onChange(custom ? { name: e.target.value } : { title: e.target.value }, `${it.id}:name`)}
              maxLength={200}
            />
            {!custom && it.title !== undefined && (
              <button className="mini-btn" onClick={() => onChange({ title: undefined })}>
                Reset
              </button>
            )}
          </div>
          {!custom && it.title !== undefined && <span className="muted small">Really “{it.name}”: still how its picture and plays are found.</span>}
          <label className="field-label" htmlFor="tier-sub">
            {it.kind === 'artist' ? 'Line under it' : 'Artist line'}
          </label>
          <div className="tier-sheet-field">
            <input
              id="tier-sub"
              className="text-input"
              value={shownSub(it)}
              placeholder={it.kind === 'artist' ? 'Nothing' : ''}
              onChange={(e) => onChange(custom ? { artist: e.target.value } : { sub: e.target.value }, `${it.id}:sub`)}
              maxLength={200}
            />
            {!custom && it.sub !== undefined && (
              <button className="mini-btn" onClick={() => onChange({ sub: undefined })}>
                Reset
              </button>
            )}
          </div>
          {!custom && it.sub !== undefined && realSub && <span className="muted small">Usually “{realSub}”.</span>}
          {list.show !== 'both' && <p className="muted small">Shown under the picture when the list shows {list.show === 'pic' ? 'names and artists' : 'artists'} (Display).</p>}
          <div className="row gap wrap tier-sheet-foot">
            <button
              className="btn danger"
              onClick={() => {
                onRemove();
                onClose();
              }}
            >
              Remove from the list
            </button>
            <button className="btn primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
      {pic && (
        <ImageEditor
          entity={{ kind: custom ? 'album' : it.kind === 'custom' ? 'album' : it.kind, name: it.name, artist: it.artist }}
          onClose={() => setPic(false)}
          forPick={{ pic: it.pic, onlyHere: custom, onSave: (p) => onChange({ pic: p ?? undefined }) }}
        />
      )}
    </>
  );
}

/** One tier row: its label, its colour, moving it, adding rows around it, clearing or deleting it. */
export function TierMenu({
  tier,
  first,
  last,
  onChange,
  onMove,
  onAdd,
  onClear,
  onDelete,
  onClose,
}: {
  tier: Tier;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<Pick<Tier, 'label' | 'color' | 'textColor'>>, merge?: string) => void;
  onMove: (by: -1 | 1) => void;
  onAdd: (where: 'above' | 'below') => void;
  onClear: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  useEscape(onClose);
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal tier-sheet" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Edit tier">
        <div className="modal-head">
          <h3>Edit tier</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <label className="field-label" htmlFor="tier-label">
          Label
        </label>
        <textarea id="tier-label" className="text-input tier-label-input" rows={2} autoFocus value={tier.label} onChange={(e) => onChange({ label: e.target.value }, `${tier.id}:label`)} maxLength={80} />
        <span className="field-label">Colour</span>
        <div className="tier-swatches">
          {TIER_COLORS.map((c) => (
            <button key={c} className={`tier-swatch ${c === tier.color ? 'on' : ''}`} style={{ background: c }} onClick={() => onChange({ color: c })} aria-label={`Colour ${c}`} />
          ))}
          <ColorInput value={tier.color} onChange={(c) => c && onChange({ color: c }, `${tier.id}:color`)} />
        </div>
        <span className="field-label">Text colour</span>
        <div className="row gap wrap">
          {[
            { v: undefined, l: 'Auto' },
            { v: '#111111', l: 'Dark' },
            { v: '#ffffff', l: 'Light' },
          ].map((o) => (
            <button key={o.l} className={`chip ${tier.textColor === o.v ? 'on' : ''}`} onClick={() => onChange({ textColor: o.v })}>
              {o.l}
            </button>
          ))}
        </div>
        <div className="tier-menu-actions">
          <button className="btn small" disabled={first} onClick={() => onMove(-1)}>
            ↑ Move up
          </button>
          <button className="btn small" disabled={last} onClick={() => onMove(1)}>
            ↓ Move down
          </button>
          <button className="btn small" onClick={() => onAdd('above')}>
            + Row above
          </button>
          <button className="btn small" onClick={() => onAdd('below')}>
            + Row below
          </button>
          <button className="btn small" disabled={!tier.items.length} onClick={onClear}>
            Back to unranked
          </button>
          <button
            className="btn small danger"
            onClick={() => {
              onDelete();
              onClose();
            }}
          >
            Delete row
          </button>
        </div>
      </div>
    </div>
  );
}
