import { useMemo, useState } from 'react';
import { useApp } from '../../store';
import { emptyPick, type Block, type Pick, type PicksBlock, type Project } from '../model';
import { Field, Section, Segmented, Slider, TextInput, Toggle } from '../../ui/controls';
import { EmptyPicture, EntityImg, OwnPicture, fmtNum } from '../../render/primitives';
import { ImageEditor } from '../../ui/ImageEditor';
import { resolveRange } from '../../lib/range';
import { searchLibrary } from '../../lib/pickSearch';
import type { EntityKind } from '../../lib/types';
import { LayoutIcon } from './listSections';
import { ENTITY_OPTS, SHAPE_OPTS, type SetFn } from './shared';

/* Inspector for a Picks block: your own choices (award nominees, a team), in your order. */

const KIND_ONE: Record<EntityKind, string> = { artist: 'Artist', album: 'Album', track: 'Song' };

export function PicksSection({ b, set, project }: { b: PicksBlock; set: SetFn; project: Project }) {
  const [open, setOpen] = useState<string | null>(null); // the pick being chosen / edited
  const [picture, setPicture] = useState<string | null>(null); // the pick whose picture is open
  const [texts, setTexts] = useState<string | null>(null); // the pick whose texts are open
  const n = (k: keyof PicksBlock) => (v: number) => set({ [k]: v } as Partial<Block>, `${b.id}:${String(k)}`);
  const setPicks = (picks: Pick[], merge?: string) => set({ picks } as Partial<Block>, merge);
  const change = (id: string, patch: Partial<Pick>, merge?: string) => setPicks(b.picks.map((p) => (p.id === id ? dropEmpty({ ...p, ...patch }) : p)), merge);
  const move = (i: number, by: -1 | 1) => {
    const next = b.picks.slice();
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setPicks(next);
  };
  const add = () => {
    const pk = emptyPick(b.entity);
    setPicks([...b.picks, pk]);
    setOpen(pk.id);
  };
  const editingPic = b.picks.find((p) => p.id === picture);

  return (
    <>
      <Section title="Picks" right={<span className="muted small">{b.picks.filter((p) => p.name).length} chosen</span>}>
        <ol className="pick-rows">
          {b.picks.map((pk, i) => (
            <li key={pk.id} className={`pick-row ${open === pk.id ? 'open' : ''}`}>
              <div className="pick-main">
                <button className="pick-thumb" title={pk.name ? 'Change the picture' : 'Choose first'} disabled={!pk.name} onClick={() => setPicture(pk.id)}>
                  {!pk.name ? <EmptyPicture size={44} shape="rounded" color="currentColor" /> : pk.pic ? <OwnPicture pic={pk.pic} size={44} shape="rounded" /> : <EntityImg kind={pk.kind} name={pk.name} artist={pk.artist} size={44} shape="rounded" />}
                </button>
                <button className="pick-text" onClick={() => setOpen(open === pk.id ? null : pk.id)}>
                  <span className="pick-name">{pk.name ? shownName(pk) : `Choose ${KIND_ONE[pk.kind].toLowerCase()} ${i + 1}`}</span>
                  <span className="pick-sub muted small">{pk.name ? subLine(pk) : 'tap to pick'}</span>
                </button>
                <div className="pick-tools">
                  <button className="icon-btn" title="Up" disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </button>
                  <button className="icon-btn" title="Down" disabled={i === b.picks.length - 1} onClick={() => move(i, 1)}>
                    ↓
                  </button>
                  <button className="icon-btn danger" title="Remove" onClick={() => setPicks(b.picks.filter((p) => p.id !== pk.id))}>
                    ✕
                  </button>
                  <button className={`icon-btn pick-more ${texts === pk.id ? 'on' : ''}`} title="Edit the texts" aria-expanded={texts === pk.id} disabled={!pk.name} onClick={() => setTexts(texts === pk.id ? null : pk.id)}>
                    ▾
                  </button>
                </div>
              </div>
              {open === pk.id && <PickEditor pk={pk} block={b} project={project} onChange={(patch, merge) => change(pk.id, patch, merge)} onDone={() => setOpen(null)} />}
              {texts === pk.id && pk.name && <PickTexts pk={pk} onChange={(patch, merge) => change(pk.id, patch, merge)} />}
            </li>
          ))}
        </ol>
        <div className="row gap">
          <button className="btn small" onClick={add}>
            + Add {KIND_ONE[b.entity].toLowerCase()}
          </button>
        </div>
        <Field label="New picks are">
          <Segmented value={b.entity} options={ENTITY_OPTS} onChange={(v) => set({ entity: v } as Partial<Block>)} />
        </Field>
      </Section>

      <Section title="Layout">
        <div className="layout-grid">
          {(
            [
              ['list', 'List'],
              ['ledger', 'Ledger'],
              ['grid', 'Grid'],
              ['hero', 'Hero + list'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} className={`layout-opt ${b.layout === v ? 'on' : ''}`} onClick={() => set({ layout: v } as Partial<Block>)}>
              <LayoutIcon kind={v} />
              <span>{l}</span>
            </button>
          ))}
        </div>
        {b.layout === 'grid' && (
          <Field label="Columns">
            <Slider value={b.columns} min={1} max={6} onChange={n('columns')} />
          </Field>
        )}
        <Field label="Item size">
          <Slider value={b.itemScale} min={0.4} max={2} step={0.01} onChange={n('itemScale')} />
        </Field>
        <Field label="Spacing">
          <Slider value={b.gap} min={0} max={100} onChange={n('gap')} />
        </Field>
        <div className="toggles">
          <Toggle value={b.showImages} onChange={(v) => set({ showImages: v } as Partial<Block>)} label="Pictures" />
          <Toggle value={b.showRank} onChange={(v) => set({ showRank: v } as Partial<Block>)} label="Numbers" />
          {b.layout === 'list' && <Toggle value={b.featureFirst} onChange={(v) => set({ featureFirst: v } as Partial<Block>)} label="First one bigger (the winner)" />}
        </div>
        <Field label="Picture shape">
          <Segmented value={b.imageShape} options={SHAPE_OPTS} onChange={(v) => set({ imageShape: v } as Partial<Block>)} />
        </Field>
        <Field label="Plays" hint={`"Like the wrapped" follows Wrapped → Show plays on picks (${project.showPlays ? 'on' : 'off'} now)`}>
          <Segmented
            value={b.plays}
            options={[
              { value: 'auto', label: 'Like the wrapped' },
              { value: 'show', label: 'Show' },
              { value: 'hide', label: 'Hide' },
            ]}
            onChange={(v) => set({ plays: v } as Partial<Block>)}
          />
        </Field>
        {(b.plays === 'show' || (b.plays === 'auto' && project.showPlays)) && (
          <Field label="Count label">
            <TextInput value={b.countLabel} onChange={(v) => set({ countLabel: v } as Partial<Block>, `${b.id}:cl`)} placeholder="plays" />
          </Field>
        )}
      </Section>

      {editingPic && editingPic.name && (
        <ImageEditor
          entity={{ kind: editingPic.kind, name: editingPic.name, artist: editingPic.artist }}
          onClose={() => setPicture(null)}
          forPick={{ pic: editingPic.pic, onSave: (pic) => change(editingPic.id, { pic: pic ?? undefined }) }}
        />
      )}
    </>
  );
}

