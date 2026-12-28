import { useEditor } from '../editorStore';
import { PicksSection } from './picksSection';
import { CardSection } from './cardSection';
import { type Block, type CardStyle, FONTS, type Project } from '../model';
import { ColorInput, Field, NumberInput, RangePicker, Section, Segmented, Select, Slider, TextInput, Toggle } from '../../ui/controls';
import { ChartSection, LeaderboardSection, MonthsSection, TopListSection } from './listSections';
import { ImageSection, ShapeSection, StatSection, TextSection } from './sections';
import { type SetFn } from './shared';

/* Editing the selected block: its common settings, then the part for its kind. */

export const TYPE_LABEL: Record<Block['type'], string> = {
  text: 'Text',
  toplist: 'Top list',
  leaderboard: 'Leaderboard',
  stat: 'Big stat',
  image: 'Image',
  chart: 'Chart',
  months: '#1 by month',
  shape: 'Shape',
  picks: 'Picks',
  card: 'Card',
};

export function BlockInspector({ block, project }: { block: Block; project: Project }) {
  const st = useEditor.getState(); // only its actions (they never change): no extra re-render per edit
  const set = (patch: Partial<Block>, merge?: string) => st.updateBlock(block.id, patch, merge);
  const sNum = (k: keyof Block) => (v: number) => set({ [k]: v } as Partial<Block>, `${block.id}:${String(k)}`);

  return (
    <>
      <div className="inspector-head">
        <div>
          <div className="eyebrow">{TYPE_LABEL[block.type]}</div>
          <input className="name-input" value={block.name ?? ''} placeholder={block.title || TYPE_LABEL[block.type]} onChange={(e) => set({ name: e.target.value }, `${block.id}:name`)} />
        </div>
        <div className="row tight">
          <button className="icon-btn" title="Bring forward" onClick={() => st.reorder(block.id, 'up')}>
            ↑
          </button>
          <button className="icon-btn" title="Send backward" onClick={() => st.reorder(block.id, 'down')}>
            ↓
          </button>
          <button className="icon-btn" title={block.locked ? 'Unlock' : 'Lock position'} onClick={() => set({ locked: !block.locked })}>
            {block.locked ? '🔒' : '🔓'}
          </button>
          <button className="icon-btn" title="Duplicate (⌘D)" onClick={() => st.duplicateBlock(block.id)}>
            ⧉
          </button>
          <button className="icon-btn danger" title="Delete" onClick={() => st.deleteBlock(block.id)}>
            🗑
          </button>
        </div>
      </div>

      <TypeSection block={block} set={set} project={project} />

      {block.type !== 'shape' && (
        <Section title="Time range" defaultOpen={!!block.range}>
          <Toggle value={!block.range} onChange={(v) => set({ range: v ? null : { ...project.range } })} label="Same as the wrapped" />
          {block.range && <RangePicker value={block.range} onChange={(r) => set({ range: r })} />}
        </Section>
      )}

      {block.type !== 'text' && block.type !== 'shape' && block.type !== 'card' && (
        <Section title="Title">
          <Toggle value={block.showTitle} onChange={(v) => set({ showTitle: v })} label="Show title" />
          {block.showTitle && (
            <>
              <Field label="Title text">
                <TextInput value={block.title} onChange={(v) => set({ title: v }, `${block.id}:title`)} />
              </Field>
              <Field label="Title size">
                <Slider value={block.titleSize} min={12} max={120} onChange={sNum('titleSize')} />
              </Field>
            </>
          )}
        </Section>
      )}

      <Section title="Box & colors" defaultOpen={false}>
        <Field label="Background">
          <Segmented<CardStyle>
            value={block.card}
            onChange={(v) => set({ card: v, padding: v !== 'none' && block.padding === 0 ? 32 : block.padding })}
            options={[
              { value: 'none', label: 'None' },
              { value: 'glass', label: 'Glass' },
              { value: 'solid', label: 'Solid' },
              { value: 'outline', label: 'Line' },
            ]}
          />
        </Field>
        {block.card !== 'none' && (
          <Field label="Box color">
            <ColorInput value={block.cardColor} onChange={(v) => set({ cardColor: v })} allowClear />
          </Field>
        )}
        {/* (a card has its corners, text color and font with its picture and caption) */}
        {block.type !== 'card' && (
          <Field label="Corner radius">
            <Slider value={block.radius} min={0} max={200} onChange={sNum('radius')} />
          </Field>
        )}
        <Field label="Padding">
          <Slider value={block.padding} min={0} max={160} onChange={sNum('padding')} />
        </Field>
        {block.type !== 'card' && (
          <>
            <Field label="Text color">
              <ColorInput value={block.color} onChange={(v) => set({ color: v })} allowClear />
            </Field>
            <Field label="Accent color">
              <ColorInput value={block.accent} onChange={(v) => set({ accent: v })} allowClear />
            </Field>
            <Field label="Font">
              <Select value={block.font ?? ''} options={[{ value: '', label: 'Theme body font' }, ...FONTS.map((f) => ({ value: f.id, label: f.label }))]} onChange={(v) => set({ font: v || undefined })} />
            </Field>
          </>
        )}
        <Field label="Opacity">
          <Slider value={block.opacity} min={0} max={1} step={0.01} onChange={sNum('opacity')} />
        </Field>
        <Field label="Rotation">
          <Slider value={block.rotation} min={-180} max={180} onChange={sNum('rotation')} suffix="°" />
        </Field>
      </Section>

      <Section title="Position & size" defaultOpen={false}>
        <div className="grid2">
          <Field label="X">
            <NumberInput value={block.x} onChange={(x) => set({ x })} />
          </Field>
          <Field label="Y">
            <NumberInput value={block.y} onChange={(y) => set({ y })} />
          </Field>
          <Field label="Width">
            <NumberInput value={block.w} min={10} onChange={(w) => set({ w })} />
          </Field>
          <Field label="Height">
            <NumberInput value={block.h} min={10} onChange={(h) => set({ h })} />
          </Field>
        </div>
        <div className="row gap wrap">
          <button className="btn small" onClick={() => set({ x: Math.round((project.format.w - block.w) / 2) })}>
            Center horizontally
          </button>
          <button className="btn small" onClick={() => set({ x: 0, w: project.format.w })}>
            Full width
          </button>
          <button className="btn small" onClick={() => set({ x: 80, w: project.format.w - 160 })}>
            Full width (margins)
          </button>
        </div>
      </Section>
    </>
  );
}

export function TypeSection({ block, set, project }: { block: Block; set: SetFn; project: Project }) {
  switch (block.type) {
    case 'text':
      return <TextSection b={block} set={set} />;
    case 'toplist':
      return <TopListSection b={block} set={set} project={project} />;
    case 'leaderboard':
      return <LeaderboardSection b={block} set={set} project={project} />;
    case 'stat':
      return <StatSection b={block} set={set} />;
    case 'image':
      return <ImageSection b={block} set={set} project={project} />;
    case 'chart':
      return <ChartSection b={block} set={set} />;
    case 'months':
      return <MonthsSection b={block} set={set} project={project} />;
    case 'shape':
      return <ShapeSection b={block} set={set} />;
    case 'card':
      return <CardSection b={block} set={set} project={project} />;
    case 'picks':
      return <PicksSection b={block} set={set} project={project} />;
  }
}
