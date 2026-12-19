import { test, expect, go, isPhone } from './fixtures';
import type { Page } from '@playwright/test';

/** Open the most played song's settings from its page; its title. */
async function openSettings(app: Page): Promise<string> {
  await go(app, '#/songs');
  const href = (await app.locator('.page a[href^="#/song/"]').first().getAttribute('href'))!;
  await go(app, href);
  await app.locator('.page-top a', { hasText: 'Song settings' }).click();
  await expect(app.locator('.song-settings')).toContainText('How Last.fm has it');
  return (await app.locator('.song-settings h1').innerText()).trim();
}

test.describe('song settings', () => {
  test.beforeEach(({ app }) => test.skip(isPhone(app), 'the same page on a phone; checked once on desktop'));

  test('how Last.fm has it, its own album and album credit, undone', async ({ app, errors }) => {
    const title = await openSettings(app);
    await expect(app.locator('.song-ways li').first()).toContainText(/\d+ plays?/);
    await expect(app.locator('.song-settings')).toContainText('Clean-ups on this song');

    await app.locator('#song-album').fill('Encore Test Album');
    await app.getByRole('button', { name: 'Use this album' }).click();
    await expect(app.locator('.song-now')).toContainText('Encore Test Album');
    await expect(app.locator('.song-now')).toContainText('set here');
    await expect(app.locator('.mm-merged')).toContainText('Set on this page');

    await app.locator('#song-album-artist').fill('Test Label');
    await app.getByRole('button', { name: /Credit the album to/ }).click();
    await expect(app.locator('.song-now')).toContainText('by Test Label');

    // the song's own page counts it there too
    await app.locator('a.back', { hasText: title }).click();
    await expect(app.locator('.page')).toContainText('Encore Test Album');
    await app.locator('.page-top a', { hasText: 'Song settings' }).click();

    await app.getByRole('button', { name: 'Back to as scrobbled' }).click();
    await app.getByRole('button', { name: 'As usual' }).click();
    await expect(app.locator('.song-now')).toContainText('as scrobbled');
    await expect(app.locator('.song-now')).not.toContainText('Encore Test Album');
    expect(errors).toEqual([]);
  });

  test('count it as another title, then undo it from the clean-ups', async ({ app, errors }) => {
    const title = await openSettings(app);
    await app.locator('#song-title').fill(`${title} (moved)`);
    await app.getByRole('button', { name: 'Count it as this' }).click();
    await expect(app.locator('.song-settings h1')).toHaveText(`${title} (moved)`);
    await expect(app).toHaveURL(/\/settings$/);
    const move = app.locator('.mm-merged li', { hasText: 'Artist and title' });
    await expect(move).toBeVisible();
    app.once('dialog', (d) => void d.accept());
    await move.getByRole('button', { name: 'Undo' }).click();
    // follows the song back to its own name
    await expect(app.locator('.song-settings h1')).toHaveText(title);
    expect(errors).toEqual([]);
  });

  test('a rule can skip just this song', async ({ app, errors }) => {
    const title = await openSettings(app);
    // a rule that renames this song
    await app.evaluate((t) => {
      const p = JSON.parse(localStorage.getItem('sw.albums') || 'null') ?? { hideSingles: true, keep: [], fixes: [], fine: [], rules: [] };
      p.rules = [{ id: 'rule:test', fields: ['track'], find: t, replace: `${t} RULED`, plain: true, replaceAll: true, on: true, at: 1 }];
      localStorage.setItem('sw.albums', JSON.stringify(p));
    }, title);
    await app.reload();
    await openSettings(app);
    await expect(app.locator('.song-settings h1')).toHaveText(`${title} RULED`);
    const row = app.locator('.mm-merged li', { hasText: `${title} RULED` });
    await row.getByRole('button', { name: 'Skip this song' }).click();
    await expect(app.locator('.song-settings h1')).toHaveText(title);
    await expect(app.locator('.mm-merged li', { hasText: 'Left out for' })).toBeVisible();
    await app.locator('.mm-merged li', { hasText: 'Left out for' }).getByRole('button', { name: 'Use on this song' }).click();
    await expect(app.locator('.song-settings h1')).toHaveText(`${title} RULED`);
    expect(errors).toEqual([]);
  });
});
