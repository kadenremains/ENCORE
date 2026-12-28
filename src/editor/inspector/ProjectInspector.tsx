import { useRef } from 'react';
import { useApp } from '../../store';
import { useEditor } from '../editorStore';
import { FONTS, FORMATS, type Project, THEMES, type Theme } from '../model';
import { ColorInput, Field, NumberInput, RangePicker, Section, Segmented, Select, Slider, Toggle, UploadButton } from '../../ui/controls';
import { backgroundCss, bgPlacement, slideTheme, useBackgroundSrc } from '../../render/SlideCanvas';
import { reportBroken } from '../../lib/images';
import { MyPictureControls } from '../../ui/MyPicture';
import { HideArtists } from './shared';
import { WatermarkSection } from './watermarkSection';

/* Editing the whole wrapped when no block is selected: size, theme, background. */

/** the largest custom wrapped size, per side (bigger ones are too much for phones to draw) */
export const MAX_SIDE = 4000;

export const BG_KEYS: (keyof Theme)[] = ['bgType', 'bg1', 'bg2', 'bg3', 'angle', 'bgImage', 'bgImageSource', 'bgImageOpacity', 'bgImageBlur', 'bgImageX', 'bgImageY', 'bgImageZoom', 'grain'];

export function ProjectInspector({ project }: { project: Project }) {
  const st = useEditor();
  const slide = project.slides[st.slideIdx];
  // a slide has its own background exactly when it has its own theme
  const bgScope: 'all' | 'slide' = slide.theme ? 'slide' : 'all';
  const theme = project.theme;
  const eff = slideTheme(project, slide);
  const avatar = useApp((st) => st.user?.image);
  const setTheme = (patch: Partial<Theme>, merge?: string) =>
    st.update((p) => {
      p.theme = { ...p.theme, ...patch };
    }, merge);
  const setBg = (patch: Partial<Theme>, merge?: string) => {
    if (bgScope === 'all') return setTheme(patch, merge);
    st.update((p) => {
      const s = p.slides[st.slideIdx];
      s.theme = { ...(s.theme ?? {}), ...patch };
    }, merge);
  };
  const changeFormat = (w: number, h: number, id: string, label: string) =>
    st.update((p) => {
      const sx = w / p.format.w;
      const sy = h / p.format.h;
      p.slides.forEach((s) =>
        s.blocks.forEach((b) => {
          b.x = Math.round(b.x * sx);
          b.w = Math.round(b.w * sx);
          b.y = Math.round(b.y * sy);
          b.h = Math.round(b.h * sy);
        }),
      );
      p.format = { id, label, w, h };
    });

  return (
    <>
      <div className="inspector-head">
        <div>
          <div className="eyebrow">Wrapped settings</div>
          <input className="name-input" value={project.name} onChange={(e) => st.update((p) => void (p.name = e.target.value), 'name')} />
        </div>
      </div>
      <p className="muted small pad">Select something on the canvas to edit it. These settings apply to the whole wrapped.</p>

      <Section title="Time range">
        <RangePicker value={project.range} onChange={(r) => st.update((p) => void (p.range = r))} />
        <p className="muted small">Every block uses this unless you give it its own range.</p>
      </Section>

      <WatermarkSection project={project} slideIdx={st.slideIdx} />

      <Section title="Picks">
        <Toggle value={!!project.showPlays} onChange={(v) => st.update((p) => void (p.showPlays = v || undefined))} label="Show plays on picks" />
        <p className="muted small">Your plays next to every pick (award nominees, teams), counted for each block's time range. A Picks block can also show or hide them on its own.</p>
      </Section>
      <Section title="Hide artists">
        <HideArtists project={project} />
      </Section>

      <Section title="Size">
        <div className="format-grid">
          {FORMATS.map((f) => (
            <button key={f.id} className={`format-opt ${project.format.id === f.id ? 'on' : ''}`} onClick={() => changeFormat(f.w, f.h, f.id, f.label)}>
              <span className="format-shape" style={{ aspectRatio: `${f.w} / ${f.h}` }} />
              <span>{f.label}</span>
              <span className="muted small">
                {f.w}×{f.h}
              </span>
            </button>
          ))}
        </div>
        <div className="grid2">
          <Field label="Width">
            {/* applied when you're done typing: every block is rescaled to the new size */}
            <NumberInput value={project.format.w} min={200} max={MAX_SIDE} live={false} onChange={(w) => changeFormat(w, project.format.h, 'custom', 'Custom')} />
          </Field>
          <Field label="Height">
            <NumberInput value={project.format.h} min={200} max={MAX_SIDE} live={false} onChange={(h) => changeFormat(project.format.w, h, 'custom', 'Custom')} />
          </Field>
        </div>
      </Section>

      <Section title="Theme">
        <div className="theme-grid">
          {THEMES.map((t) => (
            <button key={t.name} className={`theme-opt ${theme.name === t.name ? 'on' : ''}`} onClick={() => st.update((p) => void ((p.theme = { ...t }), p.slides.forEach((s) => delete s.theme)))}>
              <span className="theme-swatch" style={{ background: backgroundCss(t), color: t.text }}>
                <span style={{ fontFamily: FONTS.find((f) => f.id === t.headingFont)?.family, fontWeight: 800 }}>Aa</span>
                <span className="dot" style={{ background: t.accent }} />
              </span>
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Background">
        <Segmented
          value={bgScope}
          onChange={(v) => {
            if (v === bgScope) return;
            if (v === 'all')
              st.update((p) => {
                delete p.slides[st.slideIdx].theme;
              });
            else
              st.update((p) => {
                const s = p.slides[st.slideIdx];
                s.theme = Object.fromEntries(BG_KEYS.map((k) => [k, p.theme[k]])) as Partial<Theme>;
              });
          }}
          options={[
            { value: 'all', label: 'All slides' },
            { value: 'slide', label: 'This slide only' },
          ]}
        />
        <Field label="Style">
          <Segmented
            value={eff.bgType}
            onChange={(v) => setBg({ bgType: v })}
            options={[
              { value: 'solid', label: 'Solid' },
              { value: 'linear', label: 'Gradient' },
              { value: 'radial', label: 'Radial' },
              { value: 'mesh', label: 'Mesh' },
            ]}
          />
        </Field>
        <Field label="Color 1">
          <ColorInput value={eff.bg1} onChange={(v) => setBg({ bg1: v ?? '#000000' }, 'bg1')} />
        </Field>
        {eff.bgType !== 'solid' && (
          <Field label="Color 2">
            <ColorInput value={eff.bg2} onChange={(v) => setBg({ bg2: v ?? '#000000' }, 'bg2')} />
          </Field>
        )}
        {eff.bgType === 'mesh' && (
          <Field label="Color 3">
            <ColorInput value={eff.bg3} onChange={(v) => setBg({ bg3: v ?? '#000000' }, 'bg3')} />
          </Field>
        )}
        {eff.bgType === 'linear' && (
          <Field label="Angle">
            <Slider value={eff.angle} min={0} max={360} onChange={(v) => setBg({ angle: v }, 'angle')} suffix="°" />
          </Field>
        )}
        <Field label="Film grain">
          <Slider value={eff.grain} min={0} max={1} step={0.01} onChange={(v) => setBg({ grain: v }, 'grain')} />
        </Field>
        <Field label="Background image">
          <Select
            value={eff.bgImageSource && eff.bgImageSource !== 'upload' ? eff.bgImageSource : eff.bgImage ? 'upload' : 'none'}
            onChange={(v) =>
              setBg(
                v === 'none'
                  ? { bgImageSource: 'upload', bgImage: undefined }
                  : { bgImageSource: v as Theme['bgImageSource'], ...((v === 'artist' || v === 'album') && eff.bgImageBlur === 0 ? { bgImageBlur: 40, bgImageOpacity: 0.2 } : {}) },
              )
            }
            options={[
              { value: 'none', label: 'None' },
              { value: 'album', label: 'Your #1 album' },
              { value: 'artist', label: 'Your #1 artist' },
              { value: 'avatar', label: 'Your Last.fm profile picture' },
              { value: 'mine', label: 'My picture (saved to your account)' },
              ...(eff.bgImageSource === 'upload' && eff.bgImage ? [{ value: 'upload', label: 'Picture uploaded to this wrapped' }] : []),
            ]}
          />
        </Field>
        {eff.bgImageSource === 'mine' && <MyPictureControls />}
        {eff.bgImageSource === 'avatar' && !avatar && <p className="muted small">Your Last.fm profile doesn't have a picture yet. Add one on last.fm and it'll show up here after the next sync.</p>}
        {eff.bgImageSource === 'upload' && eff.bgImage && (
          <div className="row gap">
            <UploadButton className="btn" onImage={(src) => setBg({ bgImage: src, bgImageSource: 'upload' })}>
              Replace image
            </UploadButton>
            <button className="btn danger" onClick={() => setBg({ bgImage: undefined })}>
              Remove
            </button>
          </div>
        )}
        {(eff.bgImage || (eff.bgImageSource && eff.bgImageSource !== 'upload')) && (
          <>
            <BgFramer project={project} theme={eff} onChange={setBg} />
            <Field label="Image opacity">
              <Slider value={eff.bgImageOpacity} min={0} max={1} step={0.01} onChange={(v) => setBg({ bgImageOpacity: v }, 'bgio')} />
            </Field>
            <Field label="Image blur">
              <Slider value={eff.bgImageBlur} min={0} max={80} onChange={(v) => setBg({ bgImageBlur: v }, 'bgib')} />
            </Field>
          </>
        )}
      </Section>

      <Section title="Colors & fonts">
        <Field label="Text">
          <ColorInput value={theme.text} onChange={(v) => setTheme({ text: v ?? '#ffffff' }, 'text')} />
        </Field>
        <Field label="Secondary text">
          <ColorInput value={theme.muted} onChange={(v) => setTheme({ muted: v ?? '#999999' }, 'muted')} />
        </Field>
        <Field label="Accent">
          <ColorInput value={theme.accent} onChange={(v) => setTheme({ accent: v ?? '#ffffff' }, 'accent')} />
        </Field>
        <Field label="Glass box tint">
          <ColorInput value={theme.card} onChange={(v) => setTheme({ card: v ?? 'rgba(255,255,255,0.08)' }, 'card')} />
        </Field>
        <Field label="Heading font">
          <Select value={theme.headingFont} options={FONTS.map((f) => ({ value: f.id, label: f.label }))} onChange={(v) => setTheme({ headingFont: v })} />
        </Field>
        <Field label="Body & label font">
          <Select value={theme.bodyFont} options={FONTS.map((f) => ({ value: f.id, label: f.label }))} onChange={(v) => setTheme({ bodyFont: v })} />
        </Field>
        <Field label="Names font" hint="Artist, album and song names in lists">
          <Select value={theme.nameFont ?? ''} options={[{ value: '', label: 'Same as body' }, ...FONTS.map((f) => ({ value: f.id, label: f.label }))]} onChange={(v) => setTheme({ nameFont: v || undefined })} />
        </Field>
        <Field label="Heading letter spacing">
          <Slider value={theme.headingTracking ?? 0} min={-0.1} max={0.4} step={0.01} onChange={(v) => setTheme({ headingTracking: v }, 'tracking')} suffix="em" />
        </Field>
        <div className="toggles">
          <Toggle value={!!theme.frame} onChange={(v) => setTheme({ frame: v })} label="Frame & corners" />
          <Toggle value={!!theme.sharp} onChange={(v) => setTheme({ sharp: v })} label="Sharp corners" />
        </div>
      </Section>

      <Section title="Listening time" defaultOpen={false}>
        <Field label="Average song length" hint="Last.fm doesn't record durations, so minutes are estimated as plays × this.">
          <Slider value={project.avgTrackMinutes} min={1} max={10} step={0.1} onChange={(v) => st.update((p) => void (p.avgTrackMinutes = v), 'avg')} suffix="min" />
        </Field>
      </Section>
    </>
  );
}

/** Upload / replace / remove the account-wide background picture. */
/** Drag-to-frame preview for the background picture, in the slide's real proportions. */
export function BgFramer({ project, theme, onChange }: { project: Project; theme: Theme; onChange: (patch: Partial<Theme>, merge?: string) => void }) {
  const lib = useApp((st) => st.lib)!;
  const src = useBackgroundSrc(lib, project, theme);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  if (!src) return null;
  const { w, h } = project.format;
  const zoom = theme.bgImageZoom ?? 1;
  const x = theme.bgImageX ?? 50;
  const y = theme.bgImageY ?? 50;
  // keep tall formats from getting huge in the panel
  const maxH = 260;
  const width = Math.min(1, (maxH * w) / h / 268) * 100;
  return (
    <div className="bg-framer">
      <span className="field-label">Position · drag the picture</span>
      <div
        ref={boxRef}
        className="bg-framer-box"
        style={{ aspectRatio: `${w} / ${h}`, width: `${width}%`, background: backgroundCss(theme) }}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { sx: e.clientX, sy: e.clientY, x, y };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const el = boxRef.current;
          if (!d || !el) return;
          // moving the picture right shows more of its left side: focus point moves the other way
          const kx = 100 / (el.clientWidth * zoom);
          const ky = 100 / (el.clientHeight * zoom);
          onChange(
            {
              bgImageX: Math.round(Math.max(0, Math.min(100, d.x - (e.clientX - d.sx) * kx)) * 10) / 10,
              bgImageY: Math.round(Math.max(0, Math.min(100, d.y - (e.clientY - d.sy) * ky)) * 10) / 10,
            },
            'bgpos',
          );
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <img src={src} alt="" draggable={false} onError={() => reportBroken(src)} style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: Math.max(0.35, theme.bgImageOpacity), ...bgPlacement(theme) }} />
      </div>
      <Field label="Zoom">
        <Slider value={zoom} min={1} max={4} step={0.01} onChange={(v) => onChange({ bgImageZoom: v }, 'bgzoom')} />
      </Field>
      {(x !== 50 || y !== 50 || zoom !== 1) && (
        <button className="btn small" onClick={() => onChange({ bgImageX: 50, bgImageY: 50, bgImageZoom: 1 })}>
          Reset position
        </button>
      )}
    </div>
  );
}
