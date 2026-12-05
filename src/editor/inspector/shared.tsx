import { useState } from 'react';
import { useApp } from '../../store';
import { useEditor } from '../editorStore';
import { type Block, type ImageShape, type Project } from '../model';
import { Field, Section, Select } from '../../ui/controls';
import { type RenderCtx, blockRange, imageBlockEntity } from '../../render/blocks';
import { slideTheme } from '../../render/SlideCanvas';
import { getStats } from '../../lib/library';
import { resolveRange } from '../../lib/range';
import { type EntityRef, ImageEditor } from '../../ui/ImageEditor';
import { EntityImg } from '../../render/primitives';
import { type EntityKind } from '../../lib/types';

/* What the block inspectors share: option lists, hidden artists, the pictures a block shows. */

export const ENTITY_OPTS: { value: EntityKind; label: string }[] = [
  { value: 'artist', label: 'Artists' },
  { value: 'album', label: 'Albums' },
  { value: 'track', label: 'Songs' },
];

export const SHAPE_OPTS: { value: ImageShape; label: string }[] = [
  { value: 'square', label: '■' },
  { value: 'rounded', label: '▢' },
  { value: 'circle', label: '●' },
];

export type SetFn = (patch: Partial<Block>, merge?: string) => void;

/** Artists hidden from the whole wrapped: lists, pictures, #1s and highlights. Everyone below them moves up. */
export function HideArtists({ project, block }: { project: Project; block?: Block }) {
  const lib = useApp((s) => s.lib);
  const update = useEditor((s) => s.update);
  const hidden = project.hideArtists ?? [];
  const setHidden = (next: string[]) => update((p) => void (p.hideArtists = next.length ? next : undefined));
  let options: { value: string; label: string }[] = [];
  if (lib) {
    // list artists in the block's own range (or the wrapped's), before hiding, so ranks match what you know
    const range = resolveRange(block?.range ?? project.range);
    const taken = new Set(hidden.map((a) => a.toLowerCase()));
    options = getStats(lib, range)
      .top('artist', 60)
      .filter((a) => !taken.has(a.name.toLowerCase()))
      .map((a) => ({ value: a.name, label: `#${a.rank}  ${a.name}` }));
  }
  return (
    <Field label="Hide artists" hint="For the whole wrapped: they're left out of every list, picture and #1 (with their albums and songs), and everyone below moves up">
      {hidden.length > 0 && (
        <div className="row gap wrap" style={{ marginBottom: 6 }}>
          {hidden.map((a) => (
            <button key={a} className="chip" title={`Show ${a} again`} onClick={() => setHidden(hidden.filter((x) => x !== a))}>
              {a} ✕
            </button>
          ))}
        </div>
      )}
      <Select
        value=""
        options={[{ value: '', label: options.length ? 'Add an artist to hide…' : 'No artists in this range' }, ...options]}
        onChange={(v) => v && setHidden([...hidden, v])}
      />
    </Field>
  );
}

/** Thumbnails of every entity a block shows, each with a "replace image" action. */
export function BlockImages({ block, project, kind }: { block: Block; project: Project; kind: EntityKind }) {
  const lib = useApp((s) => s.lib);
  const username = useApp((s) => s.username);
  const slideIdx = useEditor((s) => s.slideIdx);
  const [editing, setEditing] = useState<EntityRef | null>(null);
  if (!lib) return null;
  const ctx: RenderCtx = { lib, project, theme: slideTheme(project, project.slides[slideIdx]), username };
  const { stats } = blockRange(ctx, block);
  let items: { kind: EntityKind; name: string; artist: string; rank: number }[] = [];
  if (block.type === 'toplist') items = stats.top(block.entity, block.count, { discoveriesOnly: block.discoveries, offset: block.offset });
  else if (block.type === 'leaderboard') items = stats.top(block.entity, block.count);
  else if (block.type === 'months') items = stats.topPerMonth(block.entity).flatMap((m, i) => (m.item ? [{ ...m.item, rank: i + 1 }] : []));
  else if (block.type === 'image') {
    const it = imageBlockEntity(ctx, block);
    items = it ? [it] : [];
  }
  const seen = new Set<string>();
  items = items.filter((i) => (seen.has(i.name + i.artist) ? false : (seen.add(i.name + i.artist), true)));
  if (!items.length) return null;
  return (
    <Section title="Images" defaultOpen={false} right={<span className="muted small">{kind === 'artist' ? 'artist photos' : 'cover art'}</span>}>
      <p className="muted small">Missing or wrong picture? Click it to upload your own. It's saved for every wrapped.</p>
      <div className="thumbs">
        {items.map((it) => (
          <button key={it.name + it.artist} className="thumb" title={`${it.name} — replace image`} onClick={() => setEditing({ kind: it.kind, name: it.name, artist: it.artist })}>
            <EntityImg kind={it.kind} name={it.name} artist={it.artist} size={56} shape="rounded" />
            <span className="thumb-name">{it.name}</span>
          </button>
        ))}
      </div>
      {editing && <ImageEditor entity={editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}
