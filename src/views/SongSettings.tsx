import { useEffect, useMemo, useState } from 'react';
import { tidiedHistory, useApp } from '../store';
import { entityPath, routePath } from '../router';
import { findEntity, type Library } from '../lib/library';
import { ANY_ALBUM, lastfmLibraryUrl, lastfmPageUrl } from '../lib/mismatches';
import { keysOfPlays, moveSongFixes, songAlbumArtistGroup, songAlbumGroup, songReport, type SongReport } from '../lib/songSettings';
import { EntityImg } from '../render/primitives';
import { Cleanups, Group, day, plural } from './settingsParts';

/** What a song's own settings' merges share (when made, and what Clean up's list calls them). */
const fixBase = (artist: string, title: string) => ({ a: artist.toLowerCase(), t: title.toLowerCase(), at: Date.now(), n: `${title} · ${artist}` });

/** The song's plays in the library: Last.fm's names for each, and the albums they count under now. */
function playsOf(lib: Library, idx: number) {
  const plays: { ar: string; tr: string }[] = [];
  const albums = new Map<number, number>();
  const track = lib.tracks[idx];
  const artist = lib.artists[track.artist].name;
  for (let i = 0; i < lib.n; i++) {
    if (lib.track[i] !== idx) continue;
    const o = lib.orig?.get(i);
    plays.push({ ar: o?.ar ?? artist, tr: o?.tr ?? track.name });
    albums.set(lib.album[i], (albums.get(lib.album[i]) ?? 0) + 1);
  }
  // (a one-song album is hidden from albums, as a single: still named here)
  const single = track.single ? lib.singles.find((x) => x.key === track.single) : undefined;
  return {
    plays,
    albums: [...albums]
      .map(([al, n]) =>
        al >= 0
          ? { name: lib.albums[al].name, by: lib.artists[lib.albums[al].artist].name, plays: n, single: false }
          : { name: single?.name ?? '', by: single?.artist ?? '', plays: n, single: !!single },
      )
      .sort((a, b) => b.plays - a.plays),
  };
}

/** The song whose settings were open last (how Last.fm has it): followed when a change renames it. */
let lastSong: Set<string> | null = null;

/** Where these plays (by their Last.fm names) are counted now: the song with most of them. */
function songOfKeys(lib: Library, keys: Set<string>): number {
  const count = new Map<number, number>();
  for (let i = 0; i < lib.n; i++) {
    const o = lib.orig?.get(i);
    const t = lib.tracks[lib.track[i]];
    const k = `${(o?.ar ?? lib.artists[lib.artist[i]].name).toLowerCase()}\u0000${(o?.tr ?? t.name).toLowerCase()}`;
    if (keys.has(k)) count.set(lib.track[i], (count.get(lib.track[i]) ?? 0) + 1);
  }
  let best = -1;
  let most = 0;
  for (const [t, n] of count) if (n > most) [best, most] = [t, n];
  return best;
}

/**
 * One song's settings, opened from its page: how Last.fm has it, which album and album artist it
 * counts under, counting it as another artist or title, and every clean-up that changes it (merges
 * can be undone, and a rule can leave just this song alone).
 */
