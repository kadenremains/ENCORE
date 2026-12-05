import { API_URL } from '../../config';
import { fetchWithin } from '../net';
import { signOut } from './state';

/** A request to Encore's server as the signed-in account (signs out here if the server says the session is over). */
export async function api<T>(token: string, path: string, body?: unknown): Promise<T> {
  const r = await fetchWithin(
    `${API_URL}${path}`,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    30_000,
  );
  if (r.status === 401) {
    await signOut();
    throw new Error('Signed out. Please sign in again.');
  }
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`);
  return d;
}

export interface RemoteProject {
  id: string;
  data: string | null;
  updated: number;
  deleted: boolean;
  refs?: string[];
}
export interface RemoteImage {
  refs?: string[];
  key: string;
  src: string | null;
  zoom: number;
  x: number;
  y: number;
  updated: number;
  deleted: boolean;
}
export interface SyncResponse {
  now: number;
  more: boolean;
  rejected: string[];
  cursor: { p: number; i: number; s: number };
  projects: RemoteProject[];
  images: RemoteImage[];
  settings: { data: string; updated: number } | null;
}

/** One round of sync with the server: send changes, get back what changed since `cursor`. */
export async function post(token: string, body: unknown): Promise<SyncResponse> {
  // (a page of synced wrappeds can be several MB: a minute, not seconds)
  const r = await fetchWithin(
    `${API_URL}/sync`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    60_000,
  );
  if (r.status === 401) {
    await signOut();
    throw new Error('Signed out. Please sign in again.');
  }
  if (!r.ok) throw new Error(`Sync failed (${r.status})`);
  return r.json();
}
