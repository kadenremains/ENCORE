import './browser-shims';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from './fakeServer';
import { loadDataKey, open, seal, sealPicture, type DataKey } from '../../src/lib/crypto';
import { db } from '../../src/lib/db';
import { projectsDb } from '../../src/lib/picStore';
import { markDeleted } from '../../src/lib/changes';
import { newProject, type Project } from '../../src/editor/model';
import { session, useCloud, K } from '../../src/lib/sync/state';
import { syncNow, splitBatches } from '../../src/lib/sync/sync';
import { liftPictures } from '../../src/lib/sync/pictures';

// a tiny real PNG (1x1), as a wrapped would hold an uploaded picture
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PICTURE = `data:image/png;base64,${PNG}`;

let server: FakeServer;
let dk: DataKey;
const changed: { id: string; p: Project | null }[] = [];
const appliedSettings: unknown[] = [];

/** A wrapped with a picture in it. */
function wrapped(id: string, name: string, updated: number): Project {
  const p = newProject();
  return { ...p, id, name, updated, slides: [{ ...p.slides[0], blocks: [{ ...p.slides[0].blocks[0], src: PICTURE } as never, ...p.slides[0].blocks.slice(1)] }] };
}

/** What another device with the same account would have put on the server. */
async function fromOtherDevice(p: Project) {
  const pics = new Map<string, { mime: string; bytes: Uint8Array<ArrayBuffer> }>();
  const lifted = await liftPictures(JSON.stringify(p), dk, pics);
  for (const [id, pic] of pics) server.blobs.set(id, await sealPicture(pic.mime, pic.bytes, dk));
  server.putProject(p.id, await seal(lifted.text, dk), p.updated, lifted.refs);
}

beforeEach(async () => {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  dk = await loadDataKey(raw);
  server = new FakeServer(raw);
  vi.stubGlobal('fetch', server.fetch);
  localStorage.clear();
  await Promise.all([db.projects.clear(), db.overrides.clear(), db.pics.clear()]);
  changed.length = 0;
  appliedSettings.length = 0;
  session.dataKey = dk;
  session.hooks = { getSettings: () => ({ theme: 'dark' }), applySettings: (s) => appliedSettings.push(s), onProjectChanged: (p, id) => changed.push({ id, p }) };
  useCloud.setState({ token: 't'.repeat(64), user: 'me', privacy: 'ready', error: null, status: 'idle' });
});
afterEach(() => vi.unstubAllGlobals());

describe('sync', () => {
  it('uploads a new wrapped encrypted, with its picture sent once on its own', async () => {
    await projectsDb.put(wrapped('w1', 'My 2026 wrapped', 100));
    await syncNow();
    expect(useCloud.getState().error).toBeNull();
    const row = server.projects.get('w1')!;
    expect(row.data!.startsWith('e1:')).toBe(true);
    expect(row.data).not.toContain('My 2026 wrapped');
    expect(row.data).not.toContain(PNG.slice(0, 20));
    expect(row.refs).toHaveLength(1);
    expect(server.blobs.size).toBe(1);
    expect(new TextDecoder('latin1').decode(server.blobs.values().next().value)).not.toContain('PNG');
    // and it opens again with the account's key
    expect(JSON.parse(await open(row.data!, dk)).name).toBe('My 2026 wrapped');
  });

  it("doesn't send anything again when nothing changed", async () => {
    await projectsDb.put(wrapped('w1', 'A', 100));
    await syncNow();
    await syncNow();
    expect(server.syncs.at(-1)!.projects ?? []).toHaveLength(0);
  });

  it('downloads a wrapped from another device, with its picture put back', async () => {
    await fromOtherDevice(wrapped('w2', 'From my phone', 500));
    await syncNow();
    const got = await projectsDb.get('w2');
    expect(got?.name).toBe('From my phone');
    expect(JSON.stringify(got)).toContain(PICTURE);
    expect(changed.map((c) => c.id)).toContain('w2');
  });

  it('keeps the newer version on both sides', async () => {
    // here newer: uploaded, the server's older copy replaced
    await fromOtherDevice(wrapped('a', 'server old', 100));
    await projectsDb.put(wrapped('a', 'local new', 200));
    // server newer: downloaded over the older one here
    localStorage.setItem(K.pushedAt, '150'); // 'b' here was already uploaded before
    await projectsDb.put(wrapped('b', 'local old', 120));
    await fromOtherDevice(wrapped('b', 'server new', 300));
    // an older copy coming down (edited here since) doesn't overwrite the edit
    await projectsDb.put(wrapped('c', 'local newer', 140));
    await fromOtherDevice(wrapped('c', 'server older', 90));
    await syncNow();
    expect((await projectsDb.get('c'))?.name).toBe('local newer');
    expect(JSON.parse(await open(server.projects.get('a')!.data!, dk)).name).toBe('local new');
    expect((await projectsDb.get('a'))?.name).toBe('local new');
    expect((await projectsDb.get('b'))?.name).toBe('server new');
  });

  it('removes a wrapped deleted on another device, and sends deletions made here', async () => {
    await projectsDb.put(wrapped('gone', 'x', 100));
    await projectsDb.put(wrapped('mine', 'y', 100));
    await syncNow();
    server.putProject('gone', null, Date.now() + 1000, [], true);
    await projectsDb.delete('mine');
    markDeleted('project', 'mine');
    await syncNow();
    expect(await projectsDb.get('gone')).toBeUndefined();
    expect(server.projects.get('mine')?.deleted).toBe(true);
  });

  it('says what was refused, and tries it again next time', async () => {
    server.refuse.add('project:big');
    await projectsDb.put(wrapped('big', 'Huge wrapped', 100));
    await syncNow();
    expect(useCloud.getState().error).toMatch(/Huge wrapped/);
    server.refuse.clear();
    await syncNow();
    expect(server.projects.has('big')).toBe(true);
    expect(useCloud.getState().error).toBeNull();
  });

  it('takes newer settings from another device and ignores older ones', async () => {
    server.putSettings(await seal(JSON.stringify({ theme: 'light' }), dk), Date.now() + 1000);
    await syncNow();
    expect(appliedSettings).toEqual([{ theme: 'light' }]);
    server.putSettings(await seal(JSON.stringify({ theme: 'old' }), dk), 5);
    await syncNow();
    expect(appliedSettings).toHaveLength(1);
  });

  it('pages through everything the server has', async () => {
    server.pageSize = 2;
    for (let i = 0; i < 5; i++) await fromOtherDevice(wrapped(`p${i}`, `#${i}`, 100 + i));
    await syncNow();
    expect((await projectsDb.all()).length).toBe(5);
  });

  it('ignores anything that arrives unencrypted', async () => {
    server.putProject('plain', JSON.stringify(wrapped('plain', 'not sealed', 900)), 900);
    await syncNow();
    expect(await projectsDb.get('plain')).toBeUndefined();
  });

  it("doesn't sync without the account's key", async () => {
    session.dataKey = null;
    useCloud.setState({ privacy: 'setup' });
    await projectsDb.put(wrapped('w', 'x', 100));
    await syncNow();
    expect(server.syncs).toHaveLength(0);
  });
});

describe('splitBatches', () => {
  it('keeps batches under the limit, in order, with oversized items alone', () => {
    const items = [3, 3, 3, 10, 1].map((bytes, i) => ({ item: i, bytes }));
    expect(splitBatches(items, 7)).toEqual([[0, 1], [2], [3], [4]]);
    expect(splitBatches([], 7)).toEqual([[]]);
  });
});