export function SongSettings({ artist, title }: { artist: string; title: string }) {
  const lib = useApp((s) => s.lib);
  const rules = useApp((s) => s.albumPrefs.rules);
  const fixes = useApp((s) => s.albumPrefs.fixes);
  const idx = lib ? findEntity(lib, 'track', title, artist) : -1;
  const song = useMemo(() => (lib && idx >= 0 ? playsOf(lib, idx) : null), [lib, idx]);
  const [report, setReport] = useState<SongReport | null>(null);
  // renamed by a change made here (a move undone, a rule skipped): follow it to its new name
  useEffect(() => {
    if (song) lastSong = keysOfPlays(song.plays);
    if (!lib || idx >= 0 || !lastSong) return;
    const t = songOfKeys(lib, lastSong);
    if (t >= 0) location.replace(routePath({ name: 'songSettings', artist: lib.artists[lib.tracks[t].artist].name, title: lib.tracks[t].name }));
  }, [lib, idx, song]);

  // what changes it: worked out from the history as Last.fm has it (again whenever the library is rebuilt)
  useEffect(() => {
    if (!song) return;
    let live = true;
    void tidiedHistory().then((rows) => live && setReport(songReport(rows, keysOfPlays(song.plays), rules, fixes)));
    return () => {
      live = false;
    };
  }, [song, rules, fixes]);

  if (!lib) return null;
  if (idx < 0 || !song)
    return (
      <div className="page">
        <p className="empty">“{title}” by {artist} isn’t in your history under that name any more.</p>
        <a className="more" href={routePath({ name: 'top', kind: 'track' })}>
          Back to Songs
        </a>
      </div>
    );

  const track = lib.tracks[idx];
  const name = track.name;
  const by = lib.artists[track.artist].name;
  const onAlbum = song.albums.find((a) => a.name && !a.single);
  const albumHref = onAlbum && routePath({ name: 'albumSettings', artist: onAlbum.by, title: onAlbum.name });
  return (
    <div className="page song-settings">
      <a className="back" href={entityPath('track', name, by)}>
        ← {name}
      </a>
      <div className="page-head song-settings-head">
        <EntityImg kind="track" name={name} artist={by} size={64} />
        <div>
          <div className="eyebrow">Song settings</div>
          <h1 className="page-title">{name}</h1>
          <div className="muted">
            {by} · {plural(song.plays.length, 'play')}
          </div>
        </div>
      </div>
      {!report ? (
        <p className="muted small">Looking through your history…</p>
      ) : (
        <>
          <OnLastfm report={report} />
          <AlbumSection lib={lib} artist={by} title={name} albums={song.albums} report={report} albumHref={albumHref} />
          <MoveSection lib={lib} artist={by} title={name} report={report} />
          <Cleanups
            of="song"
            name={name}
            tidy={report.ways.flatMap((w) => w.tidy)}
            uses={report.rules}
            merges={report.merges}
            rules={rules ?? []}
            skipKeys={report.keys}
            albumSettings={albumHref}
          />
        </>
      )}
    </div>
  );
}

/* ---------------- how Last.fm has it ---------------- */

function OnLastfm({ report }: { report: SongReport }) {
  const username = useApp((s) => s.username);
  const demo = useApp((s) => s.demo);
  const user = demo ? '' : username;
  return (
    <Group title="How Last.fm has it" desc="Every artist, title and album this song is scrobbled under. Encore never changes these: everything below only changes how Encore counts them.">
      <ol className="song-ways">
        {report.ways.map((w) => (
          <li key={`${w.ar}\u0000${w.tr}\u0000${w.al}`}>
            <span className="song-way-text">
              <span>
                <b>{w.tr}</b> <span className="muted">by</span> {w.ar}
              </span>
              <span className="muted small">
                {w.al ? <>on {w.al}</> : <i>no album</i>} · {plural(w.plays, 'play')} · last {day(w.last)}
              </span>
            </span>
            <a className="mini-btn" href={user ? lastfmLibraryUrl(user, w.ar, undefined, w.tr) : lastfmPageUrl('track', w.tr, w.ar)} target="_blank" rel="noreferrer">
              Last.fm ↗
            </a>
          </li>
        ))}
      </ol>
    </Group>
  );
}

/* ---------------- album ---------------- */

