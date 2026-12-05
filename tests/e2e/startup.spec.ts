import { test, expect, go } from './fixtures';

/** The demo history saved to this browser's database (it saves in the background after it opens). */
const waitForDemoSaved = (app: import('@playwright/test').Page) =>
  app.waitForFunction(
    () =>
      new Promise<boolean>((done) => {
        const r = indexedDB.open('scrobble-wrapped');
        r.onsuccess = () => {
          const q = r.result.transaction('meta').objectStore('meta').get('libCache');
          q.onsuccess = () => done(!!q.result);
          q.onerror = () => done(false);
        };
        r.onerror = () => done(false);
      }),
    null,
    { timeout: 30_000, polling: 500 },
  );

test('opens on the saved library, and a change made meanwhile still shows up', async ({ app, errors }) => {
  // first start builds the library and keeps it; the second opens on the kept copy
  await waitForDemoSaved(app);
  await app.reload();
  await expect(app.locator('.page')).toContainText(/\d/);
  await waitForDemoSaved(app);

  // the top artist, then a rule renaming them added behind the app's back (as another device's sync would)
  await go(app, '#/artists');
  const top = decodeURIComponent((await app.locator('a[href^="#/artist/"]').first().getAttribute('href'))!.slice('#/artist/'.length));
  await app.evaluate((name) => {
    const prefs = JSON.parse(localStorage.getItem('sw.albums') || 'null') ?? { hideSingles: true, keep: [], fixes: [], fine: [], rules: [] };
    prefs.rules = [...(prefs.rules ?? []), { id: 'test', fields: ['artist'], find: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, replace: 'Renamed Artist', replaceAll: true, on: true, at: 1 }];
    localStorage.setItem('sw.albums', JSON.stringify(prefs));
  }, top);

  // starting again opens on the saved copy, then the rebuilt library replaces it
  await app.reload();
  await go(app, '#/artists');
  await expect(app.locator('.page')).toContainText('Renamed Artist', { timeout: 15_000 });
  expect(errors).toEqual([]);
});
