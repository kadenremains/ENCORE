import './browser-shims';
import { deflateRawSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import { FakeServer } from './fakeServer';
import { play } from './helpers';
import { readSpotify, type Stream } from '../../src/lib/spotify/read';
import { matchSpotify, plainTitle, toImport } from '../../src/lib/spotify/match';
import { parseImport, pushImports, removeSpotify, saveSpotify, spotifySummary, storedImports, withImports, withoutBarelyPlayed } from '../../src/lib/imports';
import { loadDataKey, seal, type DataKey } from '../../src/lib/crypto';
import { db, setMeta } from '../../src/lib/db';
import { applyRemotePrefs, getPrefs, setPrefs } from '../../src/lib/prefs';
import { session, useCloud } from '../../src/lib/sync/state';
import { syncNow } from '../../src/lib/sync/sync';

const T0 = 1_700_000_000;
const row = (start: number, sec: number, tr: string, extra: Record<string, unknown> = {}) => ({
  ts: new Date((start + sec) * 1000).toISOString().replace('.000Z', 'Z'),
  ms_played: sec * 1000,
  ip_addr: '203.0.113.7',
  master_metadata_track_name: tr,
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: `spotify:track:${tr}`,
  reason_end: 'trackdone',
  offline_timestamp: start,
  incognito_mode: false,
  ...extra,
});

/** A zip as Spotify makes them. */
function zip(files: Record<string, string>, store = false) {
  const parts: Uint8Array[] = [];
  const dir: Uint8Array[] = [];
  let at = 0;
  const bytes = (n: number, set: (v: DataView) => void) => {
    const b = new Uint8Array(n);
    set(new DataView(b.buffer));
    return b;
  };
  for (const [name, text] of Object.entries(files)) {
    const n = new TextEncoder().encode(name);
    const raw = new TextEncoder().encode(text);
    const data = store ? raw : new Uint8Array(deflateRawSync(raw));
    const head = bytes(30, (v) => {
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(26, n.length, true);
      v.setUint16(28, 4, true); // extra bytes only the local header has
    });
    const at0 = at;
    parts.push(head, n, new Uint8Array(4), data);
    at += 34 + n.length + data.length;
    dir.push(
      bytes(46, (v) => {
        v.setUint32(0, 0x02014b50, true);
        v.setUint16(10, store ? 0 : 8, true);
        v.setUint32(20, data.length, true);
        v.setUint32(24, raw.length, true);
        v.setUint16(28, n.length, true);
        v.setUint32(42, at0, true);
      }),
      n,
    );
  }
  const size = dir.reduce((s, d) => s + d.length, 0);
  const end = bytes(22, (v) => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(10, Object.keys(files).length, true);
    v.setUint32(12, size, true);
    v.setUint32(16, at, true);
  });
  return new File([...parts, ...dir, end] as BlobPart[], 'my_spotify_data.zip');
}
const DIR = 'Spotify Extended Streaming History/';

describe('reading a Spotify export', () => {
  it('unpacks the zip, drops repeats, podcasts and everything private', async () => {
    const a = row(T0, 200, 'One');
    for (const store of [false, true]) {
      const out = await readSpotify([zip({ [`${DIR}Streaming_History_Audio_2023.json`]: JSON.stringify([a, a, row(T0 + 500, 60, 'x', { master_metadata_track_name: null })]), [`${DIR}Streaming_History_Video_2023.json`]: JSON.stringify([row(T0 - 900, 100, 'Zero')]), [`${DIR}ReadMeFirst.pdf`]: 'x' }, store)]);
      expect(out.map((s) => s.tr)).toEqual(['Zero', 'One']);
      expect(out[1]).toEqual({ start: T0, end: T0 + 200, ms: 200_000, uri: 'spotify:track:One', tr: 'One', ar: 'Artist', al: 'Album', done: true, priv: false });
      expect(JSON.stringify(out)).not.toContain('203.0.113.7');
    }
  });

  it('uses the real start of a paused song, in seconds or milliseconds', async () => {
    const file = (r: unknown) => new File([JSON.stringify([r])], 'Streaming_History_Audio_2023.json');
    const paused = { ...row(T0, 700, 'Paused'), ms_played: 100_000 };
    expect((await readSpotify([file(paused)]))[0].start).toBe(T0);
    expect((await readSpotify([file({ ...paused, offline_timestamp: T0 * 1000 })]))[0].start).toBe(T0);
    expect((await readSpotify([file({ ...paused, offline_timestamp: null })]))[0].start).toBe(T0 + 600);
  });

  it('says what is wrong with other files', async () => {
    await expect(readSpotify([zip({ 'StreamingHistory_music_0.json': '[]' })])).rejects.toThrow('short export');
    await expect(readSpotify([zip({ 'photo.json': '[]' })])).rejects.toThrow('No Spotify streaming history');
    await expect(readSpotify([new File(['nope'], 'a.zip')])).rejects.toThrow('couldn’t be read');
    await expect(readSpotify([new File(['[{'], 'Streaming_History_Audio_1.json')])).rejects.toThrow('damaged');
  });
});

