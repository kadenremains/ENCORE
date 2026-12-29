import { API_URL } from '../../config';
import { tombstones } from '../changes';
import { hashName, seal } from '../crypto';
import { overridesDb, projectsDb } from '../picStore';
import { pullImports, pushImports } from '../imports';
import { getMeta } from '../db';
import { api, post, type RemoteImage, type RemoteProject, type SyncResponse } from './api';
import { applyRemote } from './apply';
import { setupKey } from './keys';
import { liftPictures, pictureNames, uploadPictures, type Picture } from './pictures';
import { K, LS, rejectedKeys, session, useCloud } from './state';

/* ---------------- sync ---------------- */

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function scheduleSync(delay = 1200) {
  if (!useCloud.getState().token) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = undefined;
    void syncNow();
  }, delay);
}

export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = doSync().finally(() => {
    running = null;
    if (again) {
      again = false;
      void syncNow();
    }
  });
  return running;
}

/** Upload pending edits right away instead of waiting for the timer (leaving the app). */
export function flushPendingSync() {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  void syncNow();
}

const BATCH_BYTES = 6_000_000;

/**
 * Split items into request-sized batches (in order). A batch holds at least one item, so one
 * item bigger than the limit still goes, alone.
 */
export function splitBatches<T>(items: { item: T; bytes: number }[], limit = BATCH_BYTES): T[][] {
  const out: T[][] = [[]];
  let size = 0;
  for (const { item, bytes } of items) {
    if (size + bytes > limit && out[out.length - 1].length) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(item);
    size += bytes;
  }
  return out;
}

