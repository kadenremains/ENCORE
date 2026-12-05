import { API_URL } from '../../config';
import { fromB64, loadDataKey, toB64, type DataKey } from '../crypto';
import { api, post } from './api';
import { applyRemote } from './apply';
import { K, LS, callbacks, loadAuth, session, useCloud } from './state';

/* ---------------- the account's data key, and who the account is ---------------- */

export async function loadLocalKey(user: string | null): Promise<DataKey | null> {
  try {
    const v = JSON.parse(LS.get(K.key) || 'null') as { user: string; raw: string } | null;
    if (!v || !user || v.user.toLowerCase() !== user.toLowerCase()) return null;
    return await loadDataKey(fromB64(v.raw));
  } catch {
    return null;
  }
}

function saveLocalKey(user: string, dk: DataKey | null) {
  LS.set(K.key, dk ? JSON.stringify({ user, raw: toB64(dk.raw) }) : null);
}

/**
 * After signing in: get this account's data key from the server (it keeps it locked with a
 * server secret and hands it only to the account's own signed-in devices). An account that
 * synced before encryption downloads the old readable copies first; the server then wipes them
 * and this device uploads everything again, encrypted.
 */
export async function setupKey(token: string, user: string) {
  if (!session.dataKey) useCloud.setState({ privacy: 'setup', error: null });
  try {
    const local = await loadLocalKey(user);
    let r = await api<{ key: string | null; kid?: string }>(token, '/vault');
    if (!r.key) {
      await legacyPull(token);
      r = await api<{ key: string; kid: string }>(token, '/vault', { mode: 'create' });
    }
    const dk = await loadDataKey(fromB64(r.key!));
    adoptKey(user, dk, !local || local.kid !== dk.kid);
  } catch (e) {
    // keep the key this device already has, if any; try again on the next start or sign-in
    useCloud.setState({ privacy: session.dataKey ? 'ready' : 'locked', error: session.dataKey ? null : `Couldn't start syncing: ${(e as Error).message}. Pull down to retry, or sign in again.` });
  }
}

function adoptKey(user: string, dk: DataKey, fresh: boolean) {
  session.dataKey = dk;
  saveLocalKey(user, dk);
  void checkOwner();
  if (fresh) {
    // new to this device: download everything and upload everything (encrypted)
    LS.set(K.cursor, null);
    LS.set(K.pushedAt, null);
    LS.set(K.rejected, null);
  }
  useCloud.setState({ privacy: 'ready', error: null });
}

interface Me {
  name: string;
  owner?: boolean;
  /** the account's former Last.fm names (lowercase), if it was renamed */
  was?: string[];
}

/**
 * Owner accounts (set on the server) see the owner stats in Settings. Also notices a rename: this
 * device signed in under the old name, and the server now knows the account by its new one.
 */
export async function checkOwner() {
  const { token, user } = useCloud.getState();
  if (!token || !API_URL) return;
  try {
    const me = await api<Me>(token, '/me');
    useCloud.setState({ owner: !!me.owner });
    if (user && me.name.toLowerCase() !== user.toLowerCase()) {
      LS.set(K.auth, JSON.stringify({ ...loadAuth(), user: me.name }));
      if (session.dataKey) saveLocalKey(me.name, session.dataKey);
      useCloud.setState({ user: me.name });
      callbacks.onSignedIn?.(me.name); // the app carries on under the new name, keeping everything
    }
  } catch {
    /* try again next launch */
  }
}

/** The signed-in account's former Last.fm names (lowercase): [] if none, or if the server can't say. */
export async function formerNames(): Promise<string[]> {
  const { token } = useCloud.getState();
  if (!token || !API_URL) return [];
  try {
    return (await api<Me>(token, '/me')).was ?? [];
  } catch {
    return [];
  }
}

export interface AdminStats {
  now: number;
  accounts: { account: string; joined: number; last_seen: number | null; devices: number; private: number; wrappeds: number; pictures: number; bytes: number; was?: string[] }[];
  visitors: { name: string; first_seen: number; last_seen: number; visits: number }[];
}

/** Owner only: who uses Encore, how much they store, when they were last here. */
export async function fetchAdminStats(): Promise<AdminStats> {
  const { token } = useCloud.getState();
  if (!token) throw new Error('Not signed in');
  return api<AdminStats>(token, '/admin/stats');
}

/** Owner only: join a renamed account's old name onto its new one (data, devices, stats). */
export async function mergeRenamedAccount(from: string, to: string): Promise<void> {
  const { token } = useCloud.getState();
  if (!token) throw new Error('Not signed in');
  await api(token, '/admin/merge', { from, to });
}

/** Owner only: behind-the-scenes version notes, which live on the server, not in the public code. */
export async function fetchOwnerNotes(): Promise<{ version: string; text: string }[]> {
  const { token } = useCloud.getState();
  if (!token) return [];
  return (await api<{ notes: { version: string; text: string }[] }>(token, '/admin/notes')).notes;
}

/** Download what an account synced before private sync, so nothing is lost when it's replaced. */
async function legacyPull(token: string) {
  let cursor = { p: 0, i: 0, s: 0 };
  for (let page = 0; page < 200; page++) {
    const res = await post(token, { cursor });
    await applyRemote(res, null);
    cursor = res.cursor;
    if (!res.more) break;
  }
}