/** A pick's name as it will show. */
const shownName = (pk: Pick) => pk.title ?? pk.feat ?? pk.name;

/** The line under a pick's name, as it will show. */
function subLine(pk: Pick) {
  if (pk.sub !== undefined) return pk.sub || '(nothing)';
  if (pk.feat) return `on ${pk.name} by ${pk.artist}`;
  return pk.kind === 'artist' ? 'Artist' : pk.artist;
}

/** Keep a pick tidy: empty optional fields aren't stored. */
function dropEmpty(p: Pick): Pick {
  const out = { ...p };
  if (!out.feat) delete out.feat;
  if (out.title === undefined) delete out.title;
  if (out.sub === undefined) delete out.sub;
  if (!out.pic) delete out.pic;
  return out;
}

/** Choosing one pick: search your history, or type it. */
function PickEditor({ pk, block, project, onChange, onDone }: { pk: Pick; block: PicksBlock; project: Project; onChange: (patch: Partial<Pick>, merge?: string) => void; onDone: () => void }) {
  const lib = useApp((s) => s.lib);
  const [kind, setKind] = useState<EntityKind>(pk.kind);
  const [q, setQ] = useState('');
  const [by, setBy] = useState('');
  const results = useMemo(() => (lib ? searchLibrary(lib, kind, q, resolveRange(block.range ?? project.range)) : []), [lib, kind, q, block.range, project.range]);
  const choose = (name: string, artist: string) => {
    // a new choice starts clean: its own picture and lines belonged to the old one
    onChange({ kind, name, artist, pic: undefined, title: undefined, feat: undefined, sub: undefined });
    setQ('');
    onDone();
  };
  const typed = q.trim();
  return (
    <div className="pick-editor">
      <Segmented value={kind} options={ENTITY_OPTS} onChange={setKind} />
      <input className="text-input" autoFocus placeholder={`Search your ${kind === 'artist' ? 'artists' : kind === 'album' ? 'albums' : 'songs'}…`} value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="pick-results">
        {results.map((r) => (
          <li key={`${r.name}\u0000${r.artist}`}>
            <button onClick={() => choose(r.name, r.artist)}>
              <EntityImg kind={kind} name={r.name} artist={r.artist} size={36} shape="rounded" />
              <span className="pick-text">
                <span className="pick-name">{r.name}</span>
                <span className="pick-sub muted small">
                  {kind === 'artist' ? '' : `${r.artist} · `}
                  {r.plays ? `${fmtNum(r.plays)} plays${r.inRange ? '' : ' (all time)'}` : 'not played'}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {typed && (
        <div className="pick-typed">
          {kind !== 'artist' && <input className="text-input" placeholder="by (artist)" value={by} onChange={(e) => setBy(e.target.value)} />}
          <button className="btn small" disabled={kind !== 'artist' && !by.trim()} onClick={() => choose(typed, kind === 'artist' ? typed : by.trim())}>
            Use “{typed}” as typed
          </button>
          <span className="muted small">For someone who isn't in your history (a producer, say).</span>
        </div>
      )}
      <div className="row gap end">
        <button className="btn small" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

/**
 * A pick's texts, written your way (from the ▾ on its row): the name, a song's featured artist, the
 * line under it. Empty fields show the usual text; "Reset to default" clears them all.
 */
function PickTexts({ pk, onChange }: { pk: Pick; onChange: (patch: Partial<Pick>, merge?: string) => void }) {
  const edited = pk.title !== undefined || !!pk.feat || pk.sub !== undefined;
  return (
    <div className="pick-editor pick-texts">
      <Field label={pk.kind === 'artist' ? 'Name' : pk.kind === 'album' ? 'Album title' : 'Song title'} hint="As it shows on the slide. Its picture and plays still come from what you picked.">
        <TextInput value={pk.title ?? ''} onChange={(v) => onChange({ title: v === '' ? undefined : v }, `${pk.id}:title`)} placeholder={pk.feat ?? pk.name} />
      </Field>
      {pk.kind === 'track' && (
        <Field label="Featured artist" hint={`Shown first, the song under it: "Che" · "on ${pk.name} by ${pk.artist}". The picture stays the song's cover.`}>
          <TextInput value={pk.feat ?? ''} onChange={(v) => onChange({ feat: v || undefined }, `${pk.id}:feat`)} placeholder="e.g. Che" />
        </Field>
      )}
      <Field label={pk.kind === 'artist' ? 'Line under the name' : 'Artist line'} hint="Collabs: list everyone on it.">
        <TextInput value={pk.sub ?? ''} onChange={(v) => onChange({ sub: v === '' ? undefined : v }, `${pk.id}:sub`)} placeholder={subLine({ ...pk, sub: undefined }) === 'Artist' ? '(none)' : subLine({ ...pk, sub: undefined })} />
      </Field>
      <div className="row gap end">
        <button className="btn small" disabled={!edited} onClick={() => onChange({ title: undefined, feat: undefined, sub: undefined })}>
          Reset to default
        </button>
      </div>
    </div>
  );
}
