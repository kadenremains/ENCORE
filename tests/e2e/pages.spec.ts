import { test, expect, go } from './fixtures';

const PAGES: [string, string, RegExp][] = [
  ['#/', 'overview', /scrobbles|plays/i],
  ['#/artists', 'artists', /artists/i],
  ['#/albums', 'albums', /albums/i],
  ['#/songs', 'songs', /songs/i],
  ['#/history', 'history', /\d{1,2}:\d{2}/],
  ['#/history/patterns', 'patterns', /listen/i],
  ['#/records', 'records', /biggest day/i],
  ['#/create', 'create', /wrapped|template/i],
  ['#/friends', 'friends', /friend/i],
  ['#/settings', 'settings', /settings/i],
  ['#/settings/stats', 'settings: stats', /start page|stats/i],
  ['#/settings/cleanup', 'settings: clean up', /clean up|scrobbled/i],
  ['#/settings/rules', 'settings: rules', /rule/i],
  ['#/settings/data', 'settings: data', /backup|data/i],
  ['#/settings/account', 'settings: account', /last\.fm|sync/i],
  ['#/settings/albums', 'settings: albums', /single/i],
  ['#/settings/images', 'settings: images', /picture|image/i],
  ['#/settings/appearance', 'settings: appearance', /accent|palette/i],
  ['#/settings/about', 'settings: about', /version|encore/i],
  ['#/settings/whatsnew', "settings: what's new", /\d+\.\d+/],
];

test('every page opens without errors', async ({ app, errors }) => {
  for (const [hash, name, text] of PAGES) {
    await go(app, hash);
    await expect(app.locator('.page').first(), name).toContainText(text, { timeout: 15_000 });
    await expect(app.getByRole('alert'), `${name} didn't crash`).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('an artist page, its picture editor and its settings open', async ({ app, errors }) => {
  await go(app, '#/artists');
  const href = (await app.locator('a[href^="#/artist/"]').first().getAttribute('href'))!;
  await go(app, href);
  await expect(app.locator('.page')).toContainText(/plays|scrobbles/i);
  await app.locator('button.entity-img').first().click();
  await expect(app.locator('.modal, [role=dialog], .image-editor').first()).toBeVisible();
  // where the picture comes from, spelled out
  await app.getByText('Where this picture comes from').click();
  await expect(app.locator('.pic-report')).toContainText(/Looking for: artist/);
  await expect(app.locator('.pic-report')).toContainText(/Shown: /);
  await app.getByRole('button', { name: 'Look again' }).click();
  await expect(app.locator('.pic-report')).toContainText(/Found one|Nothing found/);
  await app.keyboard.press('Escape');
  await go(app, `${href}/settings`);
  await expect(app.locator('.page')).toContainText(/artist settings/i);
  expect(errors).toEqual([]);
});

test('records shows eras for artists, albums and songs', async ({ app }) => {
  await go(app, '#/records');
  for (const kind of ['Artist', 'Album', 'Song']) {
    await app.getByRole('group', { name: 'Show' }).getByRole('button', { name: kind }).click();
    expect(await app.locator('.era').count(), kind).toBeGreaterThan(6);
  }
  await expect(app.locator('.milestones-list li').first()).toBeVisible();
});

test('changing the range changes the numbers', async ({ app }) => {
  await go(app, '#/');
  const before = await app.locator('.page').innerText();
  const select = app.locator('select').first();
  const values = await select.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  await select.selectOption(values.includes('all') ? 'all' : values[values.length - 1]);
  await expect.poll(() => app.locator('.page').innerText()).not.toBe(before);
});

test('history search finds plays', async ({ app }) => {
  await go(app, '#/artists');
  const artist = decodeURIComponent((await app.locator('a[href^="#/artist/"]').first().getAttribute('href'))!.slice('#/artist/'.length));
  await go(app, '#/history');
  await app.getByPlaceholder(/search/i).fill(artist);
  await expect(app.locator('.page')).toContainText(artist);
});

test("a page whose code can't load shows a reload screen, and the rest still works", async ({ app }) => {
  await app.context().route(/assets\/Friends-.*\.js/, (r) => r.abort());
  await go(app, '#/friends');
  await expect(app.getByText('Encore was updated')).toBeVisible();
  await go(app, '#/records');
  await expect(app.locator('.page')).toContainText(/biggest day/i);
});

test('the build number an update adds is taken back out of the address', async ({ page }) => {
  await page.goto('/?v=index-abc123.js#/records');
  await expect.poll(() => page.url()).not.toContain('v=');
  expect(page.url()).toContain('#/records');
});

test('artist, album and song pages link to Last.fm', async ({ app }) => {
  for (const [list, prefix, want] of [
    ['#/artists', '#/artist/', /^https:\/\/www\.last\.fm\/music\/[^/]+$/],
    ['#/albums', '#/album/', /^https:\/\/www\.last\.fm\/music\/[^/]+\/[^/_][^/]*$/],
    ['#/songs', '#/song/', /^https:\/\/www\.last\.fm\/music\/[^/]+\/_\/[^/]+$/],
  ] as const) {
    await go(app, list);
    const href = (await app.locator(`.page a[href^="${prefix}"]`).first().getAttribute('href'))!;
    await go(app, href);
    const link = app.locator('.entity-links a', { hasText: 'Last.fm' });
    await expect(link).toHaveAttribute('href', want);
    await expect(link).toHaveAttribute('target', '_blank');
  }
  // the demo isn't anyone's Last.fm library
  await expect(app.locator('.entity-links a', { hasText: 'scrobbles' })).toHaveCount(0);
});
