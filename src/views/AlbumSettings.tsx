import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { tidiedHistory, useApp } from '../store';
import { entityPath, routePath } from '../router';
import { albumKey, findEntity, type Library } from '../lib/library';
import { addToAlbum, albumFixes, albumGroup, albumOfKeys, albumReport, keysOfAlbum, takeOffAlbum, type AlbumReport } from '../lib/albumSettings';
import { songAlbumGroup } from '../lib/songSettings';
import { albumBase, lastfmLibraryUrl, lastfmPageUrl } from '../lib/mismatches';
import { rulesFor } from '../lib/rules';
import { entityKey } from '../lib/db';
import { getOverride, setOverride } from '../lib/images';
import { EntityImg, fmtNum } from '../render/primitives';
import { Cleanups, Group, Name, day, plural } from './settingsParts';

const ImageEditor = lazy(() => import('../ui/ImageEditor').then((m) => ({ default: m.ImageEditor })));

const settingsPath = (artist: string, title: string) => routePath({ name: 'albumSettings', artist, title });

interface AlbumSong {
  artist: string;
  title: string;
  plays: number;
}

/** The songs counted under an album, most played first. */
function songsOn(lib: Library, idx: number): AlbumSong[] {
  const plays = new Map<number, number>();
  for (let i = 0; i < lib.n; i++) if (lib.album[i] === idx) plays.set(lib.track[i], (plays.get(lib.track[i]) ?? 0) + 1);
  return [...plays].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ artist: lib.artists[lib.tracks[t].artist].name, title: lib.tracks[t].name, plays: n }));
}

/** The album whose settings were open last (its address, and its plays as Last.fm has them): followed when a change here renames it. */
let last: { at: string; keys: Set<string> } | null = null;

/**
 * One album's settings, opened from its page: how Last.fm has it, its name and album artist (or
 * joining it into another album), the songs on it, its cover, and every clean-up that changes it.
 */
export function AlbumSettings({ artist, title }: { artist: string; title: string }) {
  const lib = useApp((s) => s.lib);
  const prefs = useApp((s) => s.albumPrefs);
  const { rules, fixes } = prefs;
  const [editImg, setEditImg] = useState(false);
  const [report, setReport] = useState<AlbumReport | null>(null);
  const idx = lib ? findEntity(lib, 'album', title, artist) : -1;
  const album = useMemo(() => (lib && idx >= 0 ? { songs: songsOn(lib, idx), keys: keysOfAlbum(lib, idx) } : null), [lib, idx]);
  const at = albumKey(artist, title);

  // renamed by a change made here (a rename undone, a rule skipped): follow it to its new name
  useEffect(() => {
    if (album) last = { at, keys: album.keys };
    if (!lib || idx >= 0 || last?.at !== at) return;
    const now = albumOfKeys(lib, last.keys);
    if (now && albumKey(now.artist, now.name) !== at) location.replace(settingsPath(now.artist, now.name));
  }, [lib, idx, album, at]);

  // what changes it: worked out from the history as Last.fm has it (again whenever the library is rebuilt)
  useEffect(() => {
    if (!album) return;
    let live = true;
    void tidiedHistory().then((rows) => live && setReport(albumReport(rows, album.keys, rules, fixes)));
    return () => {
      live = false;
    };
  }, [album, rules, fixes]);

  if (!lib) return null;
  if (idx < 0 || !album) return <NotAnAlbum lib={lib} artist={artist} title={title} />;

  const name = lib.albums[idx].name;
  const by = lib.artists[lib.albums[idx].artist].name;
  const plays = album.songs.reduce((n, s) => n + s.plays, 0);
  const single = lib.singles.find((x) => x.key === albumKey(by, name));
  return (
    <div className="page song-settings">
      <a className="back" href={entityPath('album', name, by)}>
        ← {name}
      </a>
      <div className="page-head song-settings-head">
        <EntityImg kind="album" name={name} artist={by} size={64} />
        <div>
          <div className="eyebrow">Album settings</div>
          <h1 className="page-title">{name}</h1>
          <div className="muted">
            {by} · {plural(album.songs.length, 'song')} · {plural(plays, 'play')}
          </div>
        </div>
      </div>
      {!report ? (
        <p className="muted small">Looking through your history…</p>
      ) : (
        <>
          <OnLastfm report={report} />
          <NameSection lib={lib} idx={idx} artist={by} name={name} songs={album.songs} keys={album.keys} report={report} />
          <SongsSection lib={lib} idx={idx} artist={by} name={name} songs={album.songs} report={report} />
          {single && prefs.keep.includes(single.key) && prefs.hideSingles && <KeptSingle singleKey={single.key} />}
          <Group title="Cover" desc="The cover Encore shows for this album, everywhere (and in your wrappeds and tier lists).">
            <div className="artist-pic">
              <EntityImg kind="album" name={name} artist={by} size={72} />
              <button className="btn" onClick={() => setEditImg(true)}>
                Change cover
              </button>
            </div>
          </Group>
          <Cleanups of="album" name={name} tidy={report.ways.flatMap((w) => w.tidy)} uses={report.rules} merges={report.merges} rules={rules ?? []} skipKeys={report.skipKeys} />
        </>
      )}
      {editImg && (
        <Suspense fallback={null}>
          <ImageEditor entity={{ kind: 'album', name, artist: by }} onClose={() => setEditImg(false)} />
        </Suspense>
      )}
    </div>
  );
}

