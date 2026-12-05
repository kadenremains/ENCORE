import type { Project } from '../../editor/model';
import { applyRemoteOverride, applyRemoteRemoval } from '../images';
import { isSealed, open, type DataKey } from '../crypto';
import { projectsDb } from '../picStore';
import { K, LS, session } from './state';
import type { SyncResponse } from './api';
import { restorePictures } from './pictures';

/**
 * Apply what the server sent. With a data key, only encrypted values are accepted; without one
 * (`dk` null) this is the one-time download of what an account synced before private sync.
 */
export async function applyRemote(res: SyncResponse, dk: DataKey | null, names?: Map<string, string>, token?: string) {
  const pictures = new Map<string, Promise<string>>();
  const read = async (v: string): Promise<string | null> => {
    if (dk) {
      if (!isSealed(v)) return null;
      const text = await open(v, dk);
      return token ? restorePictures(text, token, dk, pictures) : text;
    }
    return isSealed(v) ? null : v;
  };
  let changed = false;
  for (const r of res.projects) {
    const local = await projectsDb.get(r.id);
    if (r.deleted) {
      if (local && local.updated <= r.updated) {
        await projectsDb.delete(r.id);
        session.hooks?.onProjectChanged(null, r.id);
        changed = true;
      }
    } else if (r.data && (!local || r.updated > local.updated)) {
      try {
        const text = await read(r.data);
        if (!text) continue;
        const p = JSON.parse(text) as Project;
        if (p.id !== r.id) continue;
        await projectsDb.put({ ...p, updated: r.updated });
        session.hooks?.onProjectChanged(p, r.id);
        changed = true;
      } catch {
        /* skip a row we can't read */
      }
    }
  }
  for (const r of res.images) {
    try {
      if (r.deleted) {
        const key = dk ? names?.get(r.key) : r.key;
        if (key) await applyRemoteRemoval(key, r.updated);
      } else if (r.src) {
        const text = await read(r.src);
        if (!text) continue;
        const o = dk ? (JSON.parse(text) as { key: string; src: string; zoom: number; x: number; y: number }) : { key: r.key, src: text, zoom: r.zoom, x: r.x, y: r.y };
        if (dk) names?.set(r.key, o.key);
        await applyRemoteOverride({ key: o.key, src: o.src, zoom: o.zoom ?? 1, x: o.x ?? 50, y: o.y ?? 50, updated: r.updated });
      }
      changed = true;
    } catch {
      /* skip a row we can't read */
    }
  }
  if (res.settings && session.hooks) {
    const local = Number(LS.get(K.settingsUpdated)) || 0;
    if (res.settings.updated > local) {
      try {
        const text = await read(res.settings.data);
        if (text) {
          session.hooks.applySettings(JSON.parse(text));
          LS.set(K.settingsUpdated, String(res.settings.updated));
        }
      } catch {
        /* ignore */
      }
    }
  }
  if (changed) window.dispatchEvent(new Event('sw:remote-change'));
}
