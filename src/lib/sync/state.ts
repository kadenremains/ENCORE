import { create } from 'zustand';
import { API_URL } from '../../config';
import type { DataKey } from '../crypto';
import type { Project } from '../../editor/model';

/*
 * Sync's shared state: what's saved in this browser (sign-in, sync progress), the status the app
 * shows, and the session's data key. The other files in this folder each do one job with it.
 */

/* ---------------- local storage helpers ---------------- */

export const LS = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};

export const K = {
  auth: 'sw.cloud',
  cursor: 'sw.cloud.cursor',
  pushedAt: 'sw.cloud.pushedAt',
  settingsUpdated: 'sw.settings.updated',
  rejected: 'sw.cloud.rejected',
  version: 'sw.cloud.v',
  /** this device's copy of the account's data key (never sent anywhere unencrypted) */
  key: 'sw.cloud.key',
  /** a sign-in started here and waiting to be approved */
  pending: 'sw.cloud.pending',
} as const;

/** Bump to make every signed-in device re-upload and re-download everything once. */
export const SYNC_VERSION = '4'; // 4: pictures move to the picture store (one full re-upload)

/** Items the server refused last time; they're retried on every sync until they go through. */
export function rejectedKeys(): Set<string> {
  try {
    return new Set(JSON.parse(LS.get(K.rejected) || '[]'));
  } catch {
    return new Set();
  }
}

export function isRejected(kind: 'project' | 'image', id: string) {
  return rejectedKeys().has(`${kind}:${id}`);
}

export function loadAuth(): { token: string | null; user: string | null; at?: number } {
  try {
    const v = JSON.parse(LS.get(K.auth) || 'null');
    return v && typeof v.token === 'string' ? v : { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
}

/* ---------------- state ---------------- */

/**
 * Sync status:
 *  - ready: this device holds the account's data key; sync runs
 *  - setup: getting the key from the server right after sign-in
 *  - locked: couldn't get the key (e.g. offline); retried on the next sync (see error)
 */
export type Privacy = 'ready' | 'setup' | 'locked';

export interface CloudState {
  token: string | null;
  user: string | null;
  status: 'idle' | 'syncing' | 'error';
  lastSync: number | null;
  error: string | null;
  available: { lastfm: boolean; signIn: boolean } | null;
  waiting: boolean;
  /** local edits not uploaded yet */
  dirty: boolean;
  privacy: Privacy | null;
  /** an owner account (sees the owner stats in Settings) */
  owner: boolean;
}

export const useCloud = create<CloudState>(() => ({
  ...loadAuth(),
  status: 'idle',
  lastSync: Number(LS.get('sw.cloud.lastSync')) || null,
  error: null,
  available: null,
  waiting: false,
  dirty: false,
  privacy: null,
  owner: false,
}));

export const cloudEnabled = () => !!API_URL;

/** Hooks the app provides so remote changes land in the UI. */
export interface Hooks {
  getSettings: () => unknown;
  applySettings: (data: unknown) => void;
  onProjectChanged: (p: Project | null, id: string) => void;
}

/** This page's sync session: the account's data key once it's here, the app's hooks, and a count of local changes. */
export const session: { dataKey: DataKey | null; hooks: Hooks | null; changeSeq: number } = { dataKey: null, hooks: null, changeSeq: 0 };

/** What the app does when someone gets signed in or out (set by the app at start). */
export const callbacks: { onSignedIn: ((user: string) => void) | null; onSignedOut: ((why: string) => void) | null } = { onSignedIn: null, onSignedOut: null };

export function setOnSignedIn(fn: (user: string) => void) {
  callbacks.onSignedIn = fn;
}

/** The app sends anyone who gets signed out back to the start screen (so they sign in again). */
export function setOnSignedOut(fn: (why: string) => void) {
  callbacks.onSignedOut = fn;
}

export async function signOut(why = "You've been signed out. Sign in again to keep your wrappeds, pictures and settings syncing.") {
  const { token } = useCloud.getState();
  if (token && API_URL) fetch(`${API_URL}/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  LS.set(K.auth, null);
  LS.set(K.cursor, null);
  LS.set(K.pushedAt, null);
  LS.set(K.rejected, null);
  LS.set(K.key, null);
  session.dataKey = null;
  useCloud.setState({ token: null, user: null, status: 'idle', error: null, dirty: false, privacy: null, owner: false });
  if (token) callbacks.onSignedOut?.(why);
}
