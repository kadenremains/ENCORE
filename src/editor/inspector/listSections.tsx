import { type Block, type ChartBlock, type LeaderboardBlock, type MonthsBlock, type Project, type TopListBlock } from '../model';
import { Field, RangePicker, Section, Segmented, Select, Slider, TextInput, Toggle } from '../../ui/controls';
import { type EntityKind } from '../../lib/types';
import { BlockImages, ENTITY_OPTS, HideArtists, SHAPE_OPTS, type SetFn } from './shared';

/* Inspector parts for blocks that list things: top lists, leaderboards, charts, months. */

export function TopListSection({ b, set, project }: { b: TopListBlock; set: SetFn; project: Project }) {
  const n = (k: keyof TopListBlock) => (v: number) => set({ [k]: v } as Partial<Block>, `${b.id}:${String(k)}`);
  return (
    <>
      <Section title="Data">
        <Field label="Show">
          <Segmented value={b.entity} options={ENTITY_OPTS} onChange={(v) => set({ entity: v, title: autoTitle(b.title, b.entity, v) })} />
        </Field>
        <Toggle value={b.discoveries} onChange={(v) => set({ discoveries: v })} label="Only new discoveries (first heard in range)" />
        <Field label="How many">
          <Slider value={b.count} min={1} max={50} onChange={n('count')} />
        </Field>
        <Field label="Start at rank" hint="e.g. 2 to skip your #1 when it's shown elsewhere">
          <Slider value={b.offset + 1} min={1} max={50} onChange={(v) => set({ offset: v - 1 }, `${b.id}:offset`)} />
        </Field>
        <HideArtists project={project} block={b} />
      </Section>
      <Section title="Layout">
        <div className="layout-grid">
          {(
            [
              ['list', 'List'],
              ['ledger', 'Ledger'],
              ['grid', 'Grid'],
              ['collage', 'Collage'],
              ['podium', 'Podium'],
              ['hero', 'Hero + list'],
              ['bars', 'Bars'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} className={`layout-opt ${b.layout === v ? 'on' : ''}`} onClick={() => set({ layout: v })}>
              <LayoutIcon kind={v} />
              <span>{l}</span>
            </button>
          ))}
        </div>
        {(b.layout === 'grid' || b.layout === 'collage') && (
          <Field label="Columns">
            <Slider value={b.columns} min={1} max={8} onChange={n('columns')} />
          </Field>
        )}
        <Field label="Item size">
          <Slider value={b.itemScale} min={0.4} max={2} step={0.01} onChange={n('itemScale')} />
        </Field>
        <Field label="Spacing">
          <Slider value={b.gap} min={0} max={100} onChange={n('gap')} />
        </Field>
        <div className="toggles">
          <Toggle value={b.showImages} onChange={(v) => set({ showImages: v })} label="Images" />
          <Toggle value={b.showRank} onChange={(v) => set({ showRank: v })} label="Rank numbers" />
          <Toggle value={b.showCounts} onChange={(v) => set({ showCounts: v })} label="Play counts" />
          {b.entity !== 'artist' && <Toggle value={b.showSub} onChange={(v) => set({ showSub: v })} label="Artist name" />}
          {b.layout === 'list' && <Toggle value={b.featureFirst} onChange={(v) => set({ featureFirst: v })} label="Make #1 bigger" />}
        </div>
        <Field label="Image shape">
          <Segmented value={b.imageShape} options={SHAPE_OPTS} onChange={(v) => set({ imageShape: v })} />
        </Field>
        <Field label="Count label">
          <TextInput value={b.countLabel} onChange={(v) => set({ countLabel: v }, `${b.id}:cl`)} placeholder="plays" />
        </Field>
      </Section>
      <BlockImages block={b} project={project} kind={b.entity} />
    </>
  );
}

export function autoTitle(current: string, from: EntityKind, to: EntityKind) {
  const names: Record<EntityKind, string> = { artist: 'Artists', album: 'Albums', track: 'Songs' };
  return current.includes(names[from]) ? current.replace(names[from], names[to]) : current;
}

export function LayoutIcon({ kind }: { kind: TopListBlock['layout'] }) {
  const c = 'currentColor';
  const box = (x: number, y: number, w: number, h: number, o = 1) => <rect x={x} y={y} width={w} height={h} rx={1.5} fill={c} opacity={o} />;
  return (
    <svg viewBox="0 0 40 30" width={40} height={30}>
      {kind === 'list' && [0, 1, 2, 3].map((i) => <g key={i}>{box(2, 2 + i * 7, 5, 5)}{box(10, 3 + i * 7, 26, 3, 0.5)}</g>)}
      {kind === 'grid' && [0, 1, 2].flatMap((r) => [0, 1, 2].map((cI) => <g key={`${r}${cI}`}>{box(4 + cI * 11, 1 + r * 10, 9, 6)}{box(4 + cI * 11, 8 + r * 10, 7, 1.2, 0.5)}</g>))}
      {kind === 'collage' && [0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((cI) => <g key={`${r}${cI}`}>{box(2 + cI * 9.3, 1 + r * 9.5, 8.5, 8.5)}</g>))}
      {kind === 'podium' && (
        <>
          {box(15, 2, 10, 8)}
          {box(3, 6, 9, 7)}
          {box(28, 8, 9, 6)}
          {box(15, 12, 10, 16, 0.6)}
          {box(3, 15, 9, 13, 0.4)}
          {box(28, 17, 9, 11, 0.3)}
        </>
      )}
      {kind === 'hero' && (
        <>
          {box(2, 1, 36, 15)}
          {[0, 1].map((i) => <g key={i}>{box(2, 19 + i * 5.5, 4, 4)}{box(9, 20 + i * 5.5, 25, 2, 0.5)}</g>)}
        </>
      )}
      {kind === 'ledger' && [0, 1, 2, 3].map((i) => <g key={i}>{box(2, 3 + i * 7, 3, 2, 0.5)}{box(7, 1.5 + i * 7, 5, 5)}{box(14, 2.5 + i * 7, 14, 2)}{box(31, 2 + i * 7, 7, 3)}{box(7, 6.8 + i * 7, 30 - i * 6, 0.6, 0.6)}</g>)}
      {kind === 'bars' && [0, 1, 2, 3].map((i) => <g key={i}>{box(2, 2 + i * 7, 36 - i * 7, 4, 1 - i * 0.18)}</g>)}
    </svg>
  );
}

