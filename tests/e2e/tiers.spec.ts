import { test, expect, go, isPhone } from './fixtures';
import type { Page } from '@playwright/test';

async function newList(app: Page, start = 'Top 10') {
  await go(app, '#/create');
  await app.getByRole('button', { name: 'New tier list' }).click();
  await app.getByRole('button', { name: start, exact: true }).click();
  await app.locator('.tier-new button[type=submit]').click();
  await expect(app.locator('.tier-board')).toBeVisible();
  await expect(app).toHaveURL(/#\/tiers\//);
}
const row = (app: Page, i: number) => app.locator('.tier-row').nth(i).locator('[data-tile]');
const pool = (app: Page) => app.locator('.tier-pool [data-tile]');

test.describe('tier lists', () => {
  test('make one from your top 10, place by tapping, keys, undo and redo; kept after leaving', async ({ app, errors }) => {
    await newList(app);
    await expect(pool(app)).toHaveCount(10);
    await expect(app.locator('.tier-row')).toHaveCount(6);
    const first = (await pool(app).first().getAttribute('title'))!;
    // tap an item, then where it goes
    await pool(app).first().click();
    await app.locator('.tier-actbar .tier-place').first().click();
    await expect(row(app, 0)).toHaveCount(1);
    await expect(row(app, 0).first()).toHaveAttribute('title', first);
    // or tap a row itself
    await pool(app).first().click();
    await app.locator('.tier-row').nth(2).locator('.tier-items').click({ position: { x: 20, y: 10 } });
    await expect(row(app, 2)).toHaveCount(1);
    if (!isPhone(app)) {
      // keys: 2 = the second tier
      await pool(app).first().click();
      await app.keyboard.press('2');
      await expect(row(app, 1)).toHaveCount(1);
      await app.keyboard.press('Escape');
      await app.keyboard.press('Control+z');
      await expect(row(app, 1)).toHaveCount(0);
      await app.keyboard.press('Control+Shift+z');
      await expect(row(app, 1)).toHaveCount(1);
    }
    await app.getByRole('button', { name: 'Undo' }).click();
    await expect(pool(app)).toHaveCount(isPhone(app) ? 9 : 8);
    // saved: leave and come back
    await app.waitForTimeout(600);
    const url = app.url();
    await go(app, '#/create');
    await expect(app.locator('.tier-card:not(.tier-card-new) .project-name')).toHaveCount(1);
    await expect(app.locator('.tier-card:not(.tier-card-new)')).toContainText(isPhone(app) ? '1 of 10 ranked' : '2 of 10 ranked');
    await app.goto(url);
    await expect(row(app, 0)).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('drag items into rows, between rows, and onto remove', async ({ app, errors }) => {
    test.skip(isPhone(app), 'mouse dragging; phones hold then drag, and tap to place');
    await app.setViewportSize({ width: 1400, height: 1400 });
    await newList(app);
    const drag = async (from: ReturnType<Page['locator']>, to: { x: number; y: number }) => {
      const b = (await from.boundingBox())!;
      await app.mouse.move(b.x + b.width / 2, b.y + b.height / 3);
      await app.mouse.down();
      await app.mouse.move(b.x + b.width / 2 + 12, b.y + 10, { steps: 3 });
      await app.mouse.move(to.x, to.y, { steps: 12 });
      await expect(app.locator('.tier-ghost')).toBeVisible();
      await app.mouse.up();
    };
    const s = (await app.locator('.tier-row').first().locator('.tier-items').boundingBox())!;
    const name = await pool(app).first().getAttribute('title');
    await drag(pool(app).first(), { x: s.x + 200, y: s.y + 30 });
    await expect(row(app, 0)).toHaveCount(1);
    await expect(row(app, 0).first()).toHaveAttribute('title', name!);
    // a second one, dropped before the first
    const second = await pool(app).first().getAttribute('title');
    const firstTile = (await row(app, 0).first().boundingBox())!;
    await drag(pool(app).first(), { x: firstTile.x + 5, y: firstTile.y + 20 });
    await expect(row(app, 0)).toHaveCount(2);
    await expect(row(app, 0).first()).toHaveAttribute('title', second!);
    // into another row
    const c = (await app.locator('.tier-row').nth(3).locator('.tier-items').boundingBox())!;
    await drag(row(app, 0).first(), { x: c.x + 100, y: c.y + 20 });
    await expect(row(app, 3)).toHaveCount(1);
    // onto "remove"
    const b = (await pool(app).first().boundingBox())!;
    await app.mouse.move(b.x + 20, b.y + 20);
    await app.mouse.down();
    await app.mouse.move(b.x + 40, b.y + 30, { steps: 3 });
    const trash = (await app.locator('.tier-trash').boundingBox())!;
    await app.mouse.move(trash.x + trash.width / 2, trash.y + trash.height / 2, { steps: 10 });
    await app.mouse.up();
    await expect(pool(app)).toHaveCount(7);
    expect(errors).toEqual([]);
  });

  test('edit tiers and items, add more, rank one at a time, auto-tier, export', async ({ app, errors }) => {
    test.skip(isPhone(app), 'the same pop-ups on a phone; checked once on desktop');
    await newList(app);
    // a tier: rename, add a row below, delete it
    await app.locator('.tier-row-edit').first().click();
    await app.locator('#tier-label').fill('GOAT');
    await app.getByRole('button', { name: '+ Row below' }).click();
    await app.getByRole('button', { name: 'Delete row' }).click();
    await expect(app.locator('.tier-row')).toHaveCount(6);
    await expect(app.locator('.tier-label').first()).toHaveText('GOAT');

    // an item: its texts your way, then reset
    await pool(app).first().dblclick();
    await app.locator('#tier-name').fill('My own name');
    await app.locator('#tier-sub').fill('Somebody');
    await app.getByRole('button', { name: 'Done' }).click();
    await expect(pool(app).first()).toContainText('My own name');
    await expect(pool(app).first()).toContainText('Somebody');
    await pool(app).first().dblclick();
    await app.locator('.tier-sheet-field').first().getByRole('button', { name: 'Reset' }).click();
    await app.getByRole('button', { name: 'Done' }).click();
    await expect(pool(app).first()).not.toContainText('My own name');

    // add: search, the next ones from your top, a typed one
    await app.getByRole('button', { name: '+ Add', exact: true }).click();
    await app.locator('.tier-add').getByRole('button', { name: 'Artists', exact: true }).click();
    await app.locator('.tier-found-row:not(:disabled)').first().click();
    await expect(app.locator('.tier-add-note')).toContainText('Added');
    await app.getByRole('button', { name: 'From your top' }).click();
    await app.locator('.tier-add-top .chip', { hasText: /^5$/ }).click();
    await app.getByRole('button', { name: /Add the next 5/ }).click();
    await app.getByRole('button', { name: 'Type one' }).click();
    await app.getByLabel('Name', { exact: true }).fill('Unreleased leak');
    await app.getByLabel('Artist', { exact: true }).fill('Someone');
    await app.getByRole('button', { name: 'Add it' }).click();
    await app.getByRole('button', { name: 'Close' }).click();
    await expect(pool(app)).toHaveCount(17);

    // customize (beside the board on a computer): picture only, plays on
    const side = app.locator('.tier-side');
    await side.getByRole('button', { name: 'None' }).click();
    await expect(app.locator('.tier-cap')).toHaveCount(0);
    await side.locator('label.toggle', { hasText: /^Play counts$/ }).click();
    await expect(app.locator('.tier-plays').first()).toBeVisible();

    // one at a time
    await app.getByRole('button', { name: 'Rank one at a time' }).click();
    await app.keyboard.press('1');
    await app.keyboard.press('2');
    await app.locator('.tier-rank-choice').nth(2).click();
    await app.getByRole('button', { name: 'Done' }).click();
    await expect(row(app, 0)).toHaveCount(1);
    await expect(row(app, 1)).toHaveCount(1);
    await expect(row(app, 2)).toHaveCount(1);

    // auto-tier: everything from your history placed, the typed one too (it has no plays: last)
    app.once('dialog', (d) => void d.accept());
    await app.getByRole('button', { name: 'Auto-tier by plays' }).click();
    await expect(pool(app)).toHaveCount(0);

    // export
    await app.getByRole('button', { name: 'Export picture' }).click();
    await app.getByRole('button', { name: 'Make the picture' }).click();
    await expect(app.locator('.tier-export-preview')).toBeVisible({ timeout: 30_000 });
    await expect(app.getByRole('button', { name: /Download PNG/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('customize: tiers in the panel, text on the picture, what shows around the board, style', async ({ app, errors }) => {
    test.skip(isPhone(app), 'the same panel on a phone (behind Customize); checked once on desktop');
    await newList(app);
    const side = app.locator('.tier-side');
    // tiers: rename, recolour, text colour, add, move, delete, a preset
    await side.getByLabel('Name of tier 1').fill('GOAT');
    await expect(app.locator('.tier-label').first()).toHaveText('GOAT');
    await side.locator('input[type=color]').first().fill('#123456');
    await expect(app.locator('.tier-label').first()).toHaveCSS('background-color', 'rgb(18, 52, 86)');
    await expect(app.locator('.tier-label').first()).toHaveCSS('color', 'rgb(255, 255, 255)'); // light text on a dark colour
    await side.getByLabel('Text colour of tier 1').selectOption('#111111');
    await expect(app.locator('.tier-label').first()).toHaveCSS('color', 'rgb(17, 17, 17)');
    await side.getByRole('button', { name: '+ Add tier' }).click();
    await expect(app.locator('.tier-row')).toHaveCount(7);
    await side.getByLabel('Name of tier 7').fill('HALL OF FAME');
    for (let i = 7; i > 1; i--) await side.getByLabel(`Move tier ${i} up`).click();
    await expect(app.locator('.tier-label').first()).toHaveText('HALL OF FAME');
    await side.getByLabel('Delete tier 1').click();
    await expect(app.locator('.tier-row')).toHaveCount(6);
    await side.locator('.tier-preset-select').selectOption('vibes');
    await expect(app.locator('.tier-row')).toHaveCount(5);
    await expect(app.locator('.tier-label').first()).toHaveText('GOATED');

    // text on the bottom of the picture
    await side.getByRole('button', { name: 'On the picture' }).click();
    await expect(app.locator('.tier-pic .tier-cap.over').first()).toBeVisible();
    // a light board
    await side.getByRole('button', { name: 'Light' }).click();
    await expect(app.locator('.tier-board')).toHaveClass(/tb-light/);

    // what goes on the picture, picked before making it, in a live preview
    await expect(app.locator('.tier-sub')).toContainText('Songs · ');
    await app.getByRole('button', { name: 'Export picture' }).click();
    const box = app.locator('.tier-export-modal');
    const pic = box.locator('.tier-export');
    const flip = (name: RegExp) => box.locator('label.toggle', { hasText: name }).click();
    await expect(pic.locator('.tier-export-title')).toHaveText('Songs tier list'); // no time range in the name
    await flip(/^Title$/);
    await expect(pic.locator('.tier-export-title')).toHaveCount(0);
    await flip(/^Time range$/);
    await expect(pic.locator('.tier-export-sub')).toHaveText('Songs');
    await box.getByLabel('Description', { exact: true }).last().fill('My rankings');
    await expect(pic.locator('.tier-export-sub')).toHaveText('My rankings');
    await expect(pic.locator('.tier-export-foot')).toHaveText('demo · made with Encore');
    await flip(/^Last.fm username/);
    await expect(pic.locator('.tier-export-foot')).toHaveText('made with Encore');
    await flip(/made with Encore/);
    await expect(pic.locator('.tier-export-foot')).toHaveCount(0);
    await flip(/^Unranked/);
    await expect(pic.locator('.tier-pool')).toBeVisible();
    await box.getByRole('button', { name: 'Make the picture' }).click();
    await expect(app.locator('.tier-export-preview')).toBeVisible({ timeout: 30_000 });
    // full size, not the size it's previewed at
    expect(await app.locator('.tier-export-preview').evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(2400);
    await box.getByRole('button', { name: 'Close' }).click();
    // kept
    await app.waitForTimeout(600);
    await app.reload();
    await expect(app.locator('.tier-sub')).toHaveText('My rankings');
    await expect(app.locator('.tier-board')).toHaveClass(/tb-light/);
    await expect(app.locator('.tier-label').first()).toHaveText('GOATED');
    expect(errors).toEqual([]);
  });

  test('from a chart page: a tier list of your albums', async ({ app, errors }) => {
    await go(app, '#/albums');
    await app.getByRole('button', { name: 'Make a tier list →' }).click();
    await expect(app.locator('.tier-new .segmented button[aria-pressed="true"], .tier-new .segmented .on').first()).toBeVisible();
    await app.getByRole('button', { name: 'Top 10', exact: true }).click();
    await app.locator('.tier-new button[type=submit]').click();
    await expect(pool(app)).toHaveCount(10);
    await expect(app.locator('.tier-head')).toContainText('Albums');
    expect(errors).toEqual([]);
  });
});
