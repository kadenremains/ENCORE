import { RangePicker, Section, Segmented, Toggle } from '../../ui/controls';
import { KIND_PLURAL, TIER_PRESETS, addTier, applyPreset, deleteTier, editTier, labelColor, moveTier, type Tier, type TierList } from '../../lib/tiers';

type Commit = (next: TierList, merge?: string) => void;

/** The label's text: automatic (dark or light, whichever reads), dark, light. */
const TEXT_OPTS = [
  { value: '', label: 'Auto' },
  { value: '#111111', label: 'Dark' },
  { value: '#ffffff', label: 'Light' },
];

/**
 * Everything about how a tier list looks, in parts: its tiers, its items, what's around the board
 * (title, description, time range, footer), and the board itself. The board shows it as exported.
 */
export function CustomizePanel({ list, commit }: { list: TierList; commit: Commit }) {
  const set = (patch: Partial<TierList>, merge?: string) => commit({ ...list, ...patch }, merge);
  return (
    <div className="tier-custom">
      <Section title="Tiers" right={<span className="muted small">{list.tiers.length}</span>}>
        <ol className="tier-edit-rows">
          {list.tiers.map((t, i) => (
            <TierEditRow key={t.id} t={t} i={i} list={list} commit={commit} />
          ))}
        </ol>
        <div className="row gap wrap">
          <button className="btn small" onClick={() => commit(addTier(list, list.tiers.length))}>
            + Add tier
          </button>
          <select
            className="select tier-preset-select"
            value=""
            aria-label="Use a preset's tiers"
            onChange={(e) => {
              const p = TIER_PRESETS.find((x) => x.id === e.target.value);
              if (!p) return;
              const lost = list.tiers.slice(p.labels.length).some((t) => t.items.length);
              if (lost && !confirm(`${p.name} has ${p.labels.length} tiers: what's in the rest goes back to unranked. (Undo puts it back.)`)) return;
              commit(applyPreset(list, p));
            }}
          >
            <option value="">Use a preset’s tiers…</option>
            {TIER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.labels.join(', ')})
              </option>
            ))}
          </select>
        </div>
        <label className="field-label">Label width</label>
        <Segmented
          value={list.labelWidth ?? 'm'}
          options={[
            { value: 's', label: 'Narrow' },
            { value: 'm', label: 'Normal' },
            { value: 'l', label: 'Wide' },
          ]}
          onChange={(v) => set({ labelWidth: v === 'm' ? undefined : v })}
        />
      </Section>

      <Section title="Items">
        <label className="field-label">Text</label>
        <Segmented
          value={list.show}
          options={[
            { value: 'pic', label: 'None' },
            { value: 'name', label: 'Name' },
            { value: 'both', label: 'Name + artist' },
          ]}
          onChange={(v) => set({ show: v })}
        />
        {list.show !== 'pic' && (
          <>
            <label className="field-label">Text goes</label>
            <Segmented
              value={list.captionAt ?? 'below'}
              options={[
                { value: 'below', label: 'Under the picture' },
                { value: 'over', label: 'On the picture' },
              ]}
              onChange={(v) => set({ captionAt: v === 'below' ? undefined : v })}
            />
          </>
        )}
        <label className="field-label">Size</label>
        <Segmented
          value={list.size}
          options={[
            { value: 's', label: 'Small' },
            { value: 'm', label: 'Medium' },
            { value: 'l', label: 'Large' },
          ]}
          onChange={(v) => set({ size: v })}
        />
        <label className="field-label">Pictures</label>
        <Segmented
          value={list.shape}
          options={[
            { value: 'square', label: 'Square' },
            { value: 'rounded', label: 'Rounded' },
            { value: 'round-artists', label: 'Round artists' },
          ]}
          onChange={(v) => set({ shape: v })}
        />
        <div className="tier-custom-toggle">
          <Toggle value={list.plays} onChange={(v) => set({ plays: v })} label="Play counts" />
        </div>
      </Section>

      <Section title="Around the board">
        <div className="tier-custom-toggle">
          <Toggle value={list.showTitle !== false} onChange={(v) => set({ showTitle: v ? undefined : false })} label="Title" />
        </div>
        <div className="tier-custom-toggle">
          <Toggle value={list.showDesc !== false} onChange={(v) => set({ showDesc: v ? undefined : false })} label="Description" />
        </div>
        {list.showDesc !== false && (
          <input
            className="text-input"
            value={list.subtitle ?? ''}
            placeholder={KIND_PLURAL[list.kind]}
            onChange={(e) => set({ subtitle: e.target.value || undefined }, 'subtitle')}
            aria-label="Description"
            maxLength={160}
          />
        )}
        <div className="tier-custom-toggle">
          <Toggle value={list.showRange !== false} onChange={(v) => set({ showRange: v ? undefined : false })} label="Time range" />
        </div>
        <div className="tier-custom-toggle">
          <Toggle value={list.showFooter !== false} onChange={(v) => set({ showFooter: v ? undefined : false })} label="Footer (your name, made with Encore)" />
        </div>
        <label className="field-label">Time range</label>
        <RangePicker value={list.range} onChange={(r) => set({ range: r })} gaps={false} />
        <p className="muted small">What play counts are for, and where “From your top” adds from{list.showRange === false ? '. Not shown on the list.' : '.'}</p>
      </Section>

      <Section title="Board">
        <label className="field-label">Style</label>
        <Segmented
          value={list.board ?? 'dark'}
          options={[
            { value: 'dark', label: 'Dark' },
            { value: 'black', label: 'Black' },
            { value: 'light', label: 'Light' },
          ]}
          onChange={(v) => set({ board: v === 'dark' ? undefined : v })}
        />
      </Section>
    </div>
  );
}

function TierEditRow({ t, i, list, commit }: { t: Tier; i: number; list: TierList; commit: Commit }) {
  return (
    <li className="tier-edit-row">
      <label className="tier-edit-color" style={{ background: t.color, color: labelColor(t) }} title="Colour">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#ff7f7f'} onChange={(e) => commit(editTier(list, t.id, { color: e.target.value }), `${t.id}:color`)} aria-label={`Colour of tier ${i + 1}`} />
        Aa
      </label>
      <input className="text-input" value={t.label} onChange={(e) => commit(editTier(list, t.id, { label: e.target.value }), `${t.id}:label`)} aria-label={`Name of tier ${i + 1}`} maxLength={80} />
      <select className="select" value={t.textColor ?? ''} onChange={(e) => commit(editTier(list, t.id, { textColor: e.target.value || undefined }))} aria-label={`Text colour of tier ${i + 1}`} title="Text colour">
        {TEXT_OPTS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="tier-edit-tools">
        <button className="icon-btn" disabled={i === 0} onClick={() => commit(moveTier(list, t.id, -1))} aria-label={`Move tier ${i + 1} up`}>
          ↑
        </button>
        <button className="icon-btn" disabled={i === list.tiers.length - 1} onClick={() => commit(moveTier(list, t.id, 1))} aria-label={`Move tier ${i + 1} down`}>
          ↓
        </button>
        <button className="icon-btn danger" onClick={() => commit(deleteTier(list, t.id))} aria-label={`Delete tier ${i + 1}`} title={t.items.length ? 'Delete (its items go back to unranked)' : 'Delete'}>
          ✕
        </button>
      </span>
    </li>
  );
}