const st = (start: number, sec: number, tr: string, extra: Partial<Stream> = {}): Stream => ({ start, end: start + sec, ms: sec * 1000, uri: tr, tr, ar: 'Artist', al: 'Album', done: false, priv: false, ...extra });
const full = (start: number, tr: string, extra: Partial<Stream> = {}) => st(start, 200, tr, { done: true, ...extra });

describe('matching it with Last.fm', () => {
  const scrobbles = [play(T0, 'artist', 'One (feat. X)', 'Album (Deluxe)'), play(T0 + 1000, 'artist', 'Two', 'Album'), play(T0 + 5000, 'artist', 'Last', 'Album')];

  it('adds plays from before the first scrobble, spelled as Last.fm spells them', () => {
    const m = matchSpotify([full(T0 - 9000, 'One'), st(T0 - 8000, 40, 'One'), full(T0 - 7000, 'New'), full(T0, 'One'), full(T0 + 1000, 'Two')], scrobbles);
    expect(m.before).toEqual([
      { ts: T0 - 9000, ar: 'artist', tr: 'One (feat. X)', al: 'Album (Deluxe)' },
      { ts: T0 - 7000, ar: 'Artist', tr: 'New', al: 'Album', aa: 'Artist' },
    ]);
    expect(m.missed).toEqual([]);
    expect(m.paired).toBe(2);
  });

  it('finds plays Last.fm missed, not private ones, retitled ones, or ones newer than the download', () => {
    const m = matchSpotify([full(T0, 'One'), full(T0 + 1005, 'Another title of Two'), full(T0 + 2000, 'Missed'), full(T0 + 3000, 'Secret', { priv: true }), full(T0 + 9000, 'Too new')], scrobbles);
    expect(m.missed.map((r) => r.tr)).toEqual(['Missed']);
  });

  it('a song started over counts once, a replay counts again', () => {
    // started, skipped back 40 s in, then heard: one scrobble, at the first start
    const again = matchSpotify([st(T0 + 1000, 40, 'Two'), st(T0 + 1040, 2, 'One'), full(T0 + 1045, 'Two')], scrobbles);
    expect(again.missed).toEqual([]);
    expect(again.half).toEqual([]);
    const replay = matchSpotify([full(T0 + 1000, 'Two'), full(T0 + 1200, 'Two')], scrobbles);
    expect(replay.missed.map((r) => r.ts)).toEqual([T0 + 1200]);
  });

  it('lists scrobbles that were barely played, not ones heard in pieces', () => {
    const known = full(T0 - 9000, 'Two');
    expect(matchSpotify([known, st(T0 + 1000, 50, 'Two')], scrobbles).half.map((r) => r.tr)).toEqual(['Two']);
    expect(matchSpotify([known, st(T0 + 1000, 50, 'Two'), st(T0 + 1100, 70, 'Two')], scrobbles).half).toEqual([]);
    // length unknown and over 30 s: can't say
    expect(matchSpotify([st(T0 + 1000, 50, 'Two')], scrobbles).half).toEqual([]);
  });

  it('works without any scrobbles, and on titles with no letters', () => {
    const m = matchSpotify([full(T0, 'One')], []);
    expect(m.before).toHaveLength(1);
    expect(parseImport(JSON.stringify(toImport(m))).first).toBeUndefined();
    expect(plainTitle('***')).toBe('***');
    expect(plainTitle('夜に駆ける')).toBe('夜に駆ける');
  });
});

