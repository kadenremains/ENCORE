import './browser-shims';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const COVER = 'https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg';
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });

/** Artwork sources answering as given: Deezer (through Encore's server) and Apple. */
function sources(deezer: 'busy' | 'none' | 'found', apple: 'busy' | 'none') {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/art?')) return deezer === 'busy' ? json({ error: 'slow down' }, 429) : json({ data: deezer === 'found' ? [{ name: 'Whole Lotta Red', artist: 'Playboi Carti', picture: COVER }] : [] });
    if (url.includes('itunes.apple.com')) return apple === 'busy' ? json({}, 403) : json({ results: [] });
    throw new Error('unexpected ' + url);
  });
}

/** The picture code fresh (nothing looked up, no pause), with the saved lookups cleared. */
async function fresh() {
  vi.resetModules();
  const images = await import('../../src/lib/images');
  const { db, entityKey } = await import('../../src/lib/db');
  await images.clearLookupCache();
  return { ...images, saved: (name: string) => db.imgcache.get(entityKey('album', name, 'Playboi Carti')) };
}

beforeEach(() => vi.unstubAllGlobals());

describe('picture lookups', () => {
  it('saves a picture that was found', async () => {
    const { lookupImage, saved } = await fresh();
    sources('found', 'none');
    expect(await lookupImage('album', 'Whole Lotta Red', 'Playboi Carti')).toBe(COVER);
    expect((await saved('Whole Lotta Red'))?.url).toBe(COVER);
  });

  it('remembers "no picture" only when every source really said so', async () => {
    const { lookupImage, saved } = await fresh();
    sources('none', 'none');
    expect(await lookupImage('album', 'Nothing Anywhere', 'Playboi Carti')).toBe('');
    expect(await saved('Nothing Anywhere')).toMatchObject({ url: '' });
  });

  it("doesn't remember a miss when Deezer was busy", async () => {
    const { lookupImage, saved } = await fresh();
    sources('busy', 'none');
    expect(await lookupImage('album', 'Music', 'Playboi Carti')).toBe('');
    expect(await saved('Music')).toBeUndefined();
  });

  it("doesn't remember a miss when Apple was busy", async () => {
    const { lookupImage, saved } = await fresh();
    sources('none', 'busy');
    expect(await lookupImage('album', 'Narcissist', 'Playboi Carti')).toBe('');
    expect(await saved('Narcissist')).toBeUndefined();
  });

  it('waits after a source says it is busy, instead of failing every picture in a row', async () => {
    const { lookupImage } = await fresh();
    sources('busy', 'none');
    await lookupImage('album', 'Die Lit', 'Playboi Carti');
    sources('found', 'none');
    const next = lookupImage('album', 'Whole Lotta Red', 'Playboi Carti');
    const early = await Promise.race([next, new Promise((r) => setTimeout(() => r('still waiting'), 500))]);
    expect(early).toBe('still waiting');
  });
});
