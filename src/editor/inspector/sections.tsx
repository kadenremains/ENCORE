import { useEffect, useRef } from 'react';
import { type Block, FONTS, type ImageBlock, type Project, STATS, type ShapeBlock, type StatBlock, type TextBlock } from '../model';
import { ColorInput, Field, Section, Segmented, Select, Slider, TextInput, Toggle, UploadButton } from '../../ui/controls';
import { TOKENS, defaultStatLabel } from '../../render/blocks';
import { BlockImages, SHAPE_OPTS, type SetFn } from './shared';

/* Inspector parts for text, stat, image and shape blocks. */

export function TextSection({ b, set }: { b: TextBlock; set: SetFn }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const f = () => ref.current?.focus();
    window.addEventListener('sw:focus-text', f);
    return () => window.removeEventListener('sw:focus-text', f);
  }, []);
  const n = (k: keyof TextBlock) => (v: number) => set({ [k]: v } as Partial<Block>, `${b.id}:${String(k)}`);
  return (
    <>
      <Section title="Text">
        <textarea ref={ref} className="text-input big" rows={4} value={b.text} onChange={(e) => set({ text: e.target.value }, `${b.id}:text`)} />
        <div className="tokens">
          {TOKENS.map((t) => (
            <button key={t} className="chip" onClick={() => set({ text: b.text + t })}>
              {t}
            </button>
          ))}
        </div>
        <p className="muted small">Tokens fill in live from your stats for this block's time range.</p>
      </Section>
      <Section title="Typography">
        <Field label="Font">
          <Segmented
            value={b.fontRole}
            onChange={(v) => set({ fontRole: v })}
            options={[
              { value: 'heading', label: 'Heading' },
              { value: 'body', label: 'Body' },
              { value: 'custom', label: 'Custom' },
            ]}
          />
        </Field>
        {b.fontRole === 'custom' && (
          <Field label="Custom font">
            <Select value={b.font ?? 'inter'} options={FONTS.map((f) => ({ value: f.id, label: f.label }))} onChange={(v) => set({ font: v })} />
          </Field>
        )}
        <Field label="Size">
          <Slider value={b.size} min={10} max={400} onChange={n('size')} />
        </Field>
        <Field label="Weight">
          <Slider value={b.weight} min={100} max={900} step={100} onChange={n('weight')} />
        </Field>
        <Field label="Letter spacing">
          <Slider value={b.letterSpacing} min={-20} max={40} step={0.5} onChange={n('letterSpacing')} />
        </Field>
        <Field label="Line height">
          <Slider value={b.lineHeight} min={0.6} max={2} step={0.01} onChange={n('lineHeight')} />
        </Field>
        <Field label="Align">
          <Segmented
            value={b.align}
            onChange={(v) => set({ align: v })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' },
            ]}
          />
        </Field>
        <Field label="Vertical">
          <Segmented
            value={b.valign}
            onChange={(v) => set({ valign: v })}
            options={[
              { value: 'top', label: 'Top' },
              { value: 'center', label: 'Middle' },
              { value: 'bottom', label: 'Bottom' },
            ]}
          />
        </Field>
        <div className="row gap wrap">
          <Toggle value={b.uppercase} onChange={(v) => set({ uppercase: v })} label="UPPERCASE" />
          <Toggle value={b.italic} onChange={(v) => set({ italic: v })} label="Italic" />
          <Toggle value={b.useAccent} onChange={(v) => set({ useAccent: v })} label="Accent color" />
        </div>
      </Section>
    </>
  );
}

export function StatSection({ b, set }: { b: StatBlock; set: SetFn }) {
  const n = (k: keyof StatBlock) => (v: number) => set({ [k]: v } as Partial<Block>, `${b.id}:${String(k)}`);
  return (
    <>
      <Section title="Data">
        <Field label="Stat">
          <Select value={b.stat} options={STATS.map((s) => ({ value: s.id, label: s.label }))} onChange={(v) => set({ stat: v })} />
        </Field>
        <Field label="Label">
          <TextInput value={b.label} placeholder={defaultStatLabel(b.stat)} onChange={(v) => set({ label: v }, `${b.id}:label`)} />
        </Field>
        <Field label="Detail line">
          <Segmented
            value={b.sub}
            onChange={(v) => set({ sub: v })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'custom', label: 'Custom' },
              { value: 'none', label: 'None' },
            ]}
          />
        </Field>
        {b.sub === 'custom' && <TextInput value={b.subText} onChange={(v) => set({ subText: v }, `${b.id}:sub`)} />}
        <div className="grid2">
          <Field label="Before number">
            <TextInput value={b.prefix} onChange={(v) => set({ prefix: v }, `${b.id}:pre`)} />
          </Field>
          <Field label="After number">
            <TextInput value={b.suffix} onChange={(v) => set({ suffix: v }, `${b.id}:suf`)} />
          </Field>
        </div>
      </Section>
      <Section title="Style">
        <Field label="Number size (max)">
          <Slider value={b.size} min={20} max={500} onChange={n('size')} />
        </Field>
        <Field label="Align">
          <Segmented
            value={b.align}
            onChange={(v) => set({ align: v })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'center', label: 'Center' },
              { value: 'right', label: 'Right' },
            ]}
          />
        </Field>
        <Field label="Label position">
          <Segmented
            value={b.labelPosition}
            onChange={(v) => set({ labelPosition: v })}
            options={[
              { value: 'above', label: 'Above' },
              { value: 'below', label: 'Below' },
            ]}
          />
        </Field>
        <Toggle value={b.useAccent} onChange={(v) => set({ useAccent: v })} label="Number in accent color" />
      </Section>
    </>
  );
}