describe('a Spotify import in the stats and on the account', () => {
  const history = [play(T0, 'A', 'One'), play(T0 + 1000, 'A', 'Two'), play(T0 + 5000, 'A', 'Last')];
  const file = () => toImport(matchSpotify([full(T0 - 9000, 'Two'), full(T0, 'One'), st(T0 + 1000, 20, 'Two'), full(T0 + 2000, 'Missed')], history));
  let server: FakeServer;
  let dk: DataKey;
  beforeEach(async () => {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    dk = await loadDataKey(raw);
    server = new FakeServer(raw);
    vi.stubGlobal('fetch', server.fetch);
    localStorage.clear();
    applyRemotePrefs({});
    await db.meta.clear();
    session.dataKey = dk;
    session.hooks = null;
    useCloud.setState({ token: 't'.repeat(64), user: 'me', privacy: 'ready', error: null, status: 'idle' });
    await setMeta('syncedUser', 'Me');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('counts what Settings says', async () => {
    await saveSpotify(file());
    expect(await spotifySummary()).toEqual({ before: 1, missed: 1, half: 1, pending: true });
    const count = async (p: object) => {
      applyRemotePrefs(p);
      const { rows, leftOut } = await withImports(history);
      return [rows.length, rows.filter((r) => r.src === 'spotify').length, leftOut];
    };
    expect(await count({})).toEqual([5, 2, 0]);
    expect(await count({ spotifyMissed: false })).toEqual([4, 1, 0]);
    expect(await count({ spotifyBefore: false, spotifyMissed: false })).toEqual([3, 0, 0]);
    expect(await count({ spotifySkipHalf: true })).toEqual([4, 2, 1]);
  });

  it('leaves out the right one of two scrobbles in the same second, renamed or not', () => {
    const imp = file();
    const kept = (rows: typeof history) => withoutBarelyPlayed(rows, imp).map((r) => r.tr);
    expect(kept([history[0], play(T0 + 1000, 'A', 'Other'), history[1]])).toEqual(['One', 'Other']);
    expect(kept([play(T0 + 1000, 'A', 'Two (renamed)')])).toEqual([]);
  });

  it('goes to the account encrypted, reaches another device, and is removed everywhere', async () => {
    await saveSpotify(file());
    await syncNow();
    expect(server.imports.get('spotify')!.data.startsWith('e1:')).toBe(true);
    expect((await spotifySummary())!.pending).toBe(false);
    const mine = (await storedImports())[0];
    // another device
    await db.meta.clear();
    await setMeta('syncedUser', 'me');
    await syncNow();
    expect((await storedImports())[0]).toEqual({ ...mine, pending: undefined });
    await removeSpotify((path, body) => server.fetch(`https://x${path}`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json()));
    await syncNow();
    expect(server.imports.size).toBe(0);
    expect(await spotifySummary()).toBeNull();
  });

  it('stays on this device when the server can’t take it, or it belongs to someone else’s history', async () => {
    server.oldImports = true;
    await saveSpotify(file());
    await syncNow();
    expect(useCloud.getState().error).toBeNull();
    expect((await spotifySummary())!.pending).toBe(true);
    server.oldImports = false;
    await setMeta('syncedUser', 'somebody');
    await syncNow();
    expect(server.imports.size).toBe(0);
  });

  it('starts with the choices it was set up with, once', async () => {
    const put = async () => server.imports.set('spotify', { rev: 7, data: await seal(JSON.stringify({ ...file(), choose: { before: true, missed: false, skipHalf: true } }), dk) });
    await put();
    await syncNow();
    expect(getPrefs()).toMatchObject({ spotifyBefore: true, spotifyMissed: false, spotifySkipHalf: true, spotifySet: 7 });
    // changed since: another download of the same import (a new device) leaves that alone
    setPrefs({ spotifySkipHalf: false });
    await db.meta.delete('import:spotify');
    await syncNow();
    expect(await spotifySummary()).not.toBeNull();
    expect(getPrefs().spotifySkipHalf).toBe(false);
  });

  it('goes up again when the account started over with a new key', async () => {
    await saveSpotify(file());
    await syncNow();
    server.imports.clear();
    const other = await loadDataKey(crypto.getRandomValues(new Uint8Array(32)));
    await pushImports((path, body) => server.fetch(`https://x${path}`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json()), other);
    expect(server.imports.size).toBe(1);
  });
});
