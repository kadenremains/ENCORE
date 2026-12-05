import './browser-shims';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const COVER = 'https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg';
const LASTFM_COVER = 'https://lastfm-img.freetls.fastly.net/i/u/300x300/c5f3ee6d8626c676cccfcc5de43fb44b.jpg';
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json' } });

/** Artwork sources answering as given: Deezer (through Encore's server) and Apple. */
function sources(deezer: 'busy' | 'none' | 'found', apple: 'busy' | 'none', lastfm: 'none' | 'found' | 'busy' = 'none') {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/lastfm?') || url.includes('audioscrobbler'))
      return lastfm === 'found'
        ? json({ album: { name: 'v1', image: [{ size: 'extralarge', '#text': LASTFM_COVER }] } })
        : lastfm === 'busy'
          ? json({ error: 29, message: 'Rate limit exceeded' }, 429)
          : json({ error: 6, message: 'Album not found' });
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

  it("uses Last.fm's own cover first (what scrobbles show, even when they were downloaded before it existed)", async () => {
    const { lookupImage, saved } = await fresh();
    sources('none', 'none', 'found');
    expect(await lookupImage('album', 'v1', 'Playboi Carti')).toBe(LASTFM_COVER.replace('/300x300/', '/600x600/'));
    expect((await saved('v1'))?.url).toContain('lastfm');
  });

  it("doesn't remember a miss when Last.fm was busy", async () => {
    const { lookupImage, saved } = await fresh();
    sources('none', 'none', 'busy');
    expect(await lookupImage('album', 'Pink Tape', 'Playboi Carti')).toBe('');
    expect(await saved('Pink Tape')).toBeUndefined();
  });

  it('still uses Last.fm covers with online lookups switched off (as Settings → Images says)', async () => {
    const { lookupImage } = await fresh();
    const { setPrefs } = await import('../../src/lib/prefs');
    setPrefs({ onlineArt: false });
    sources('found', 'none', 'found');
    expect(await lookupImage('album', 'v1', 'NoSaint')).toContain('lastfm');
    sources('found', 'none', 'none');
    expect(await lookupImage('album', 'Whole Lotta Red', 'Playboi Carti')).toBe(''); // not from Deezer
    expect(await lookupImage('artist', 'Playboi Carti', 'Playboi Carti')).toBe('');
    setPrefs({ onlineArt: true });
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

describe('a Last.fm cover that does not load on this device', () => {
  const A = 'https://lastfm-img.freetls.fastly.net/i/u/600x600/c5f3ee6d8626c676cccfcc5de43fb44b.jpg';
  const B = 'https://lastfm.freetls.fastly.net/i/u/600x600/c5f3ee6d8626c676cccfcc5de43fb44b.jpg';

  it('shows the same cover from Last.fm’s other address', async () => {
    const im = await fresh();
    im.setImageHints((kind) => (kind === 'album' ? A : undefined));
    expect(im.currentImage('album', 'v1', 'NoSaint')?.src).toBe(A);
    im.reportBroken(A);
    expect(im.currentImage('album', 'v1', 'NoSaint')?.src).toBe(B);
    // and further copies after that one
    im.reportBroken(B);
    expect(im.currentImage('album', 'v1', 'NoSaint')?.src).toContain('/300x300/');
  });

  it('tries a picture once as a plain picture before calling it broken', async () => {
    const im = await fresh();
    expect(im.retryPlain(A)).toBe(true);
    expect(im.needsPlain(A)).toBe(true);
    expect(im.retryPlain(A)).toBe(false); // second failure: broken for real
    expect(im.retryPlain('data:image/png;base64,AAAA')).toBe(false);
  });

  it('knows nothing else about links that aren’t Last.fm covers', async () => {
    const im = await fresh();
    expect(im.otherCopies('https://e-cdns-images.dzcdn.net/images/cover/x/1000x1000.jpg')).toEqual([]);
  });

  it('Look again forgets failed loads, so the first address gets another chance', async () => {
    const im = await fresh();
    sources('none', 'none', 'none');
    im.setImageHints((kind) => (kind === 'album' ? A : undefined));
    im.reportBroken(A);
    im.reportBroken(B);
    await im.lookAgain('album', 'v1', 'NoSaint');
    expect(im.currentImage('album', 'v1', 'NoSaint')?.src).toBe(A);
  });
});
