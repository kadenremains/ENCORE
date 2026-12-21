import { useEffect, useState } from 'react';
import { useApp } from '../../store';
import { RangePicker, Segmented } from '../../ui/controls';
import { newTierProject } from '../../editor/model';
import { projectsDb } from '../../lib/picStore';
import { localChanged } from '../../lib/changes';
import { navigate } from '../../router';
import { rangeLabel, resolveRange } from '../../lib/range';
import { KIND_PLURAL, TIER_PRESETS, makeTiers, newTierList, topItems, type TierPreset } from '../../lib/tiers';
import type { Library } from '../../lib/library';
import type { EntityKind, RangeSpec } from '../../lib/types';

const KIND_OPTS: { value: EntityKind; label: string }[] = [
  { value: 'track', label: 'Songs' },
  { value: 'album', label: 'Albums' },
  { value: 'artist', label: 'Artists' },
];
const STARTS = [10, 25, 50, 100];

/** Make a tier list and open it. */
export async function createTierList(lib: Library, opts: { kind: EntityKind; range: RangeSpec; count: number; preset: TierPreset; name?: string }) {
  const items = opts.count ? topItems(lib, opts.kind, opts.range, opts.count) : [];
  const list = newTierList(opts.kind, opts.range, opts.preset, items);
  const when = rangeLabel(opts.range, resolveRange(opts.range), lib.n ? lib.ts[0] : undefined);
  const name = opts.name?.trim() || `${KIND_PLURAL[opts.kind]} tier list · ${when}`;
  const p = newTierProject(name, list);
  await projectsDb.put(p);
  localChanged();
  navigate({ name: 'tiers', id: p.id });
}

export function NewTierDialog({ onClose, kind: startKind }: { onClose: () => void; kind?: EntityKind }) {
  const lib = useApp((s) => s.lib)!;
  const exploreRange = useApp((s) => s.exploreRange);
  const [kind, setKind] = useState<EntityKind>(startKind ?? 'track');
  const [range, setRange] = useState<RangeSpec>(exploreRange);
  const [count, setCount] = useState(25);
  const [other, setOther] = useState('');
  const [preset, setPreset] = useState(TIER_PRESETS[0]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const n = other ? Math.max(0, Math.min(500, Math.floor(Number(other)) || 0)) : count;
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <form
        className="modal tier-new"
        onPointerDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="New tier list"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await createTierList(lib, { kind, range, count: n, preset, name });
        }}
      >
        <div className="modal-head">
          <h3>New tier list</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <label className="field-label">Rank your</label>
        <Segmented value={kind} options={KIND_OPTS} onChange={setKind} />
        <p className="muted small">You can add any song, album, artist or picture to it later too.</p>

        <label className="field-label">Start with</label>
        <div className="row gap wrap">
          {STARTS.map((x) => (
            <button
              type="button"
              key={x}
              className={`chip ${!other && count === x ? 'on' : ''}`}
              onClick={() => {
                setCount(x);
                setOther('');
              }}
            >
              Top {x}
            </button>
          ))}
          <input className="text-input tier-new-other" inputMode="numeric" value={other} onChange={(e) => setOther(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="Other" aria-label="Another number" />
          <button
            type="button"
            className={`chip ${!other && count === 0 ? 'on' : ''}`}
            onClick={() => {
              setCount(0);
              setOther('');
            }}
          >
            Empty
          </button>
        </div>

        <label className="field-label">From</label>
        <RangePicker value={range} onChange={setRange} gaps={false} />

        <label className="field-label">Tiers</label>
        <div className="tier-presets">
          {TIER_PRESETS.map((p) => (
            <button type="button" key={p.id} className={`tier-preset ${p.id === preset.id ? 'on' : ''}`} onClick={() => setPreset(p)} aria-pressed={p.id === preset.id}>
              <span className="tier-preset-rows">
                {makeTiers(p).map((t) => (
                  <span key={t.id} style={{ background: t.color }}>
                    {t.label}
                  </span>
                ))}
              </span>
              <span className="small">{p.name}</span>
            </button>
          ))}
        </div>

        <label className="field-label" htmlFor="tier-new-name">
          Name
        </label>
        <input id="tier-new-name" className="text-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${KIND_PLURAL[kind]} tier list`} maxLength={120} />

        <div className="row gap tier-new-foot">
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Making it…' : n ? `Make it with your top ${n}` : 'Make an empty one'}
          </button>
        </div>
      </form>
    </div>
  );
}