/* ---------------- not counted as an album (any more) ---------------- */

/** A one-song release (left out of albums), an album renamed or dissolved in its settings, or one that isn't there. */
function NotAnAlbum({ lib, artist, title }: { lib: Library; artist: string; title: string }) {
  const prefs = useApp((s) => s.albumPrefs);
  const setPrefs = useApp((s) => s.setAlbumPrefs);
  const undoMerges = useApp((s) => s.undoMerges);
  const [busy, setBusy] = useState(false);
  const single = lib.singles.find((x) => x.key === albumKey(artist, title));
  const g = albumGroup(artist, title);
  const own = prefs.fixes?.filter((f) => f.g === g) ?? [];
  const to = own.find((f) => f.k === 'album')?.to;
  const by = own.find((f) => f.k === 'album-artist')?.to ?? artist;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };
  return (
    <div className="page song-settings">
      <a className="back" href={routePath({ name: 'top', kind: 'album' })}>
        ← Albums
      </a>
      {single ? (
        <div className="empty big">
          <div className="eyebrow">Single</div>
          <p>
            “{single.name}” by {single.artist} only has one song ({single.track}), so it isn’t counted as an album. Count it as one to change its name, artist and songs.
          </p>
          <div className="row gap wrap" style={{ justifyContent: 'center' }}>
            <button className="btn primary" disabled={busy} onClick={() => void run(() => setPrefs({ ...prefs, keep: [...new Set([...prefs.keep, single.key])] }))}>
              Count it as an album
            </button>
            {findEntity(lib, 'track', single.track, single.artist) >= 0 && (
              <a className="btn" href={routePath({ name: 'songSettings', artist: single.artist, title: single.track })}>
                Song settings
              </a>
            )}
          </div>
        </div>
      ) : own.length ? (
        <div className="empty big">
          <p>
            {to ? (
              <>
                “{title}” by {artist} counts as{' '}
                <a href={entityPath('album', to, by)}>
                  {to} by {by}
                </a>
                .
              </>
            ) : to === '' ? (
              <>The songs on “{title}” by {artist} count under no album.</>
            ) : (
              <>
                “{title}” is credited to <a href={entityPath('album', title, by)}>{by}</a>.
              </>
            )}
          </p>
          <button className="btn" disabled={busy} onClick={() => void run(() => undoMerges([g]))}>
            {busy ? 'Undoing…' : 'Undo'}
          </button>
        </div>
      ) : (
        <p className="empty">
          “{title}” by {artist} isn’t in your albums under that name any more.
        </p>
      )}
    </div>
  );
}

/* ---------------- how Last.fm has it ---------------- */

const WAYS_SHOWN = 8;

function OnLastfm({ report }: { report: AlbumReport }) {
  const username = useApp((s) => s.username);
  const demo = useApp((s) => s.demo);
  const [all, setAll] = useState(false);
  const user = demo ? '' : username;
  const shown = all ? report.ways : report.ways.slice(0, WAYS_SHOWN);
  return (
    <Group title="How Last.fm has it" desc="Every album name these songs are scrobbled under, by song artist. Encore never changes these: everything below only changes how Encore counts them.">
      <ol className="song-ways">
        {shown.map((w) => (
          <li key={`${w.ar}\u0000${w.al}`}>
            <span className="song-way-text">
              <span>
                {w.al ? <b>{w.al}</b> : <i>no album</i>} <span className="muted">by</span> {w.ar}
              </span>
              <span className="muted small">
                {plural(w.songs, 'song')} · {plural(w.plays, 'play')} · last {day(w.last)}
              </span>
            </span>
            <a
              className="mini-btn"
              href={user ? lastfmLibraryUrl(user, w.ar, w.al || undefined) : w.al ? lastfmPageUrl('album', w.al, w.ar) : lastfmPageUrl('artist', w.ar, w.ar)}
              target="_blank"
              rel="noreferrer"
            >
              Last.fm ↗
            </a>
          </li>
        ))}
      </ol>
      {shown.length < report.ways.length && (
        <button className="more" onClick={() => setAll(true)}>
          Show all {report.ways.length}
        </button>
      )}
    </Group>
  );
}

