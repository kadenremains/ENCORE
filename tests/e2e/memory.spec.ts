import { test, expect, go } from './fixtures';
import type { Page } from '@playwright/test';

const rows = (app: Page) => app.locator('.page a[href^="#/song/"]').count();
const sortSelect = (app: Page) => app.locator('.tools select');

async function songsAllTime(app: Page) {
  await go(app, '#/songs');
  const range = app.locator('select').first();
  const values = await range.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  await range.selectOption(values.includes('all') ? 'all' : values[values.length - 1]);
  await expect(app.getByRole('button', { name: /Show more/ })).toBeVisible();
}

test('back to a list brings back Show more, the sort and the scroll; opening it again starts fresh', async ({ app, errors }) => {
  await songsAllTime(app);
  const before = await rows(app);
  await app.getByRole('button', { name: /Show more/ }).click();
  await sortSelect(app).selectOption('recent');
  await expect.poll(() => rows(app)).toBeGreaterThan(before);
  const expanded = await rows(app);
  // scroll a good way down, then open a song from there
  await app.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight * 0.6));
  await app.waitForTimeout(300);
  const y = await app.evaluate(() => window.scrollY);
  const link = app.locator('.page a[href^="#/song/"]').nth(Math.floor(expanded * 0.6));
  await link.scrollIntoViewIfNeeded();
  const yAtClick = await app.evaluate(() => window.scrollY);
  await link.click();
  await expect(app).toHaveURL(/#\/song\//);
  await expect(app.locator('.entity-name')).toBeVisible();
  expect(await app.evaluate(() => window.scrollY), 'a link opens at the top').toBeLessThan(50);

  // the browser's back arrow
  await app.goBack();
  await expect(sortSelect(app)).toHaveValue('recent');
  await expect.poll(() => rows(app)).toBe(expanded);
  await expect.poll(() => app.evaluate(() => window.scrollY)).toBeGreaterThan(Math.min(y, yAtClick) - 80);

  // forward and back again: still there
  await app.goForward();
  await app.goBack();
  await expect(sortSelect(app)).toHaveValue('recent');

  // the same page opened from the menu: a new visit, back to the defaults
  await go(app, '#/artists');
  await expect(app.locator('.page-title')).toHaveText(/artists/i);
  await app.locator('a[href="#/songs"]:visible').first().click();
  await expect(app).toHaveURL(/#\/songs$/);
  await expect(app.locator('.page-title')).toHaveText(/songs/i);
  await expect(sortSelect(app)).toHaveValue('plays');
  expect(await app.evaluate(() => window.scrollY)).toBeLessThan(50);
  expect(errors).toEqual([]);
});

test('History keeps its search and its older plays on back', async ({ app }) => {
  await go(app, '#/history');
  const search = app.getByPlaceholder(/search/i);
  await search.fill('a');
  const more = app.getByRole('button', { name: /Show more/ });
  await more.click();
  const n = await app.locator('.page .scrobble-row, .page li').count();
  const first = app.locator('.page a[href^="#/song/"], .page a[href^="#/artist/"]').first();
  await first.click();
  await expect(app.locator('.entity-name')).toBeVisible();
  await app.goBack();
  await expect(search).toHaveValue('a');
  await expect.poll(() => app.locator('.page .scrobble-row, .page li').count()).toBe(n);
});
