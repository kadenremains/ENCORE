import { useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../store';
import { entityPath } from '../router';
import { findEntity, type Library } from '../lib/library';
import { closeArtists, finalArtist, mergeProblem, mergedAway, mergedInto } from '../lib/artistMerge';
import { EntityImg, fmtNum } from '../render/primitives';
import { ImageEditor } from '../ui/ImageEditor';

const playsOf = (lib: Library, idx: number) => {
  let n = 0;
  if (idx >= 0) for (let i = 0; i < lib.n; i++) if (lib.artist[i] === idx) n++;
  return n;
};
const plural = (n: number, w: string) => `${fmtNum(n)} ${w}${n === 1 ? '' : 's'}`;

function Group({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel-box settings-group">
      <div className="panel-box-head">
        <h3>{title}</h3>
      </div>
      {desc && <p className="muted small settings-desc">{desc}</p>}
      {children}
    </section>
  );
}

/**
 * An artist's own settings, opened from their page: merge their plays into another name (for a
 * scrobbler that sends "Lucky" for Lucki, when you can't edit Last.fm), the names merged into them,
 * and their picture.
 */
export function ArtistSettings({ artist }: { artist: string }) {
  const lib = useApp((s) => s.lib);
  const fixes = useApp((s) => s.albumPrefs.fixes);
  const [editImg, setEditImg] = useState(false);
  if (!lib) return null;
  const key = artist.toLowerCase();
  const idx = findEntity(lib, 'artist', artist, artist);
  const away = mergedAway(fixes, key);
  const name = idx >= 0 ? lib.artists[idx].name : (away?.fn ?? artist);
  return (
    <div className="page artist-settings">
      <a className="back" href={entityPath('artist', away ? away.to : name, away ? away.to : name)}>
        ← {away ? away.to : name}
      </a>
      <div className="page-head">
        <div>
          <div className="eyebrow">Artist settings</div>
          <h1 className="page-title">{name}</h1>
        </div>
      </div>
      {away ? <MergedAway name={name} groupId={away.g} to={away.to} /> : <MergeInto key={key} lib={lib} name={name} idx={idx} />}
      <MergedHere name={name} />
      {idx >= 0 && (
        <Group title="Picture" desc="The picture Encore shows for this artist, everywhere (and in your wrappeds).">
          <div className="artist-pic">
            <EntityImg kind="artist" name={name} artist={name} size={72} shape="circle" />
            <button className="btn" onClick={() => setEditImg(true)}>
              Change picture
            </button>
          </div>
        </Group>
      )}
      {editImg && <ImageEditor entity={{ kind: 'artist', name, artist: name }} onClose={() => setEditImg(false)} />}
    </div>
  );
}

/** This artist is already counted as someone else: say so, with undo. */
function MergedAway({ name, groupId, to }: { name: string; groupId: string; to: string }) {
  const undoMerges = useApp((s) => s.undoMerges);
  const [busy, setBusy] = useState(false);
  return (
    <Group title="Merged into another name" desc="Only Encore counts these together; your Last.fm history is unchanged. This syncs to your other devices.">
      <div className="merge-state">
        <p>
          {name}’s plays are counted as <a href={entityPath('artist', to, to)}>{to}</a>.
        </p>
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await undoMerges([groupId]);
            setBusy(false);
          }}
        >
          {busy ? 'Undoing…' : 'Undo the merge'}
        </button>
      </div>
    </Group>
  );
}