/* ---------------- name and album artist ---------------- */

function NameSection({ lib, idx, artist, name, songs, keys, report }: { lib: Library; idx: number; artist: string; name: string; songs: AlbumSong[]; keys: Set<string>; report: AlbumReport }) {
  const rules = useApp((s) => s.albumPrefs.rules);
  const [toName, setToName] = useState(name);
  const [toArtist, setToArtist] = useState(artist);
  const [busy, setBusy] = useState(false);
  const n = toName.trim();
  const a = toArtist.trim();
  const same = n === name && a === artist;

  // to join: albums that look like this one under another name, then the artists' other albums
  const others = useMemo(() => {
    const plays = new Int32Array(lib.albums.length);
    for (let i = 0; i < lib.n; i++) if (lib.album[i] >= 0) plays[lib.album[i]]++;
    const artists = new Set([artist, ...songs.map((s) => s.artist)].map((x) => x.toLowerCase()));
    const base = albumBase(name);
    return lib.albums
      .map((al, i) => ({ name: al.name, by: lib.artists[al.artist].name, plays: plays[i], i }))
      .filter((x) => x.i !== idx && x.plays && artists.has(x.by.toLowerCase()))
      .map((x) => ({ ...x, close: albumBase(x.name) === base }))
      .sort((x, y) => Number(y.close) - Number(x.close) || y.plays - x.plays);
  }, [lib, idx, artist, name, songs]);
  const artists = useMemo(() => {
    const plays = new Int32Array(lib.artists.length);
    for (let i = 0; i < lib.n; i++) plays[lib.artist[i]]++;
    const list = [...plays.keys()].filter((i) => plays[i]).sort((x, y) => plays[y] - plays[x]);
    return ['Various Artists', ...list.slice(0, 400).map((i) => lib.artists[i].name)];
  }, [lib]);

  const found = n && a ? findEntity(lib, 'album', n, a) : -1;
  const joins = found >= 0 && found !== idx ? { name: lib.albums[found].name, by: lib.artists[lib.albums[found].artist].name } : null;
  // a rename rule still has the last word on the name typed
  const ruled = n && n !== name ? rulesFor(rules, { artist: songs[0]?.artist ?? artist, track: '', album: n }, '', report.skipKeys[0]).filter((h) => h.field === 'album' && !h.skipped) : [];

  const save = async (to: { name: string; artist: string }) => {
    setBusy(true);
    const st = useApp.getState();
    const p = st.albumPrefs;
    const newKey = albumKey(to.artist, to.name);
    // an album with one song played stays an album under its new name
    const keep = to.name && (songs.length === 1 || p.keep.includes(albumKey(artist, name))) ? [...new Set([...p.keep, newKey])] : p.keep;
    // and a cover you picked goes with it (the old name keeps its own, for undo)
    const pic = getOverride(entityKey('album', name, artist));
    const picKey = entityKey('album', to.name, to.artist);
    if (pic && to.name && !joins && !getOverride(picKey)) await setOverride({ ...pic, key: picKey });
    await st.setAlbumPrefs({ ...p, keep, fixes: albumFixes(p.fixes ?? [], report.names, { artist, name }, to, !!joins) });
    setBusy(false);
    const l = useApp.getState().lib;
    const now = to.name && l ? albumOfKeys(l, keys) : null;
    if (now) location.hash = settingsPath(now.artist, now.name);
  };

  return (
    <Group
      title="Name and artist"
      desc="Count this album under another name or album artist, or join it into another album: every song on it goes along. Only Encore counts it this way, and it syncs to your other devices. Undo any time."
    >
      <form
        className="merge-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!n || !a || same || busy) return;
          void save(joins ? { name: joins.name, artist: joins.by } : { name: n, artist: a });
        }}
      >
        <label className="field-label" htmlFor="album-name">
          Album name
        </label>
        <input id="album-name" className="text-input" list="album-name-options" value={toName} onChange={(e) => setToName(e.target.value)} autoComplete="off" maxLength={300} />
        <datalist id="album-name-options">
          {[...new Set(others.map((o) => o.name))].slice(0, 100).map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        <label className="field-label" htmlFor="album-artist">
          Album artist
        </label>
        <input id="album-artist" className="text-input" list="album-artist-options" value={toArtist} onChange={(e) => setToArtist(e.target.value)} autoComplete="off" maxLength={300} />
        <datalist id="album-artist-options">
          {artists.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        {!!others.length && (
          <>
            <span className="muted small">Or join it into</span>
            <div className="chips" role="list" aria-label="Albums to join">
              {others.slice(0, 8).map((o) => (
                <button
                  type="button"
                  role="listitem"
                  key={o.i}
                  className={`chip ${joins && o.i === found ? 'on' : ''}`}
                  onClick={() => {
                    setToName(o.name);
                    setToArtist(o.by);
                  }}
                >
                  {o.name}
                  {o.by !== artist && <span className="muted"> · {o.by}</span>}
                </button>
              ))}
            </div>
          </>
        )}
        {!same && n && a && (
          <p className="muted small">
            {joins ? `You already have “${joins.name}” by ${joins.by}: these songs join it.` : `Its songs will count under “${n}” by ${a}.`}
            {!!ruled.length && (
              <>
                {' '}
                One of your rules then turns that into <Name s={ruled[ruled.length - 1].to} />: change it in <a href={routePath({ name: 'settings', tab: 'rules' })}>your rules</a>
                {report.rules.some((u) => u.id === ruled[0].id) && ', or skip it for this album under Clean-ups below'}.
              </>
            )}
          </p>
        )}
        <div className="row gap wrap">
          <button className="btn primary" type="submit" disabled={!n || !a || same || busy}>
            {busy ? 'Saving…' : joins ? 'Join them' : 'Count it as this'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => void save({ name: '', artist })}>
            Not an album
          </button>
        </div>
        <p className="muted small">“Not an album” leaves its songs without an album: for a playlist or a folder name that got scrobbled as one.</p>
      </form>
    </Group>
  );
}

