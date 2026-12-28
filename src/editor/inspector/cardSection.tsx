import { useRef, useState } from 'react';
import { useApp } from '../../store';
import { type Block, type CardBlock, FONTS, type Pick, type Project, emptyPick } from '../model';
import { useEditor } from '../editorStore';
import { ColorInput, Field, Section, Segmented, Select, Slider, TextInput, Toggle } from '../../ui/controls';
import { EmptyPicture, EntityImg, OwnPicture } from '../../render/primitives';
import { cardItem, cardPicture, usualCaption } from '../../render/card';
import { useRenderCtx } from '../../render/SlideCanvas';
import type { Library } from '../../lib/library';
import { reportBroken, useEntityImage, useWorkingPicture } from '../../lib/images';
import { ImageEditor } from '../../ui/ImageEditor';
import type { RankedItem } from '../../lib/types';
import { PickEditor } from './picksSection';
import { ENTITY_OPTS, type SetFn } from './shared';

/* Inspector for a Card: who it's about, its picture, its caption and the fade. */

type Props = { b: CardBlock; set: SetFn; project: Project };

export function CardSection(props: Props) {
  const lib = useApp((s) => s.lib);
  return lib ? <CardSettings {...props} lib={lib} /> : null;
}

/** Texts written for one artist or song don't follow to the next, unless they fill themselves in. */
const keepIfFills = (t: string | undefined) => (t?.includes('{') ? t : undefined);

