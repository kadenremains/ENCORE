import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../store';
import { Toggle } from '../../ui/controls';
import { fmtNum } from '../../render/primitives';
import { formatDate } from '../../lib/fmt';
import { type Prefs, setPrefs, usePrefs } from '../../lib/prefs';
import { removeSpotify, saveSpotify, spotifySummary } from '../../lib/imports';
import { getMeta } from '../../lib/db';
import { scrobbleStore } from '../../lib/scrobbleStore';
import { api } from '../../lib/sync/api';
import { syncNow, useCloud } from '../../lib/cloud';
import type { SpotifyMatch } from '../../lib/spotify/match';
import type { StoredScrobble } from '../../lib/types';
import { ActionButton, Group, Row } from './parts';

/* Settings → Data: a Spotify export next to the Last.fm history. Read on this device; what counts is picked here. */

type Choice = Pick<Prefs, 'spotifyBefore' | 'spotifyMissed' | 'spotifySkipHalf'>;
const day = (ts: number) => formatDate(new Date(ts * 1000), { month: 'short', day: 'numeric', year: 'numeric' });

export function SpotifyGroup() {
  const libVersion = useApp((s) => s.lib?.version);
  const syncing = useApp((s) => !!s.sync && s.sync.phase !== 'done' && s.sync.phase !== 'error');
  const reloadLibrary = useApp((s) => s.reloadLibrary);
  const token = useCloud((s) => s.token);
  const prefs = usePrefs();
  const [have, setHave] = useState<Awaited<ReturnType<typeof spotifySummary>>>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [found, setFound] = useState<SpotifyMatch | null>(null);
  const [choice, setChoice] = useState<Choice>({ spotifyBefore: true, spotifyMissed: true, spotifySkipHalf: false });
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastSync = useCloud((s) => s.lastSync);
  useEffect(() => {
    let live = true;
    void spotifySummary().then((s) => live && setHave(s));
    return () => {
      live = false;
    };
  }, [libVersion, lastSync]);

  const read = async (files: File[]) => {
    setError('');
    setFound(null);
    setReading('Opening…');
    try {
      // half a Last.fm history would make everything it lacks look missed
      if (await getMeta('syncPending')) throw new Error('Your Last.fm history hasn’t finished downloading. Sync first, then try again.');
      const [{ readSpotify }, { matchSpotify }] = await Promise.all([import('../../lib/spotify/read'), import('../../lib/spotify/match')]);
      const streams = await readSpotify(files, (done, total) => setReading(done < total ? `Reading file ${done + 1} of ${total}…` : 'Comparing with Last.fm…'));
      await new Promise((r) => setTimeout(r, 30)); // show that last line before the busy part
      setFound(matchSpotify(streams, await scrobbleStore.all()));
      setChoice({ spotifyBefore: prefs.spotifyBefore, spotifyMissed: prefs.spotifyMissed, spotifySkipHalf: prefs.spotifySkipHalf });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(null);
    }
  };

  const save = async () => {
    if (!found) return;
    setSaving(true);
    setError('');
    try {
      const { toImport } = await import('../../lib/spotify/match');
      setPrefs(choice);
      await saveSpotify(toImport(found));
      setFound(null);
      if (token) void syncNow();
    } catch (e) {
      setError(`Couldn't save it: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const pick = (label: string) => (
    <button className="btn" disabled={!!reading || syncing} onClick={() => fileRef.current?.click()}>
      {reading ?? (syncing ? 'Waiting for Last.fm…' : label)}
    </button>
  );

  return (
    <Group
      title="Spotify history"
      desc={
        <>
          Fill in what Last.fm doesn’t have from your Spotify export. Ask for “Extended streaming history” on{' '}
          <a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noreferrer">
            Spotify’s privacy page
          </a>
          ; they email it, sometimes weeks later. The file is read on this device and never uploaded: only the plays you add are kept, encrypted. Last.fm itself doesn’t change.
        </>
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept=".zip,application/zip,.json,application/json"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void read(files);
        }}
      />
      {found ? (
        <>
          <p className="muted small">
            {fmtNum(found.streams)} streams read, and {fmtNum(found.paired)} of your scrobbles found among them. A play counts the way Last.fm counts it: half the song, or 4 minutes. Nothing is added until you press Add.
          </p>
          <Choices counts={{ before: found.before.length, missed: found.missed.length, half: found.half.length }} first={found.first} value={choice} onChange={(c) => setChoice({ ...choice, ...c })} lists={found} />
          <div className="row gap wrap">
            <button className="btn primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Adding…' : 'Add to Encore'}
            </button>
            <button className="btn" disabled={saving} onClick={() => setFound(null)}>
              Cancel
            </button>
          </div>
        </>
      ) : have ? (
        <>
          <Choices
            counts={have}
            value={prefs}
            onChange={(c) => {
              setPrefs(c);
              void reloadLibrary();
            }}
          />
          {token && have.pending && <p className="muted small">Not on your account yet: it goes up with the next sync.</p>}
          {!token && <p className="muted small">Only on this device. Sign in to have it on your others too.</p>}
          <div className="row gap wrap">
            {pick('Use a newer export')}
            <ActionButton danger confirmText="Remove everything that came from Spotify? Your Last.fm history isn't touched." run={() => removeSpotify(token ? (path, body) => api(token, path, body) : undefined)}>
              Remove
            </ActionButton>
          </div>
        </>
      ) : (
        <Row label="Add your Spotify history" hint="Pick the zip as it came, or the .json files from it.">
          {pick('Choose file…')}
        </Row>
      )}
      {error && <p className="error small">{error}</p>}
    </Group>
  );
}

function Choices({ counts, first, value, onChange, lists }: { counts: { before: number; missed: number; half: number }; first?: number; value: Choice; onChange: (c: Partial<Choice>) => void; lists?: SpotifyMatch }) {
  const plays = (n: number) => `${fmtNum(n)} ${n === 1 ? 'play' : 'plays'}`;
  return (
    <>
      <Row label="From before your first scrobble" hint={`${plays(counts.before)}${first && Number.isFinite(first) ? `, up to ${day(first)}` : ''}.`}>
        <Toggle value={value.spotifyBefore} onChange={(v) => onChange({ spotifyBefore: v })} label="" />
      </Row>
      <Row label="Missed by Last.fm since then" hint={`${plays(counts.missed)} on Spotify with no scrobble.`}>
        <Toggle value={value.spotifyMissed} onChange={(v) => onChange({ spotifyMissed: v })} label="" />
      </Row>
      {lists && <Plays rows={lists.missed} />}
      <Row label="Leave out scrobbles played less than half" hint={`${fmtNum(counts.half)} ${counts.half === 1 ? 'scrobble' : 'scrobbles'} cut short, going by Spotify. They stay on Last.fm; Encore just doesn’t count them.`}>
        <Toggle value={value.spotifySkipHalf} onChange={(v) => onChange({ spotifySkipHalf: v })} label="" />
      </Row>
      {lists && <Plays rows={lists.half} />}
    </>
  );
}

const SHOWN = 200;
function Plays({ rows }: { rows: StoredScrobble[] }) {
  if (!rows.length) return null;
  return (
    <details className="spotify-list small">
      <summary className="muted">See them</summary>
      <ul>
        {rows
          .slice(-SHOWN)
          .reverse()
          .map((r, i) => (
            <li key={i}>
              <span>
                {r.tr} <span className="muted">· {r.ar}</span>
              </span>
              <span className="muted">{day(r.ts)}</span>
            </li>
          ))}
      </ul>
      {rows.length > SHOWN && <p className="muted">The newest {SHOWN} of {fmtNum(rows.length)}.</p>}
    </details>
  );
}
