import { API_URL } from '../../config';
import { tombstones } from '../changes';
import { blobId, fromB64, hashName, openPicture, sealPicture, type DataKey } from '../crypto';
import { overridesDb } from '../picStore';
import { fetchWithin } from '../net';
import { api } from './api';

/* ---------------- picture store ---------------- */

/**
 * Pictures travel separately from the wrapped / custom picture that uses them: as raw encrypted
 * bytes (a third smaller than the text form) and once per account, however many places use them.
 * On this device nothing changes: wrappeds and pictures keep their pictures inline.
 */
const DATA_URL = /data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=]+)/g;
const PICTURE_REF = /encore-blob:(b_[A-Za-z0-9_-]{24})/g;
export interface Picture {
  mime: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** Swap every embedded picture for a reference; collects the pictures in `out`. */
export async function liftPictures(text: string, dk: DataKey, out: Map<string, Picture>): Promise<{ text: string; refs: string[] }> {
  const parts: string[] = [];
  const refs = new Set<string>();
  let last = 0;
  for (const m of text.matchAll(DATA_URL)) {
    const bytes = fromB64(m[2]);
    const id = await blobId(bytes, dk);
    out.set(id, { mime: m[1], bytes });
    refs.add(id);
    parts.push(text.slice(last, m.index), `encore-blob:${id}`);
    last = m.index! + m[0].length;
  }
  parts.push(text.slice(last));
  return { text: parts.join(''), refs: [...refs] };
}

/** Upload the pictures the server doesn't have yet (a few at a time). */
export async function uploadPictures(token: string, pics: Map<string, Picture>, dk: DataKey) {
  const ids = [...pics.keys()];
  for (let i = 0; i < ids.length; i += 400) {
    const { missing } = await api<{ missing: string[] }>(token, '/blobs/missing', { ids: ids.slice(i, i + 400) });
    let next = 0;
    const worker = async () => {
      while (next < missing.length) {
        const id = missing[next++];
        const p = pics.get(id)!;
        const r = await fetchWithin(
          `${API_URL}/blob/${id}`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
            body: await sealPicture(p.mime, p.bytes, dk),
          },
          120_000,
        );
        if (!r.ok) throw new Error(`Picture upload failed (${r.status})`);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
}

/** Put the real pictures back into a downloaded wrapped / custom picture. */
export async function restorePictures(text: string, token: string, dk: DataKey, cache: Map<string, Promise<string>>): Promise<string> {
  const ids = [...new Set([...text.matchAll(PICTURE_REF)].map((m) => m[1]))];
  if (!ids.length) return text;
  const urls = new Map<string, string>();
  for (const id of ids) {
    let p = cache.get(id);
    if (!p) {
      p = (async () => {
        const r = await fetchWithin(`${API_URL}/blob/${id}`, { headers: { Authorization: `Bearer ${token}` } }, 120_000);
        if (!r.ok) throw new Error(`Picture download failed (${r.status})`);
        return openPicture(new Uint8Array(await r.arrayBuffer()), dk);
      })();
      cache.set(id, p);
    }
    urls.set(id, await p);
  }
  return text.replace(PICTURE_REF, (_, id: string) => urls.get(id)!);
}

/** Server names of pictures -> their real names (hashed names can't be turned back otherwise). */
export async function pictureNames(dk: DataKey): Promise<Map<string, string>> {
  const names = new Set<string>(await overridesDb.keys());
  for (const k of Object.keys(tombstones())) if (k.startsWith('image:')) names.add(k.slice(6));
  const out = new Map<string, string>();
  await Promise.all([...names].map(async (n) => out.set(await hashName(n, dk), n)));
  return out;
}
