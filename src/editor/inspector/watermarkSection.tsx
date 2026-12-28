import { Field, ColorInput, Section, Segmented, Select, Slider, TextInput, Toggle, UploadButton } from '../../ui/controls';
import { useApp } from '../../store';
import { useEditor } from '../editorStore';
import { FONTS, type Project, type Watermark, type WatermarkPos } from '../model';
import { WATERMARK_SECTION, turnOnWatermark } from '../watermark';

const PLACES: { value: WatermarkPos; label: string; title: string }[] = [
  { value: 'tl', label: '↖', title: 'Top left' },
  { value: 'tc', label: '↑', title: 'Top middle' },
  { value: 'tr', label: '↗', title: 'Top right' },
  { value: 'bl', label: '↙', title: 'Bottom left' },
  { value: 'bc', label: '↓', title: 'Bottom middle' },
  { value: 'br', label: '↘', title: 'Bottom right' },
];

/** The wrapped's watermark: a logo and / or handle in a corner of every slide. */
export function WatermarkSection({ project, slideIdx }: { project: Project; slideIdx: number }) {
  const update = useEditor((s) => s.update);
  const avatar = useApp((s) => s.user?.image);
  const m = project.watermark;
  const slide = project.slides[slideIdx];
  const set = (patch: Partial<Watermark>, merge?: string) => update((p) => void (p.watermark = { ...p.watermark!, ...patch }), merge && `wm:${merge}`);
  return (
    <div id={WATERMARK_SECTION} className="card-settings">
      <Section title="Watermark">
        <Toggle value={!!m?.on} onChange={(v) => (v ? void turnOnWatermark() : set({ on: false }))} label="Logo or handle on every slide" />
        {!m?.on && <p className="muted small">Like a news page's: your handle, a logo or both, in a corner. Set it up once and your next wrapped starts with the same one when you turn it on.</p>}
        {m?.on && (
          <>
            <Toggle value={!slide.noWatermark} onChange={(v) => update((p) => void (p.slides[slideIdx].noWatermark = v ? undefined : true))} label="Show on this slide" />
            <Field label="Text" hint="{user} is your Last.fm name, {range} the time range. Leave it empty for just a logo.">
              <TextInput value={m.text} onChange={(v) => set({ text: v }, 'text')} placeholder="@yourhandle" />
            </Field>
            <Field label="Logo">
              <Segmented
                value={m.logo}
                onChange={(v) => set({ logo: v, logoShape: v === 'avatar' ? 'circle' : 'original' })}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'upload', label: 'Upload' },
                  { value: 'avatar', label: 'Profile pic' },
                ]}
              />
            </Field>
            {m.logo === 'avatar' && !avatar && <p className="muted small">Your Last.fm profile doesn't have a picture yet.</p>}
            {m.logo === 'upload' && (
              <UploadButton className={m.src ? 'btn' : 'btn primary'} onImage={(src) => set({ src })}>
                {m.src ? 'Replace logo' : 'Upload logo'}
              </UploadButton>
            )}
            {m.logo !== 'none' && (
              <>
                <Field label="Logo shape">
                  <Segmented
                    value={m.logoShape}
                    onChange={(v) => set({ logoShape: v })}
                    options={[
                      { value: 'original', label: 'As it is' },
                      { value: 'rounded', label: 'Rounded' },
                      { value: 'circle', label: 'Circle' },
                    ]}
                  />
                </Field>
                <Field label="Logo size">
                  <Slider value={m.logoScale} min={0.5} max={4} step={0.05} onChange={(v) => set({ logoScale: v }, 'logo')} />
                </Field>
              </>
            )}
            <Field label="Where">
              <Segmented value={m.pos} options={PLACES} onChange={(v) => set({ pos: v })} />
            </Field>
            <Field label="Size">
              <Slider value={m.size} min={0.5} max={4} step={0.05} onChange={(v) => set({ size: v }, 'size')} />
            </Field>
            <Field label="Opacity">
              <Slider value={m.opacity} min={0.1} max={1} step={0.01} onChange={(v) => set({ opacity: v }, 'opacity')} />
            </Field>
            <Field label="Distance from the edge">
              <Slider value={m.margin} min={0} max={20} step={0.5} onChange={(v) => set({ margin: v }, 'margin')} suffix="%" />
            </Field>
            <Field label="Color" hint="Empty: your theme's text color, or white over a picture.">
              <ColorInput value={m.color} onChange={(v) => set({ color: v }, 'color')} allowClear placeholder="automatic" />
            </Field>
            <Field label="Font">
              <Select value={m.font ?? ''} options={[{ value: '', label: 'Theme body font' }, ...FONTS.map((f) => ({ value: f.id, label: f.label }))]} onChange={(v) => set({ font: v || undefined })} />
            </Field>
            <Toggle value={m.box} onChange={(v) => set({ box: v })} label="Dark box behind it" />
          </>
        )}
      </Section>
    </div>
  );
}
