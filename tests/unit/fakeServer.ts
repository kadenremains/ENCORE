import { toB64 } from '../../src/lib/crypto';

type Row = { id: string; data: string | null; updated: number; deleted: boolean; srv: number; refs: string[] };
type ImageRow = { key: string; src: string | null; updated: number; deleted: boolean; srv: number; refs: string[]; zoom: number; x: number; y: number };

/**
 * Encore's sync server, in memory, behaving like the real one (worker/src/index.ts): an item is
 * only stored if it's newer than what's there, items whose pictures haven't been uploaded are
 * refused, and changes are paged by a server revision ("cursor").
 */
export class FakeServer {
  projects = new Map<string, Row>();
  images = new Map<string, ImageRow>();
  settings: { data: string; updated: number; srv: number } | null = null;
  blobs = new Map<string, Uint8Array>();
  imports = new Map<string, { rev: number; data: string }>();
  /** a server from before Spotify imports: it only lists them */
  oldImports = false;
  /** ids (project:x / image:x) the server refuses, as if too big */
  refuse = new Set<string>();
  pageSize = 200;
  /** every /sync request body, in order */
  syncs: { projects?: { id: string; deleted: boolean }[]; images?: unknown[]; settings?: unknown }[] = [];
  private srv = 0;

  constructor(private key: Uint8Array) {}

  /** As another device would have synced it. */
  putProject(id: string, data: string | null, updated: number, refs: string[] = [], deleted = false) {
    this.projects.set(id, { id, data, updated, deleted, srv: ++this.srv, refs });
  }
  putSettings(data: string, updated: number) {
    this.settings = { data, updated, srv: ++this.srv };
  }

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const path = url.pathname;
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });
    if (path === '/vault') return json({ key: toB64(this.key), kid: 'k' });
    if (path === '/me') return json({ name: 'me' });
    if (path === '/imports') {
      if (init.method !== 'POST') return json({ imports: [...this.imports].map(([name, i]) => ({ name, rev: i.rev, data: i.data })) });
      if (this.oldImports) return json({ error: 'GET only' }, 405);
      const { name, data } = JSON.parse(String(init.body)) as { name: string; data: string | null };
      const rev = Date.now();
      if (data) this.imports.set(name, { rev, data });
      else this.imports.delete(name);
      return json({ ok: true, rev });
    }
    if (path === '/blobs/missing') {
      const { ids } = JSON.parse(String(init.body)) as { ids: string[] };
      return json({ missing: ids.filter((id) => !this.blobs.has(id)) });
    }
    if (path.startsWith('/blob/')) {
      const id = path.slice(6);
      if (init.method === 'PUT') {
        this.blobs.set(id, new Uint8Array(init.body as ArrayBuffer));
        return json({ ok: true });
      }
      const b = this.blobs.get(id);
      return b ? new Response(b) : json({ error: 'not found' }, 404);
    }
    if (path === '/sync') return json(this.sync(JSON.parse(String(init.body))));
    return json({ error: 'not found' }, 404);
  };

  private sync(body: {
    cursor?: { p: number; i: number; s: number };
    projects?: { id: string; data: string | null; updated: number; deleted: boolean; refs?: string[] }[];
    images?: { key: string; src: string | null; updated: number; deleted: boolean; refs?: string[]; zoom: number; x: number; y: number }[];
    settings?: { data: string; updated: number } | null;
  }) {
    this.syncs.push(body);
    const rejected: string[] = [];
    for (const p of body.projects ?? []) {
      const refs = p.refs ?? [];
      if (this.refuse.has(`project:${p.id}`) || (p.data && !p.data.startsWith('e1:')) || refs.some((r) => !this.blobs.has(r))) {
        rejected.push(`project:${p.id}`);
        continue;
      }
      const cur = this.projects.get(p.id);
      if (cur && !(p.updated > cur.updated)) continue;
      this.projects.set(p.id, { id: p.id, data: p.deleted ? null : p.data, updated: p.updated, deleted: p.deleted, srv: ++this.srv, refs });
    }
    for (const im of body.images ?? []) {
      const refs = im.refs ?? [];
      if (this.refuse.has(`image:${im.key}`) || refs.some((r) => !this.blobs.has(r))) {
        rejected.push(`image:${im.key}`);
        continue;
      }
      const cur = this.images.get(im.key);
      if (cur && !(im.updated > cur.updated)) continue;
      this.images.set(im.key, { ...im, src: im.deleted ? null : im.src, srv: ++this.srv, refs });
    }
    if (body.settings && (!this.settings || body.settings.updated > this.settings.updated)) this.settings = { ...body.settings, srv: ++this.srv };

    const cur = { p: 0, i: 0, s: 0, ...body.cursor };
    const page = <T extends { srv: number }>(all: Iterable<T>, after: number) => {
      const rows = [...all].filter((r) => r.srv > after).sort((a, b) => a.srv - b.srv);
      return { rows: rows.slice(0, this.pageSize), more: rows.length > this.pageSize };
    };
    const p = page(this.projects.values(), cur.p);
    const i = page(this.images.values(), cur.i);
    const s = this.settings && this.settings.srv > cur.s ? this.settings : null;
    return {
      now: Date.now(),
      more: p.more || i.more,
      rejected,
      cursor: { p: p.rows.at(-1)?.srv ?? cur.p, i: i.rows.at(-1)?.srv ?? cur.i, s: s?.srv ?? cur.s },
      projects: p.rows.map(({ id, data, updated, deleted }) => ({ id, data, updated, deleted })),
      images: i.rows.map(({ key, src, updated, deleted, zoom, x, y }) => ({ key, src, updated, deleted, zoom, x, y })),
      settings: s ? { data: s.data, updated: s.updated } : null,
    };
  }
}