export function ImageSection({ b, set, project }: { b: ImageBlock; set: SetFn; project: Project }) {
  const n = (k: keyof ImageBlock) => (v: number) => set({ [k]: v } as Partial<Block>, `${b.id}:${String(k)}`);
  return (
    <>
      <Section title="Image">
        <Field label="Source">
          <Segmented
            value={b.source}
            onChange={(v) => set({ source: v })}
            options={[
              { value: 'artist', label: 'Artist' },
              { value: 'album', label: 'Album' },
              { value: 'track', label: 'Song' },
              { value: 'upload', label: 'Upload' },
            ]}
          />
        </Field>
        {b.source !== 'upload' ? (
          <>
            <Field label="Which rank">
              <Slider value={b.rank} min={1} max={50} onChange={n('rank')} />
            </Field>
            <Toggle value={b.caption} onChange={(v) => set({ caption: v })} label="Name & plays caption" />
            {b.caption && (
              <>
                <Field label="Caption size">
                  <Slider value={b.captionSize} min={16} max={200} onChange={n('captionSize')} />
                </Field>
                <Toggle value={b.fade} onChange={(v) => set({ fade: v })} label="Dark fade behind caption" />
              </>
            )}
          </>
        ) : (
          <UploadButton className="btn primary" onImage={(src) => set({ src, zoom: 1, fx: 50, fy: 50 })}>
            {b.src ? 'Replace image' : 'Upload image'}
          </UploadButton>
        )}
      </Section>
      <Section title="Crop & filters">
        <Field label="Shape">
          <Segmented value={b.shape} options={SHAPE_OPTS} onChange={(v) => set({ shape: v })} />
        </Field>
        <Field label="Zoom">
          <Slider value={b.zoom} min={1} max={4} step={0.01} onChange={n('zoom')} />
        </Field>
        <Field label="Horizontal focus">
          <Slider value={b.fx} min={0} max={100} onChange={n('fx')} />
        </Field>
        <Field label="Vertical focus">
          <Slider value={b.fy} min={0} max={100} onChange={n('fy')} />
        </Field>
        <Field label="Black & white">
          <Slider value={b.grayscale} min={0} max={1} step={0.01} onChange={n('grayscale')} />
        </Field>
        <Field label="Brightness">
          <Slider value={b.brightness} min={0.2} max={1.8} step={0.01} onChange={n('brightness')} />
        </Field>
        <Field label="Blur">
          <Slider value={b.blur} min={0} max={40} onChange={n('blur')} />
        </Field>
      </Section>
      {b.source !== 'upload' && <BlockImages block={b} project={project} kind={b.source} />}
    </>
  );
}

export function ShapeSection({ b, set }: { b: ShapeBlock; set: SetFn }) {
  return (
    <Section title="Shape">
      <Field label="Shape">
        <Segmented
          value={b.shape}
          onChange={(v) => set({ shape: v })}
          options={[
            { value: 'rect', label: 'Box' },
            { value: 'circle', label: 'Circle' },
            { value: 'line', label: 'Line' },
          ]}
        />
      </Field>
      <Toggle value={b.useAccent} onChange={(v) => set({ useAccent: v })} label="Use accent color" />
      {!b.useAccent && (
        <Field label="Fill">
          <ColorInput value={b.fill} onChange={(v) => set({ fill: v ?? '#ffffff' })} />
        </Field>
      )}
      <Field label={b.shape === 'line' ? 'Thickness' : 'Outline only (thickness)'}>
        <Slider value={b.stroke} min={0} max={60} onChange={(v) => set({ stroke: v }, `${b.id}:stroke`)} />
      </Field>
    </Section>
  );
}
