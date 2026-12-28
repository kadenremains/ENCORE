import { test, expect, go, isPhone } from './fixtures';

/** The iPhone's leftover keyboard offset, as iOS reports it (no desktop browser has the bug itself). */
test('the tabs and top bar go back in place after an iPhone keyboard leaves the page slid down', async ({ app, errors }) => {
  test.skip(!isPhone(app), 'phones only');
  await go(app, '#/settings/stats');
  await expect(app.locator('.settings-group').first()).toBeVisible();
  const tabs = app.locator('.bottom-tabs');
  const head = app.locator('.shell-head');
  const leave = (offsetTop: number) =>
    app.evaluate((y) => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, 'offsetTop', { value: y, configurable: true });
      // (it goes on reporting the height it had with the keyboard up)
      Object.defineProperty(vv, 'height', { value: y ? innerHeight - 336 : innerHeight, configurable: true });
      vv.dispatchEvent(new Event('scroll'));
    }, offsetTop);
  const at = async () => ({ tabs: (await tabs.boundingBox())!.y, head: (await head.boundingBox())!.y });
  await app.evaluate(() => window.scrollTo(0, 500));
  const before = await at();
  await leave(357);
  await expect.poll(at).toEqual({ tabs: before.tabs + 357, head: before.head + 357 });
  // it changes as you scroll: they keep up
  await leave(229);
  await expect.poll(at).toEqual({ tabs: before.tabs + 229, head: before.head + 229 });
  // a menu that was used and still has focus isn't a keyboard
  await app.locator('.page select').first().evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
  await app.waitForTimeout(100);
  expect(await at()).toEqual({ tabs: before.tabs + 229, head: before.head + 229 });
  // the page itself hasn't moved
  expect(await app.evaluate(() => window.scrollY)).toBe(500);
  await leave(0);
  await expect.poll(at).toEqual(before);
  expect(errors).toEqual([]);
});

test('changing page closes the keyboard', async ({ app }) => {
  test.skip(!isPhone(app), 'phones only');
  await go(app, '#/songs');
  const song = (await app.locator('.page a[href^="#/song/"]').first().getAttribute('href'))!;
  await go(app, `${song}/settings`);
  const field = app.locator('#song-album');
  await expect(field).toBeVisible();
  await field.focus();
  // while the field is still there, not because it was taken away
  const blurred = app.evaluate(() => new Promise<boolean>((r) => document.addEventListener('focusout', (e) => r((e.target as Element).isConnected && location.hash === '#/records'), { once: true })));
  await go(app, '#/records');
  expect(await blurred).toBe(true);
});
