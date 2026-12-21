import { useMemo, useRef, useState } from 'react';
import { useApp } from '../../store';
import { Segmented } from '../../ui/controls';
import { EntityImg, fmtNum } from '../../render/primitives';
import { searchLibrary } from '../../lib/pickSearch';
import { resolveRange } from '../../lib/range';
import { fileToDataUrl } from '../../lib/images';
import { addItems, itemKey, newItem, nextTop, type TierItem, type TierItemKind, type TierList } from '../../lib/tiers';
import type { EntityKind } from '../../lib/types';

const KIND_OPTS: { value: EntityKind; label: string }[] = [
  { value: 'track', label: 'Songs' },
  { value: 'album', label: 'Albums' },
  { value: 'artist', label: 'Artists' },
];
const ONE: Record<EntityKind, string> = { artist: 'artist', album: 'album', track: 'song' };

type Tab = 'search' | 'top' | 'type' | 'pictures';

/** Adding to a tier list: search your history, the next ones from your top, typed in, or your own pictures. */
export function AddPanel({ list, onAdd, onClose }: { list: TierList; onAdd: (next: TierList, note: string) => void; onClose: () => void }) {
  const lib = useApp((s) => s.lib)!;
  const [tab, setTab] = useState<Tab>('search');
  const [kind, setKind] = useState<EntityKind>(list.kind);
  const [q, setQ] = useState('');
  const [n, setN] = useState(10);
  const [typed, setTyped] = useState({ kind: list.kind as TierItemKind, name: '', artist: '' });
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const range = useMemo(() => resolveRange(list.range), [list.range]);
  const found = useMemo(() => (tab === 'search' ? searchLibrary(lib, kind, q, range, 30) : []), [lib, kind, q, range, tab]);
  const have = useMemo(() => new Set(Object.values(list.items).map(itemKey)), [list.items]);

  const add = (items: TierItem[], what: string) => {
    const r = addItems(list, items);
    const msg = r.added ? `Added ${r.added === 1 ? what : `${r.added} ${what}`} to unranked.` : 'Already in your list.';
    setNote(msg);
    if (r.added) onAdd(r.list, msg);
  };

  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="modal tier-add" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label="Add to the tier list">
        <div className="modal-head">
          <h3>Add to the list</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <Segmented
          value={tab}
          options={[
            { value: 'search', label: 'Search' },
            { value: 'top', label: 'From your top' },
            { value: 'type', label: 'Type one' },
            { value: 'pictures', label: 'Pictures' },
          ]}
          onChange={(t) => {
            setTab(t);
            setNote('');
          }}
        />
        {(tab === 'search' || tab === 'top') && (
          <div className="tier-add-kind">
            <Segmented value={kind} options={KIND_OPTS} onChange={setKind} />
          </div>
        )}

        {tab === 'search' && (
          <>
            <input className="text-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search your ${ONE[kind]}s`} aria-label="Search" />
            <ol className="tier-found">
              {found.map((f) => {
                const it = newItem(kind, f.name, f.artist);
                const added = have.has(itemKey(it));
                return (
                  <li key={`${f.name}\u0000${f.artist}`}>
                    <button className="tier-found-row" disabled={added} onClick={() => add([it], `“${f.name}”`)}>
                      <EntityImg kind={kind} name={f.name} artist={f.artist} size={40} shape={kind === 'artist' ? 'circle' : 'rounded'} />
                      <span className="tier-found-text">
                        <span className="tier-found-name">{f.name}</span>
                        <span className="muted small">
                          {kind !== 'artist' && `${f.artist} · `}
                          {fmtNum(f.plays)} plays{f.inRange ? '' : ' (all time)'}
                        </span>
                      </span>
                      <span className="tier-found-add">{added ? '✓' : '+'}</span>
                    </button>
                  </li>
                );
              })}
              {!found.length && <li className="muted small">Nothing in your history matches.</li>}
            </ol>
          </>
        )}

        {tab === 'top' && (
          <div className="tier-add-top">
            <p className="muted small">Your most played {ONE[kind]}s in the list’s time range that aren’t in it yet, going down your chart.</p>
            <div className="row gap wrap">
              {[5, 10, 25, 50, 100].map((x) => (
                <button key={x} className={`chip ${n === x ? 'on' : ''}`} onClick={() => setN(x)}>
                  {x}
                </button>
              ))}
            </div>
            <button className="btn primary" onClick={() => add(nextTop(lib, list, kind, n), `${ONE[kind]}s`)}>
              Add the next {n} {ONE[kind]}s
            </button>
          </div>
        )}

        {tab === 'type' && (
          <form
            className="tier-add-type"
            onSubmit={(e) => {
              e.preventDefault();
              const name = typed.name.trim();
              if (!name) return;
              add([newItem(typed.kind, name, typed.artist.trim())], `“${name}”`);
              setTyped({ ...typed, name: '', artist: '' });
            }}
          >
            <p className="muted small">Anything, even if it isn’t in your history: its picture is looked up like any other (or set your own after).</p>
            <Segmented value={typed.kind as EntityKind} options={KIND_OPTS} onChange={(k) => setTyped({ ...typed, kind: k })} />
            <input className="text-input" value={typed.name} onChange={(e) => setTyped({ ...typed, name: e.target.value })} placeholder={`The ${ONE[typed.kind as EntityKind] ?? 'name'}’s name`} aria-label="Name" maxLength={200} />
            {typed.kind !== 'artist' && <input className="text-input" value={typed.artist} onChange={(e) => setTyped({ ...typed, artist: e.target.value })} placeholder="By (artist)" aria-label="Artist" maxLength={200} />}
            <button className="btn primary" type="submit" disabled={!typed.name.trim()}>
              Add it
            </button>
          </form>
        )}

        {tab === 'pictures' && (
          <div className="tier-add-top">
            <p className="muted small">Upload pictures to rank anything: each one becomes an item named after its file (rename it after).</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={async (e) => {
                const files = [...(e.target.files ?? [])].slice(0, 60);
                e.target.value = '';
                if (!files.length) return;
                setNote('Reading pictures…');
                const items: TierItem[] = [];
                for (const f of files) {
                  try {
                    const src = await fileToDataUrl(f, 600);
                    items.push(newItem('custom', f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || 'Picture', '', { pic: { src, zoom: 1, x: 50, y: 50 } }));
                  } catch {
                    /* not a picture this browser can read */
                  }
                }
                add(items, 'pictures');
              }}
            />
            <button className="btn primary" onClick={() => fileRef.current?.click()}>
              Choose pictures
            </button>
          </div>
        )}
        {note && (
          <p className="small tier-add-note" role="status">
            {note}
          </p>
        )}
      </div>
    </div>
  );
}