async function doSync() {
  const { token, user } = useCloud.getState();
  if (!token || !API_URL || !user) return;
  if (!session.dataKey) {
    // the key didn't arrive earlier (offline?): try again; otherwise it's still being set up
    if (useCloud.getState().privacy === 'locked') await setupKey(token, user);
    if (!session.dataKey) return;
  }
  const dk = session.dataKey;
  useCloud.setState({ status: 'syncing', error: null });
  const seqAtStart = session.changeSeq;
  try {
    const startedAt = Date.now();
    const pushedAt = Number(LS.get(K.pushedAt)) || 0;
    const names = await pictureNames(dk);
    const serverName = new Map([...names].map(([h, n]) => [n, h]));
    const nameFor = async (n: string) => {
      let h = serverName.get(n);
      if (!h) {
        // a picture added while this sync was starting
        h = await hashName(n, dk);
        serverName.set(n, h);
        names.set(h, n);
      }
      return h;
    };

    // ---- gather local changes since the last successful push, encrypted ----
    const retry = rejectedKeys();
    const pics = new Map<string, Picture>();
    const projects: RemoteProject[] = [];
    for (const p of await projectsDb.all()) {
      if (!(p.updated > pushedAt || retry.has(`project:${p.id}`))) continue;
      const lifted = await liftPictures(JSON.stringify(p), dk, pics);
      projects.push({ id: p.id, data: await seal(lifted.text, dk), updated: p.updated, deleted: false, refs: lifted.refs });
    }
    const images: RemoteImage[] = [];
    for (const o of await overridesDb.all()) {
      const key = await nameFor(o.key);
      if (!(o.updated > pushedAt || retry.has(`image:${key}`))) continue;
      const lifted = await liftPictures(JSON.stringify({ key: o.key, src: o.src, zoom: o.zoom, x: o.x, y: o.y }), dk, pics);
      images.push({ key, src: await seal(lifted.text, dk), zoom: 1, x: 50, y: 50, updated: o.updated, deleted: false, refs: lifted.refs });
    }
    // the pictures go up first: the server only accepts items whose pictures it already has
    await uploadPictures(token, pics, dk);
    for (const [k, at] of Object.entries(tombstones())) {
      if (at <= pushedAt) continue;
      const i = k.indexOf(':');
      const kind = k.slice(0, i);
      const id = k.slice(i + 1);
      if (kind === 'project') projects.push({ id, data: null, updated: at, deleted: true });
      else images.push({ key: await nameFor(id), src: null, zoom: 1, x: 50, y: 50, updated: at, deleted: true });
    }
    const sUpdated = Number(LS.get(K.settingsUpdated)) || 0;
    const settings = sUpdated > pushedAt && session.hooks ? { data: await seal(JSON.stringify(session.hooks.getSettings()), dk), updated: sUpdated } : null;

    // ---- split into request-sized batches ----
    type Item = { kind: 'projects'; v: RemoteProject } | { kind: 'images'; v: RemoteImage };
    const batches = splitBatches<Item>([
      ...projects.map((v) => ({ item: { kind: 'projects' as const, v }, bytes: v.data?.length ?? 100 })),
      ...images.map((v) => ({ item: { kind: 'images' as const, v }, bytes: v.src?.length ?? 100 })),
    ]).map((b) => ({ projects: b.flatMap((x) => (x.kind === 'projects' ? [x.v] : [])), images: b.flatMap((x) => (x.kind === 'images' ? [x.v] : [])) }));

    let cursor = JSON.parse(LS.get(K.cursor) || '{"p":0,"i":0,"s":0}');
    const rejected: string[] = [];
    const sizes = new Map<string, number>();
    projects.forEach((p) => sizes.set(`project:${p.id}`, p.data?.length ?? 0));
    images.forEach((im) => sizes.set(`image:${im.key}`, im.src?.length ?? 0));
    let res: SyncResponse | null = null;
    for (let b = 0; b < batches.length; b++) {
      res = await post(token, { cursor, ...batches[b], settings: b === 0 ? settings : null });
      rejected.push(...res.rejected);
      await applyRemote(res, dk, names, token);
      cursor = res.cursor;
    }
    while (res?.more) {
      res = await post(token, { cursor });
      await applyRemote(res, dk, names, token);
      cursor = res.cursor;
    }

    // imported plays (YouTube Music, Spotify): a Spotify export picked here goes up (only onto the
    // account whose history it was matched with), and others are downloaded when they change. Trouble
    // with them never fails the sync itself: what didn't go up stays here and is tried again.
    try {
      if ((await getMeta<string>('syncedUser'))?.toLowerCase() === user.toLowerCase()) await pushImports((path, body) => api(token, path, body), dk);
    } catch (e) {
      console.warn('imported plays: not uploaded this time', e);
    }
    try {
      await pullImports((path) => api(token, path), dk);
    } catch (e) {
      console.warn('imported plays: not updated this time', e);
    }

    LS.set(K.cursor, JSON.stringify(cursor));
    LS.set(K.pushedAt, String(startedAt));
    LS.set(K.rejected, JSON.stringify(rejected));
    LS.set('sw.cloud.lastSync', String(Date.now()));
    window.dispatchEvent(new Event('sw:synced'));
    useCloud.setState({
      status: 'idle',
      dirty: session.changeSeq !== seqAtStart,
      lastSync: Date.now(),
      error: rejected.length ? await describeRejected(rejected, sizes) : null,
    });
  } catch (e) {
    useCloud.setState({ status: 'error', error: (e as Error).message });
    window.dispatchEvent(new Event('sw:synced'));
  }
}

/** Human-readable "what didn't sync and why". */
async function describeRejected(keys: string[], sizes: Map<string, number>) {
  const mb = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;
  const names: string[] = [];
  for (const k of keys) {
    const i = k.indexOf(':');
    const kind = k.slice(0, i);
    const id = k.slice(i + 1);
    if (kind === 'project') {
      const p = await projectsDb.get(id);
      names.push(`“${p?.name ?? 'a wrapped'}” (${mb(sizes.get(k) ?? 0)})`);
    } else names.push(`a picture (${mb(sizes.get(k) ?? 0)})`);
  }
  const big = keys.some((k) => (sizes.get(k) ?? 0) > 1_500_000);
  return big
    ? `Not synced: ${names.join(', ')}. Items that big can't sync. Usually it's a big uploaded picture inside it; re-uploading it will shrink it.`
    : `Not synced yet: ${names.join(', ')}. Trying again on the next sync.`;
}

/** Local edits newer than this haven't been uploaded yet. */
export function lastPushedAt() {
  return Number(LS.get(K.pushedAt)) || 0;
}

/** Re-upload everything on this device and re-download everything from the server. */
export function forceFullSync() {
  LS.set(K.pushedAt, null);
  LS.set(K.cursor, null);
  useCloud.setState({ dirty: true });
  return syncNow();
}