function CardSettings({ b, set, project, lib }: Props & { lib: Library }) {
  const username = useApp((s) => s.user?.name ?? s.username);
  const slideIdx = useEditor((s) => s.slideIdx);
  const ctx = useRenderCtx(lib, project, project.slides[slideIdx], username);
  const [choosing, setChoosing] = useState(false);
  const [picture, setPicture] = useState(false);
  const change = (patch: Partial<CardBlock>, merge?: string) => set(patch as Partial<Block>, merge);
  const n = (k: keyof CardBlock) => (v: number) => change({ [k]: v }, `${b.id}:${String(k)}`);
  // someone else: their own framing and texts
  const other = (patch: Partial<CardBlock>, merge?: string) => change({ fx: undefined, fy: undefined, zoom: 1, captionTitle: keepIfFills(b.captionTitle), captionSub: keepIfFills(b.captionSub), ...patch }, merge);

  const it = cardItem(ctx, b);
  const chosen = it && !it.empty ? it : null;
  const usual = it ? usualCaption(b, it) : { title: '', sub: '' };
  const who = chosen && cardPicture(b, chosen);
  const asPick = (x: RankedItem): Pick => (b.source === 'pick' ? b.pick : { ...emptyPick(x.kind), name: x.name, artist: x.artist });

  return (
    <>
      <div className="card-settings">
      <Section title="Who it's about">
        <div className="pick-row card-who">
          <div className="pick-main">
            <button className="pick-thumb" title={chosen ? 'Change the picture' : 'Choose first'} disabled={!chosen} onClick={() => setPicture(true)}>
              {!chosen || !who ? <EmptyPicture size={44} shape="rounded" color="currentColor" /> : chosen.pic ? <OwnPicture pic={chosen.pic} size={44} shape="rounded" /> : <EntityImg {...who} size={44} shape="rounded" />}
            </button>
            <button className="pick-text" onClick={() => setChoosing(!choosing)}>
              <span className="pick-name">{chosen ? chosen.name : it ? usual.title : 'Nothing played in this range'}</span>
              <span className="pick-sub muted small">{b.source === 'top' ? `Your #${b.rank}${chosen ? ` ${{ artist: 'artist', album: 'album', track: 'song' }[chosen.kind]}` : ''}` : 'Your pick'}</span>
            </button>
            <button className="btn small" onClick={() => setChoosing(!choosing)}>
              {choosing ? 'Close' : 'Choose'}
            </button>
          </div>
          {choosing && (
            <PickEditor
              pk={b.source === 'pick' ? b.pick : emptyPick(b.entity)}
              range={b.range ?? project.range}
              onChange={(p) => other({ source: 'pick', pick: { ...emptyPick(p.kind!), name: p.name!, artist: p.artist! }, entity: p.kind! })}
              onDone={() => setChoosing(false)}
            />
          )}
        </div>
        <Field label="Or your #1, #2…" hint="Follows the time range by itself.">
          <Segmented value={b.source === 'top' ? b.entity : ('' as CardBlock['entity'])} options={ENTITY_OPTS.map((o) => ({ ...o, label: `#1 ${{ artist: 'artist', album: 'album', track: 'song' }[o.value]}` }))} onChange={(v) => other({ source: 'top', entity: v, rank: 1 })} />
        </Field>
        {b.source === 'top' && (
          <Field label="Which rank">
            <Slider value={b.rank} min={1} max={50} onChange={(v) => other({ rank: Math.max(1, Math.round(v)) }, `${b.id}:rank`)} />
          </Field>
        )}
        <button className="btn small" disabled={b.x === 0 && b.y === 0 && b.w === project.format.w && b.h === project.format.h && !b.rotation} onClick={() => change({ x: 0, y: 0, w: project.format.w, h: project.format.h, rotation: 0, radius: 0 })}>
          Fill the whole slide
        </button>
      </Section>

      <Section title="Caption">
        <Toggle value={b.caption} onChange={(v) => change({ caption: v })} label="Show the caption" />
        {b.caption && (
          <>
            <Field label="Small line above">
              <TextInput value={b.kicker} onChange={(v) => change({ kicker: v }, `${b.id}:kicker`)} placeholder="e.g. Artist of the year" />
            </Field>
            <Field label="Big line">
              <TextInput multiline value={b.captionTitle ?? ''} onChange={(v) => change({ captionTitle: v === '' ? undefined : v }, `${b.id}:title`)} placeholder={usual.title} />
            </Field>
            <Toggle value={b.showSub} onChange={(v) => change({ showSub: v })} label="Line under it" />
            {b.showSub && (
              <>
                <Field label="Line under it" hint="Empty shows the usual lines. {name}, {artist}, {plays}, {range} and {user} fill in by themselves.">
                  <TextInput multiline value={b.captionSub ?? ''} onChange={(v) => change({ captionSub: v === '' ? undefined : v }, `${b.id}:sub`)} placeholder={usual.sub || '(none)'} />
                </Field>
                {b.captionSub === undefined && <Toggle value={b.showPlays} onChange={(v) => change({ showPlays: v })} label="Plays" />}
              </>
            )}
            {(b.captionTitle !== undefined || b.captionSub !== undefined || !!b.kicker) && (
              <button className="btn small" onClick={() => change({ captionTitle: undefined, captionSub: undefined, kicker: '' })}>
                Reset the text
              </button>
            )}
            <Field label="Text size">
              <Slider value={b.captionScale} min={0.3} max={3} step={0.05} onChange={n('captionScale')} />
            </Field>
            <Field label="Align">
              <Segmented
                value={b.align}
                onChange={(v) => change({ align: v })}
                options={[
                  { value: 'left', label: 'Left' },
                  { value: 'center', label: 'Center' },
                  { value: 'right', label: 'Right' },
                ]}
              />
            </Field>
            <Field label="Font">
              <Select value={b.font ?? ''} options={[{ value: '', label: 'Theme heading font' }, ...FONTS.map((f) => ({ value: f.id, label: f.label }))]} onChange={(v) => change({ font: v || undefined })} />
            </Field>
            <Field label="Text color">
              <ColorInput value={b.color} onChange={(v) => change({ color: v }, `${b.id}:color`)} allowClear placeholder="automatic" />
            </Field>
            {b.kicker && (
              <Field label="Small line's color">
                <ColorInput value={b.accent} onChange={(v) => change({ accent: v }, `${b.id}:accent`)} allowClear placeholder="same as the text" />
              </Field>
            )}
            <Toggle value={b.uppercase} onChange={(v) => change({ uppercase: v })} label="UPPERCASE" />
          </>
        )}
      </Section>

      <Section title="Fade">
        <Toggle value={b.fade} onChange={(v) => change({ fade: v })} label="Fade behind the caption" />
        {b.fade && (
          <>
            <Field label="Color">
              <ColorInput value={b.fadeColor} onChange={(v) => change({ fadeColor: v ?? '#000000' }, `${b.id}:fadeColor`)} />
            </Field>
            <Field label="How far it reaches">
              <Slider value={b.fadeHeight} min={10} max={100} onChange={n('fadeHeight')} suffix="%" />
            </Field>
            <Field label="Strength">
              <Slider value={b.fadeStrength} min={0.1} max={1} step={0.01} onChange={n('fadeStrength')} />
            </Field>
          </>
        )}
        <Field label="Caption and fade at the">
          <Segmented
            value={b.captionAt}
            onChange={(v) => change({ captionAt: v })}
            options={[
              { value: 'top', label: 'Top' },
              { value: 'bottom', label: 'Bottom' },
            ]}
          />
        </Field>
      </Section>

      <Section title="Picture">
        {chosen && (
          <button className="btn small" onClick={() => setPicture(true)}>
            Change the picture
          </button>
        )}
        {chosen && chosen.kind !== 'artist' && !chosen.pic && (
          <Field label="Show">
            <Segmented
              value={b.photo}
              onChange={(v) => change({ photo: v, fx: undefined, fy: undefined, zoom: 1 })}
              options={[
                { value: 'auto', label: 'The cover' },
                { value: 'artist', label: "The artist's photo" },
              ]}
            />
          </Field>
        )}
        <Field label="Fit" hint={b.fit === 'whole' ? 'Nothing cropped: a blurred copy fills the rest.' : undefined}>
          <Segmented
            value={b.fit}
            onChange={(v) => change({ fit: v, fx: undefined, fy: undefined, zoom: 1 })}
            options={[
              { value: 'fill', label: 'Fill the card' },
              { value: 'whole', label: 'Whole picture' },
            ]}
          />
        </Field>
        {chosen && who && <CardFramer b={b} item={chosen} who={who} onChange={change} />}
        <Field label="Rounded corners">
          <Slider value={b.radius} min={0} max={300} onChange={n('radius')} />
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
      </div>

      {picture && chosen && who && (
        <ImageEditor
          entity={who}
          onClose={() => setPicture(false)}
          forPick={{
            pic: chosen.pic,
            // a picture of its own belongs to this artist or song, so the card stays on them
            onSave: (pic) => change({ fx: undefined, fy: undefined, zoom: 1, ...(pic || b.source === 'pick' ? { source: 'pick', pick: { ...asPick(chosen), pic: pic ?? undefined } } : {}) }),
          }}
        />
      )}
    </>
  );
}