function AlbumSection({ lib, artist, title, albums, report, albumHref }: { lib: Library; artist: string; title: string; albums: { name: string; by: string; plays: number; single: boolean }[]; report: SongReport; albumHref?: string }) {
  const fixes = useApp((s) => s.albumPrefs.fixes);
  const setFixGroup = useApp((s) => s.setFixGroup);
  const g = songAlbumGroup(artist, title);
  const ga = songAlbumArtistGroup(artist, title);
  const own = fixes?.find((f) => f.g === g);
  const credit = fixes?.find((f) => f.g === ga);
  const [text, setText] = useState(own?.to ?? '');
  const [who, setWho] = useState(credit?.to ?? '');
  const [busy, setBusy] = useState(false);

  // to pick from: the albums it's scrobbled on, then the artist's other albums (most played first)
  const options = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const add = (s: string) => {
      const k = s.toLowerCase();
      if (s && !seen.has(k)) {
        seen.add(k);
        out.push(s);
      }
    };
    albums.forEach((a) => add(a.name));
    report.ways.forEach((w) => add(w.al));
    const ai = lib.keys.artist.get(artist.toLowerCase());
    if (ai !== undefined) {
      const plays = new Map<number, number>();
      for (let i = 0; i < lib.n; i++) if (lib.artist[i] === ai && lib.album[i] >= 0) plays.set(lib.album[i], (plays.get(lib.album[i]) ?? 0) + 1);
      [...plays].sort((a, b) => b[1] - a[1]).slice(0, 30).forEach(([al]) => add(lib.albums[al].name));
    }
    return out;
  }, [lib, artist, albums, report]);

  const saveAlbum = async (to: string | null) => {
    setBusy(true);
    await setFixGroup(g, to === null ? [] : [{ ...fixBase(artist, title), k: 'song-album', from: ANY_ALBUM, fn: 'Every album it’s on', to, g }]);
    setBusy(false);
  };
  const saveCredit = async (to: string | null) => {
    setBusy(true);
    await setFixGroup(ga, to === null ? [] : [{ ...fixBase(artist, title), k: 'album-artist', from: '', fn: 'Album credit', to, g: ga }]);
    setBusy(false);
  };
  const typed = text.trim();
  const typedWho = who.trim();

  return (
    <Group title="Album" desc="Which album this song counts under, and who that album is credited to. Only Encore counts it this way; Last.fm is unchanged. Syncs to your other devices.">
      <div className="song-now small">
        Counts under{' '}
        {albums.map((a, i) => (
          <span key={i}>
            {i > 0 && ', '}
            {a.name && !a.single ? (
              <a href={entityPath('album', a.name, a.by)}>
                <b>{a.name}</b>
              </a>
            ) : a.name ? (
              <b>{a.name}</b>
            ) : (
              <i>no album</i>
            )}
            {a.name && a.by.toLowerCase() !== artist.toLowerCase() && <span className="muted"> by {a.by}</span>}
            {a.single && <span className="muted"> (a single, so it’s left out of your albums)</span>}
            {albums.length > 1 && <span className="muted"> ({plural(a.plays, 'play')})</span>}
          </span>
        ))}
        {own ? <span className="muted"> · set here</span> : <span className="muted"> · as scrobbled</span>}
        {albumHref && (
          <>
            {' '}
            · <a href={albumHref}>Album settings</a>
          </>
        )}
      </div>
      <form
        className="merge-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed && typed !== own?.to) void saveAlbum(typed);
        }}
      >
        <label className="field-label" htmlFor="song-album">
          Count it under
        </label>
        <input id="song-album" className="text-input" list="song-album-options" value={text} onChange={(e) => setText(e.target.value)} placeholder="Album name" autoComplete="off" maxLength={300} />
        <datalist id="song-album-options">
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        {!!options.length && (
          <div className="chips" role="list" aria-label="Albums to pick from">
            {options.slice(0, 8).map((o) => (
              <button type="button" role="listitem" key={o} className={`chip ${o.toLowerCase() === typed.toLowerCase() ? 'on' : ''}`} onClick={() => setText(o)}>
                {o}
              </button>
            ))}
          </div>
        )}
        <div className="row gap wrap">
          <button className="btn primary" type="submit" disabled={busy || !typed || typed === own?.to}>
            Use this album
          </button>
          <button type="button" className="btn" disabled={busy || (own?.to === '' && !!own)} onClick={() => void saveAlbum('')}>
            No album
          </button>
          {own && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setText('');
                void saveAlbum(null);
              }}
            >
              Back to as scrobbled
            </button>
          )}
        </div>
      </form>
      <form
        className="merge-form song-credit"
        onSubmit={(e) => {
          e.preventDefault();
          if (typedWho && typedWho !== credit?.to) void saveCredit(typedWho);
        }}
      >
        <label className="field-label" htmlFor="song-album-artist">
          Album credited to
        </label>
        <input
          id="song-album-artist"
          className="text-input"
          list="song-artist-options"
          value={who}
          onChange={(e) => setWho(e.target.value)}
          placeholder={`As usual (${albums[0]?.by || artist})`}
          autoComplete="off"
          maxLength={300}
        />
        <p className="muted small">For a song that sits on someone else’s album: a compilation, a DJ tape, a feature on another artist’s album.</p>
        <div className="row gap wrap">
          <button className="btn" type="submit" disabled={busy || !typedWho || typedWho === credit?.to}>
            Credit the album to {typedWho ? `“${typedWho}”` : '…'}
          </button>
          {credit && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setWho('');
                void saveCredit(null);
              }}
            >
              As usual
            </button>
          )}
        </div>
      </form>
    </Group>
  );
}