export function LeaderboardSection({ b, set, project }: { b: LeaderboardBlock; set: SetFn; project: Project }) {
  const n = (k: keyof LeaderboardBlock) => (v: number) => set({ [k]: v } as Partial<Block>, `${b.id}:${String(k)}`);
  return (
    <>
      <Section title="Data">
        <Field label="Show">
          <Segmented value={b.entity} options={ENTITY_OPTS} onChange={(v) => set({ entity: v })} />
        </Field>
        <Field label="How many">
          <Slider value={b.count} min={3} max={30} onChange={n('count')} />
        </Field>
        <Field label="Movement compared to">
          <Select
            value={b.compare}
            options={[
              { value: 'previous', label: 'The period before' },
              { value: 'custom', label: 'A custom range' },
              { value: 'none', label: 'Nothing (hide movement)' },
            ]}
            onChange={(v) => set({ compare: v, compareRange: v === 'custom' ? (b.compareRange ?? { preset: 'last-year' }) : b.compareRange })}
          />
        </Field>
        {b.compare === 'custom' && <RangePicker value={b.compareRange ?? { preset: 'last-year' }} onChange={(r) => set({ compareRange: r })} />}
        <HideArtists project={project} block={b} />
      </Section>
      <Section title="Style">
        <Field label="Item size">
          <Slider value={b.itemScale} min={0.4} max={2} step={0.01} onChange={n('itemScale')} />
        </Field>
        <div className="toggles">
          <Toggle value={b.showMovement} onChange={(v) => set({ showMovement: v })} label="▲▼ movement" />
          <Toggle value={b.showBars} onChange={(v) => set({ showBars: v })} label="Play bars" />
          <Toggle value={b.showImages} onChange={(v) => set({ showImages: v })} label="Images" />
          <Toggle value={b.showCounts} onChange={(v) => set({ showCounts: v })} label="Play counts" />
          {b.entity !== 'artist' && <Toggle value={b.showSub} onChange={(v) => set({ showSub: v })} label="Artist name" />}
        </div>
        <Field label="Image shape">
          <Segmented value={b.imageShape} options={SHAPE_OPTS} onChange={(v) => set({ imageShape: v })} />
        </Field>
        <Field label="Count label">
          <TextInput value={b.countLabel} onChange={(v) => set({ countLabel: v }, `${b.id}:cl`)} placeholder="plays" />
        </Field>
      </Section>
      <BlockImages block={b} project={project} kind={b.entity} />
    </>
  );
}

export function ChartSection({ b, set }: { b: ChartBlock; set: SetFn }) {
  return (
    <Section title="Chart">
      <Field label="Type">
        <Select
          value={b.chart}
          onChange={(v) => set({ chart: v })}
          options={[
            { value: 'timeline', label: 'Listening over time' },
            { value: 'clock', label: '24h clock' },
            { value: 'hours', label: 'Hour of day (bars)' },
            { value: 'weekdays', label: 'Day of week' },
          ]}
        />
      </Field>
      {b.chart === 'timeline' && (
        <Field label="Group by">
          <Segmented
            value={b.bucket}
            onChange={(v) => set({ bucket: v })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'day', label: 'Day' },
              { value: 'week', label: 'Week' },
              { value: 'month', label: 'Month' },
              { value: 'year', label: 'Year' },
            ]}
          />
        </Field>
      )}
      {b.chart !== 'clock' && (
        <Field label="Style">
          <Segmented
            value={b.style}
            onChange={(v) => set({ style: v })}
            options={[
              { value: 'bars', label: 'Bars' },
              { value: 'area', label: 'Area' },
            ]}
          />
        </Field>
      )}
      <Toggle value={b.showLabels} onChange={(v) => set({ showLabels: v })} label="Labels" />
      <Toggle value={b.highlightPeak} onChange={(v) => set({ highlightPeak: v })} label="Highlight the peak" />
    </Section>
  );
}

export function MonthsSection({ b, set, project }: { b: MonthsBlock; set: SetFn; project: Project }) {
  return (
    <>
      <Section title="Data">
        <Field label="Show">
          <Segmented value={b.entity} options={ENTITY_OPTS} onChange={(v) => set({ entity: v })} />
        </Field>
        <Field label="Columns">
          <Slider value={b.columns} min={1} max={6} onChange={(v) => set({ columns: v }, `${b.id}:cols`)} />
        </Field>
        <Toggle value={b.showImages} onChange={(v) => set({ showImages: v })} label="Images" />
        <Toggle value={b.showCounts} onChange={(v) => set({ showCounts: v })} label="Play counts" />
        <Field label="Image shape">
          <Segmented value={b.imageShape} options={SHAPE_OPTS} onChange={(v) => set({ imageShape: v })} />
        </Field>
      </Section>
      <BlockImages block={b} project={project} kind={b.entity} />
    </>
  );
}