/** Drag to place the picture, in the card's own proportions. */
function CardFramer({ b, item, who, onChange }: { b: CardBlock; item: RankedItem; who: { kind: RankedItem['kind']; name: string; artist: string }; onChange: (patch: Partial<CardBlock>, merge?: string) => void }) {
  const auto = useEntityImage(who.kind, who.name, who.artist);
  const own = item.pic ?? auto;
  const src = useWorkingPicture(own?.src);
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const drag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null);
  if (!own || !src) return null;
  const whole = b.fit === 'whole';
  const x = b.fx ?? (whole ? 50 : own.x);
  const y = b.fy ?? (whole ? (b.captionAt === 'top' ? 100 : 0) : own.y);
  const zoom = b.zoom * (whole && item.pic ? 1 : own.zoom);
  const w = b.w - b.padding * 2;
  const h = b.h - b.padding * 2;
  const width = Math.min(1, (260 * w) / h / 268) * 100;
  const clamp = (v: number) => Math.round(Math.max(0, Math.min(100, v)) * 10) / 10;
  return (
    <div className="bg-framer">
      <span className="field-label">Position · drag the picture</span>
      <div
        ref={box}
        className="bg-framer-box"
        style={{ aspectRatio: `${w} / ${h}`, width: `${width}%` }}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture(e.pointerId);
          drag.current = { sx: e.clientX, sy: e.clientY, x, y };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const el = box.current;
          const pic = img.current;
          if (!d || !el || !pic?.naturalWidth) return;
          // how much the drawn picture is bigger (or smaller) than the box is how far it can go
          const scale = (whole ? Math.min : Math.max)(el.clientWidth / pic.naturalWidth, el.clientHeight / pic.naturalHeight) * zoom;
          const roomX = el.clientWidth - pic.naturalWidth * scale;
          const roomY = el.clientHeight - pic.naturalHeight * scale;
          onChange(
            {
              fx: Math.abs(roomX) < 2 ? d.x : clamp(d.x + ((e.clientX - d.sx) * 100) / roomX),
              fy: Math.abs(roomY) < 2 ? d.y : clamp(d.y + ((e.clientY - d.sy) * 100) / roomY),
            },
            `${b.id}:frame`,
          );
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <img
          ref={img}
          src={src}
          alt=""
          draggable={false}
          onError={() => reportBroken(src)}
          style={{ width: '100%', height: '100%', objectFit: whole ? 'contain' : 'cover', objectPosition: `${x}% ${y}%`, transform: zoom !== 1 ? `scale(${zoom})` : undefined, transformOrigin: `${x}% ${y}%` }}
        />
      </div>
      <Field label="Zoom">
        <Slider value={b.zoom} min={whole ? 0.3 : 1} max={4} step={0.01} onChange={(v) => onChange({ zoom: v }, `${b.id}:zoom`)} />
      </Field>
      {(b.fx !== undefined || b.fy !== undefined || b.zoom !== 1) && (
        <button className="btn small" onClick={() => onChange({ fx: undefined, fy: undefined, zoom: 1 })}>
          Reset position
        </button>
      )}
    </div>
  );
}