/** Merge this artist's plays into another name: a close match from your library, or a new name. */
function MergeInto({ lib, name, idx }: { lib: Library; name: string; idx: number }) {
  const fixes = useApp((s) => s.albumPrefs.fixes);
  const mergeArtist = useApp((s) => s.mergeArtist);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const key = name.toLowerCase();
  const own = useMemo(() => playsOf(lib, idx), [lib, idx]);
  // with nothing typed: names close to this artist's own ("Lucky" → Lucki)
  const matches = useMemo(() => closeArtists(lib, text.trim() || name, key), [lib, text, name, key]);
  const typed = text.trim();
  // an artist you already have, however it's capitalised: use their own spelling
  const existingIdx = typed ? lib.artists.findIndex((a) => a.name.toLowerCase() === typed.toLowerCase()) : -1;
  const target = existingIdx >= 0 ? lib.artists[existingIdx].name : typed;
  const problem = typed ? mergeProblem(fixes, name, target) : '';
  const lands = target ? finalArtist(fixes, target.toLowerCase()) : '';
  const landsName = lands && lands !== target.toLowerCase() ? (lib.artists.find((a) => a.name.toLowerCase() === lands)?.name ?? lands) : '';

  if (!own)
    return (
      <Group title="Merge into another name">
        <p className="muted small settings-desc">
          {name} has no plays of their own to move: they only show up as the album artist of songs scrobbled under other artists.
        </p>
      </Group>
    );

  return (
    <Group
      title="Merge into another name"
      desc={
        <>
          Count {name}’s {plural(own, 'play')} as another artist, for when a scrobbler sends the wrong artist name. Only Encore counts them together, your Last.fm history is unchanged, and it syncs to
          your other devices. Undo any time.
        </>
      }
    >
      <form
        className="merge-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!target || problem || busy) return;
          setBusy(true);
          await mergeArtist(name, target);
          const end = finalArtist(useApp.getState().albumPrefs.fixes, target.toLowerCase());
          const endName = useApp.getState().lib?.artists.find((a) => a.name.toLowerCase() === end)?.name ?? target;
          location.hash = entityPath('artist', endName, endName);
        }}
      >
        <label className="field-label" htmlFor="merge-into">
          Merge into
        </label>
        <input
          id="merge-into"
          className="text-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Artist name"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={300}
        />
        {!!matches.length && (
          <div className="merge-suggest" role="list" aria-label="Close matches in your library">
            <span className="muted small">{typed ? 'In your library' : `Close to “${name}” in your library`}</span>
            {matches.map((m) => (
              <button type="button" role="listitem" key={m.name} className={`merge-match ${m.name === target ? 'on' : ''}`} onClick={() => setText(m.name)}>
                <span>{m.name}</span>
                <span className="muted small">{plural(m.plays, 'play')}</span>
              </button>
            ))}
          </div>
        )}
        {typed && (
          <p className={`small ${problem ? 'error' : 'muted'}`}>
            {problem ||
              (existingIdx >= 0
                ? `${plural(own, 'play')} of ${name} join ${target}’s ${plural(playsOf(lib, existingIdx), 'play')}.`
                : `“${target}” isn’t in your library yet: ${name}’s ${plural(own, 'play')} will be counted under this new name.`)}
            {!problem && landsName && ` ${target} is counted as ${landsName}, so these will be too.`}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={!target || !!problem || busy}>
          {busy ? 'Merging…' : target ? `Merge into “${target}”` : 'Merge'}
        </button>
      </form>
    </Group>
  );
}

/** Names whose plays are counted as this artist (directly, or through another merge), each with undo. */
function MergedHere({ name }: { name: string }) {
  const fixes = useApp((s) => s.albumPrefs.fixes);
  const undoMerges = useApp((s) => s.undoMerges);
  const [busy, setBusy] = useState(false);
  const list = mergedInto(fixes, name.toLowerCase());
  if (!list.length) return null;
  return (
    <Group title="Merged into this artist" desc={`Plays under these names count as ${name}.`}>
      <ol className="mm-merged">
        {list.map((f) => {
          const via = f.to.toLowerCase() !== name.toLowerCase() ? f.to : '';
          return (
            <li key={f.g}>
              <span className="mm-merged-text">
                <span className="small">
                  {f.fn ?? f.from}
                  {via && <span className="muted"> (via {via})</span>}
                </span>
                <span className="muted small">{f.g.includes(':manual:') ? 'merged from the artist’s settings' : 'merged in Clean up'}</span>
              </span>
              <button
                className="mini-btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await undoMerges([f.g]);
                  setBusy(false);
                }}
              >
                Undo
              </button>
            </li>
          );
        })}
      </ol>
    </Group>
  );
}