/* ---------------- artist and title ---------------- */

function MoveSection({ lib, artist, title, report }: { lib: Library; artist: string; title: string; report: SongReport }) {
  const [toArtist, setToArtist] = useState(artist);
  const [toTitle, setToTitle] = useState(title);
  const [busy, setBusy] = useState(false);
  const a = toArtist.trim();
  const t = toTitle.trim();
  const same = a === artist && t === title;
  const artists = useMemo(() => {
    const plays = new Int32Array(lib.artists.length);
    for (let i = 0; i < lib.n; i++) plays[lib.artist[i]]++;
    return lib.artists
      .map((x, i) => ({ name: x.name, plays: plays[i] }))
      .filter((x) => x.plays)
      .sort((x, y) => y.plays - x.plays)
      .slice(0, 400)
      .map((x) => x.name);
  }, [lib]);
  const existing = a && t ? findEntity(lib, 'track', t, a) : -1;
  return (
    <Group
      title="Artist and title"
      desc="Count this song as another artist or title: for a scrobbler that sends the wrong artist, or a leak under a placeholder name. Only Encore counts it this way, and it syncs to your other devices. Undo any time."
    >
      <form
        className="merge-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!a || !t || same || busy) return;
          setBusy(true);
          const st = useApp.getState();
          const p = st.albumPrefs;
          await st.setAlbumPrefs({ ...p, fixes: moveSongFixes(p.fixes ?? [], report, { artist, title }, { artist: a, title: t }) });
          // where it landed (its own spelling, if it joined a song you already have)
          const l = useApp.getState().lib;
          const i = l ? findEntity(l, 'track', t, a) : -1;
          location.hash = i >= 0 && l ? routePath({ name: 'songSettings', artist: l.artists[l.tracks[i].artist].name, title: l.tracks[i].name }) : routePath({ name: 'songSettings', artist: a, title: t });
        }}
      >
        <label className="field-label" htmlFor="song-artist">
          Artist
        </label>
        <input id="song-artist" className="text-input" list="song-artist-options" value={toArtist} onChange={(e) => setToArtist(e.target.value)} autoComplete="off" maxLength={300} />
        <datalist id="song-artist-options">
          {artists.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <label className="field-label" htmlFor="song-title">
          Title
        </label>
        <input id="song-title" className="text-input" value={toTitle} onChange={(e) => setToTitle(e.target.value)} autoComplete="off" maxLength={300} />
        {!same && a && t && (
          <p className="muted small">
            {existing >= 0 && existing !== findEntity(lib, 'track', title, artist)
              ? `You already have “${lib.tracks[existing].name}” by ${lib.artists[lib.tracks[existing].artist].name}: these plays join it.`
              : `Its plays will count as “${t}” by ${a}.`}
          </p>
        )}
        <button className="btn primary" type="submit" disabled={!a || !t || same || busy}>
          {busy ? 'Moving…' : 'Count it as this'}
        </button>
      </form>
    </Group>
  );
}
