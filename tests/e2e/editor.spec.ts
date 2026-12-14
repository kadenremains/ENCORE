import { test, expect, go, isPhone } from './fixtures';
import type { Page } from '@playwright/test';

async function openEditor(app: Page) {
  await go(app, '#/create');
  await app.locator('.template').first().click();
  await app.waitForSelector('.editor .hitbox');
}
/** On a phone the editor shows one panel at a time: slides (0), canvas (1), edit (2). */
const tab = (app: Page, i: number) => (isPhone(app) ? app.locator('.mobile-tabs button').nth(i).click() : Promise.resolve());
const settle = (app: Page) => app.waitForTimeout(600);

test('drag, undo, redo, type, hide a layer, switch slides, save, export', async ({ app, errors }) => {
  await openEditor(app);
  const hb = app.locator('.editor .hitbox').nth(2);
  const before = (await hb.boundingBox())!;
  await app.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await app.mouse.down();
  for (let i = 1; i <= 10; i++) await app.mouse.move(before.x + before.width / 2 + i * 4, before.y + before.height / 2 + i * 3);
  await app.mouse.up();
  await settle(app);
  const after = (await hb.boundingBox())!;
  expect(after.x - before.x, 'dragged right').toBeGreaterThan(20);
  expect(after.y - before.y, 'dragged down').toBeGreaterThan(15);

  await app.locator('button[title^="Undo"]').click();
  await settle(app);
  expect(Math.abs((await hb.boundingBox())!.x - before.x), 'undo puts it back').toBeLessThan(2);
  await app.locator('button[title^="Redo"]').click();
  await settle(app);
  expect(Math.abs((await hb.boundingBox())!.x - after.x), 'redo moves it again').toBeLessThan(2);

  // select a text block and type
  let found = false;
  for (const h of await app.$$('.editor .hitbox')) {
    await tab(app, 1);
    const bb = await h.boundingBox();
    if (!bb) continue;
    await app.mouse.click(bb.x + 4, bb.y + 4);
    await tab(app, 2);
    if (await app.$('.right-panel textarea.text-input')) {
      found = true;
      break;
    }
  }
  expect(found, 'a text block can be selected').toBe(true);
  await app.fill('.right-panel textarea.text-input', 'TEST 123');
  await tab(app, 1);
  await expect(app.locator('.stage', { hasText: 'TEST 123' })).toHaveCount(1);
  await tab(app, 0);
  await expect(app.locator('.slide-thumb.on', { hasText: 'TEST 123' })).toHaveCount(1);

  // hide a layer, then show it again
  const n0 = await app.locator('.editor .hitbox').count();
  await app.locator('.layer').first().locator('.mini-btn').click();
  await tab(app, 1);
  await expect(app.locator('.editor .hitbox')).toHaveCount(n0 - 1);
  await tab(app, 0);
  await app.locator('.layer').first().locator('.mini-btn').click();

  // another slide
  await app.locator('.slide-thumb').nth(1).click();
  await tab(app, 1);
  await expect(app.locator('.stage').getByText('TEST 123').first()).toBeHidden();

  // saved: still there after a reload
  await app.waitForTimeout(900);
  await app.reload();
  await app.waitForSelector('.editor .hitbox', { timeout: 30_000 });
  await tab(app, 0);
  await expect(app.locator('.slide-thumb', { hasText: 'TEST 123' })).toHaveCount(1);

  // export
  await app.getByRole('button', { name: 'Export' }).click();
  await app.getByRole('button', { name: 'Render PNG' }).click();
  await expect(app.locator('.export-previews img').first()).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('new, duplicate and delete slides', async ({ app, errors }) => {
  test.skip(isPhone(app), 'slide buttons are the same on a phone; checked once on desktop');
  await openEditor(app);
  const blocks = () => app.locator('.stage .hitbox').count();
  const n0 = await blocks();
  const slides0 = await app.locator('.slide-thumb').count();
  await app.getByRole('button', { name: '+ New' }).click();
  await app.getByRole('menuitem', { name: /^Blank/ }).click();
  await expect(app.locator('.slide-thumb')).toHaveCount(slides0 + 1);
  expect(await blocks()).toBe(0);
  await app.locator('.add-opt').first().click();
  await expect(app.locator('.stage .hitbox')).toHaveCount(1);
  await app.locator('.slide-thumb.on button[title="Duplicate"]').click();
  await expect(app.locator('.slide-thumb')).toHaveCount(slides0 + 2);
  app.on('dialog', (d) => d.accept());
  await app.locator('.slide-thumb.on button[title="Delete slide"]').click();
  await expect(app.locator('.slide-thumb')).toHaveCount(slides0 + 1);
  await app.locator('.slide-thumb').first().click();
  await expect(app.locator('.stage .hitbox')).toHaveCount(n0);
  expect(errors).toEqual([]);
});

test('every kind of block opens its settings, and so does the wrapped itself', async ({ app, errors }) => {
  test.skip(isPhone(app), 'same panels on a phone, one at a time; checked once on desktop');
  await openEditor(app);
  // with nothing selected: the wrapped's own settings (size, theme, background)
  await app.locator('.stage').click({ position: { x: 4, y: 4 } });
  await expect(app.locator('.right-panel .inspector')).toContainText(/background|theme/i);
  const slides = await app.locator('.slide-thumb').count();
  const seen = new Set<string>();
  for (let s = 0; s < slides; s++) {
    await app.locator('.slide-thumb').nth(s).click();
    const n = await app.locator('.stage .hitbox').count();
    for (let i = 0; i < n; i++) {
      const bb = await app.locator('.stage .hitbox').nth(i).boundingBox();
      if (!bb) continue;
      await app.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
      const title = (await app.locator('.right-panel .inspector').innerText()).split('\n')[0];
      seen.add(title);
      await expect(app.getByRole('alert')).toHaveCount(0);
    }
  }
  expect(seen.size, `block kinds opened: ${[...seen].join(', ')}`).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});
