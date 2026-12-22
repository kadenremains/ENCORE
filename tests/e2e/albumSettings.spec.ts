import { test, expect, go, isPhone } from './fixtures';
import type { Page } from '@playwright/test';

/** Open the most played album's settings from its page; its name. */
async function openSettings(app: Page): Promise<string> {
  await go(app, '#/albums');
  const href = (await app.locator('.page a[href^="#/album/"]').first().getAttribute('href'))!;
  await go(app, href);
  await app.locator('.page-top a', { hasText: 'Album settings' }).click();
  await expect(app.locator('.song-settings')).toContainText('How Last.fm has it');
  return (await app.locator('.song-settings h1').innerText()).trim();
}

test.describe('album settings', () => {
  test.beforeEach(({ app }) => test.skip(isPhone(app), 'the same page on a phone; checked once on desktop'));

  test('rename and credit an album, then undo it from the clean-ups', async ({ app, errors }) => {
    const name = await openSettings(app);
    const head = await app.locator('.song-settings-head .muted').innerText();
    await app.locator('#album-name').fill('Encore Test Album');
    await app.locator('#album-artist').fill('Test Label');
    await app.getByRole('button', { name: 'Count it as this' }).click();
    await expect(app.locator('.song-settings h1')).toHaveText('Encore Test Album');
    // every song and play came along
    await expect(app.locator('.song-settings-head .muted')).toHaveText(head.replace(/^.*? · /, 'Test Label · '));
    await app.locator('a.back', { hasText: 'Encore Test Album' }).click();
    await expect(app.locator('.entity-by')).toContainText('Test Label');
    await app.locator('.page-top a', { hasText: 'Album settings' }).click();
    const row = app.locator('.mm-merged li', { hasText: 'Set on this page' });
    await expect(row).toContainText('Test Label');
    await row.getByRole('button', { name: 'Undo' }).click();
    // follows the album back to its own name
    await expect(app.locator('.song-settings h1')).toHaveText(name);
    await expect(app.locator('.song-settings-head .muted')).toHaveText(head);
    expect(errors).toEqual([]);
  });

  test('not an album, and back', async ({ app, errors }) => {
    const name = await openSettings(app);
    await app.getByRole('button', { name: 'Not an album' }).click();
    await expect(app.locator('.song-settings')).toContainText('count under no album');
    await app.getByRole('button', { name: 'Undo' }).click();
    await expect(app.locator('.song-settings h1')).toHaveText(name);
    expect(errors).toEqual([]);
  });

  test('take a song off, put it back, and add one from another album', async ({ app, errors }) => {
    await openSettings(app);
    const first = app.locator('.album-songs li').first();
    const song = (await first.locator('a').innerText()).trim();
    await first.getByRole('button', { name: /^Take off/ }).click();
    const off = app.locator('.album-part li', { hasText: song });
    await expect(off).toContainText('under no album');
    await expect(app.locator('.album-songs li a', { hasText: song })).toHaveCount(0);
    await off.getByRole('button', { name: /^Put back/ }).click();
    await expect(app.locator('.album-songs li').first()).toContainText(song);

    await app.locator('#album-add').fill('e');
    const pick = app.locator('.merge-match').last();
    const title = (await pick.locator('span').first().evaluate((el) => el.firstChild!.textContent!)).trim();
    await pick.click();
    await app.getByRole('button', { name: 'Add 1 song' }).click();
    const added = app.locator('.album-songs li', { hasText: 'put here by you' });
    const more = app.locator('.song-settings .more', { hasText: /Show all .* songs/ });
    await expect(app.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
    if (await more.count()) await more.click();
    await expect(added).toContainText(title);
    await added.getByRole('button', { name: /^Undo/ }).click();
    await expect(added).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