/* ---------------- songs ---------------- */

const SONGS_SHOWN = 15;
const songId = (s: { artist: string; title: string }) => `${s.artist}\u0000${s.title}`.toLowerCase();

function SongsSection({ lib, idx, artist, name, songs, report }: { lib: Library; idx: number; artist: string; name: string; songs: AlbumSong[]; report: AlbumReport }) {
  const fixes = useApp((s) => s.albumPrefs.fixes);
  const setPrefs = useApp((s) => s.setAlbumPrefs);
  const undoMerges = useApp((s) => s.undoMerges);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<AlbumSong[]>([]);
  const groups = useMemo(() => new Set((fixes ?? []).map((f) => f.g)), [fixes]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };
  const byOthers = songs.some((s) => s.artist.toLowerCase() !== artist.toLowerCase());
  const shown = all ? songs : songs.slice(0, SONGS_SHOWN);

  // what could go on it: with nothing typed, the artists' songs that have no album
  const rest = useMemo(() => {
    const on = new Set(songs.map(songId));
    const plays = new Int32Array(lib.tracks.length);
    for (let i = 0; i < lib.n; i++) plays[lib.track[i]]++;
    return lib.tracks
      .map((t, i) => ({ artist: lib.artists[t.artist].name, title: t.name, plays: plays[i], album: t.album >= 0 && t.album !== idx ? lib.albums[t.album].name : '' }))
      .filter((s) => s.plays && !on.has(songId(s)))
      .sort((x, y) => y.plays - x.plays);
  }, [lib, idx, songs]);
  const needle = q.trim().toLowerCase();
  const matches = useMemo(() => {
    const own = new Set([artist, ...songs.map((s) => s.artist)].map((x) => x.toLowerCase()));
    const off = new Set(report.away.map(songId)); // (listed above, with their own way back)
    const list = needle ? rest.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(needle)) : rest.filter((s) => !s.album && !off.has(songId(s)) && own.has(s.artist.toLowerCase()));
    // (the artists' own songs first)
    return (needle ? [...list.filter((s) => own.has(s.artist.toLowerCase())), ...list.filter((s) => !own.has(s.artist.toLowerCase()))] : list).slice(0, needle ? 12 : 5);
  }, [rest, needle, artist, songs, report]);
  const isPicked = (s: { artist: string; title: string }) => picked.some((p) => songId(p) === songId(s));
  const list = [...picked, ...matches.filter((s) => !isPicked(s))];

  return (
    <Group title="Songs on it" desc="Take off songs that don’t belong, or add ones scrobbled under another album or none. These are the same settings as on each song’s own page.">
      <ol className="mm-merged album-songs">
        {shown.map((s) => {
          const added = groups.has(songAlbumGroup(s.artist, s.title));
          return (
            <li key={songId(s)}>
              <span className="mm-merged-text">
                <a className="small" href={routePath({ name: 'songSettings', artist: s.artist, title: s.title })}>
                  {s.title}
                </a>
                <span className="muted small">
                  {byOthers && `${s.artist} · `}
                  {plural(s.plays, 'play')}
                  {added && ' · put here by you'}
                </span>
              </span>
              <button
                className="mini-btn"
                disabled={busy}
                aria-label={`${added ? 'Undo' : 'Take off'} ${s.title}`}
                onClick={() =>
                  void run(() => {
                    const p = useApp.getState().albumPrefs;
                    return setPrefs({ ...p, fixes: takeOffAlbum(p.fixes ?? [], s) });
                  })
                }
              >
                {added ? 'Undo' : 'Take off'}
              </button>
            </li>
          );
        })}
      </ol>
      {songs.length > shown.length && (
        <button className="more" onClick={() => setAll(true)}>
          Show all {fmtNum(songs.length)} songs
        </button>
      )}

      {!!report.away.length && (
        <div className="song-cleanup-part album-part">
          <h4 className="song-cleanup-head">Taken off it</h4>
          <ol className="mm-merged">
            {report.away.map((s) => (
              <li key={songId(s)}>
                <span className="mm-merged-text">
                  <a className="small" href={routePath({ name: 'songSettings', artist: s.artist, title: s.title })}>
                    {s.title}
                  </a>
                  <span className="muted small">
                    {plural(s.plays, 'play')} · now {s.to ? `on ${s.to}` : 'under no album'}
                  </span>
                </span>
                <button className="mini-btn" disabled={busy} aria-label={`Put back ${s.title}`} onClick={() => void run(() => undoMerges([songAlbumGroup(s.artist, s.title)]))}>
                  Put back
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}

      <form
        className="merge-form album-part"
        onSubmit={(e) => {
          e.preventDefault();
          if (!picked.length || busy) return;
          void run(async () => {
            const p = useApp.getState().albumPrefs;
            await setPrefs({ ...p, fixes: addToAlbum(p.fixes ?? [], picked, { artist, name }) });
            setPicked([]);
            setQ('');
          });
        }}
      >
        <label className="field-label" htmlFor="album-add">
          Add songs
        </label>
        <input id="album-add" className="text-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your songs" autoComplete="off" maxLength={300} />
        {!!list.length && (
          <div className="merge-suggest" role="group" aria-label="Songs to add">
            {!needle && !!matches.length && <span className="muted small">Songs without an album</span>}
            {list.map((s) => {
              const on = isPicked(s);
              const from = 'album' in s ? (s.album as string) : '';
              return (
                <button type="button" key={songId(s)} aria-pressed={on} className={`merge-match ${on ? 'on' : ''}`} onClick={() => setPicked(on ? picked.filter((p) => songId(p) !== songId(s)) : [...picked, s])}>
                  <span>
                    {on && '✓ '}
                    {s.title} <span className="muted small">{s.artist}</span>
                    {from && <span className="muted small"> · on {from}</span>}
                  </span>
                  <span className="muted small">{plural(s.plays, 'play')}</span>
                </button>
              );
            })}
          </div>
        )}
        {needle && !list.length && <p className="muted small">No other songs match “{q.trim()}”.</p>}
        <button className="btn" type="submit" disabled={!picked.length || busy}>
          {busy ? 'Saving…' : picked.length ? `Add ${plural(picked.length, 'song')}` : 'Add'}
        </button>
      </form>
    </Group>
  );
}

/* ---------------- one song ---------------- */

/** An album with one song that you chose to count as an album: back to a single. */
function KeptSingle({ singleKey }: { singleKey: string }) {
  const prefs = useApp((s) => s.albumPrefs);
  const setPrefs = useApp((s) => s.setAlbumPrefs);
  return (
    <Group title="One song" desc="It only has one song, so Encore would treat it as a single and leave it out of your albums. You’re counting it as an album.">
      <button className="btn" onClick={() => void setPrefs({ ...prefs, keep: prefs.keep.filter((k) => k !== singleKey) })}>
        Treat it as a single
      </button>
    </Group>
  );
}
