import { test, expect, go, isPhone } from './fixtures';
import type { Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
/** On a phone the editor shows one panel at a time: slides (0), canvas (1), edit (2). */
const tab = (app: Page, i: number) => (isPhone(app) ? app.locator('.mobile-tabs button').nth(i).click() : Promise.resolve());
const template = async (app: Page, text: string) => {
  await go(app, '#/create');
  await app.locator('.template', { hasText: text }).click();
  await app.waitForSelector('.editor .stage-canvas');
};
const CARDS = 'a full picture fading into its caption';
/** The first slide's blocks on the canvas (there, but hidden, while a phone shows another panel). */
const shown = (app: Page) => app.locator('.stage [data-block]');

test('a card: pick anyone, edit the caption, fade off, picture, saved and exported', async ({ app, errors }) => {
  await template(app, CARDS);
  await tab(app, 0);
  await expect(app.locator('.slide-thumb')).toHaveCount(3);
  await tab(app, 1);
  await app.locator('.stage .hitbox').first().click();
  await tab(app, 2);
  const panel = app.locator('.right-panel');
  const card = shown(app).first();
  await expect(card).toContainText(/\d plays/);

  // someone else
  await panel.getByRole('button', { name: 'Choose' }).click();
  await panel.locator('.pick-editor').getByRole('button', { name: 'Songs' }).click();
  const song = (await panel.locator('.pick-results .pick-name').nth(2).innerText()).trim();
  await panel.locator('.pick-results button').nth(2).click();
  await expect(card).toContainText(song);

  // tapping a label isn't pressing its first button (that would be back to your #1)
  await panel.getByText('Or your #1, #2…').click();
  await expect(card).toContainText(song);

  // their caption, your way, and back
  await panel.getByPlaceholder('e.g. Artist of the year').fill('Song of the year');
  await panel.locator('textarea').first().fill('My own words');
  await expect(card).toContainText('My own words');
  await expect(card).toContainText('Song of the year');
  await expect(card).not.toContainText(song);
  await panel.getByRole('button', { name: 'Reset the text' }).click();
  await expect(card).toContainText(song);

  // fades to black until turned off
  await expect(card.locator('[data-card-fade]')).toHaveCount(1);
  await panel.locator('label.toggle', { hasText: 'Fade behind the caption' }).click();
  await expect(card.locator('[data-card-fade]')).toHaveCount(0);
  await panel.locator('label.toggle', { hasText: 'Show the caption' }).click();
  await expect(card).not.toContainText(song);
  await panel.locator('label.toggle', { hasText: 'Show the caption' }).click();

  // a picture for this card
  await panel.getByRole('button', { name: 'Change the picture' }).click();
  await app.locator('.image-editor input[type=file]').setInputFiles(path.join(here, 'red.png'));
  await app.getByRole('button', { name: 'Save image' }).click();
  await expect(card.locator('img[src^="data:image"]')).toHaveCount(1);

  await app.waitForTimeout(900);
  await app.reload();
  await app.waitForSelector('.editor .stage-canvas', { timeout: 30_000 });
  await expect(shown(app).first()).toContainText(song);
  await expect(shown(app).first().locator('[data-card-fade]')).toHaveCount(0);

  await app.getByRole('button', { name: 'Export' }).click();
  await app.getByRole('button', { name: 'Render PNG' }).click();
  await expect(app.locator('.export-previews img').first()).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('a card goes on any slide, and its caption grows with it', async ({ app, errors }) => {
  test.skip(isPhone(app), 'the same canvas on a phone; checked once on desktop');
  await template(app, 'Start from nothing');
  await app.locator('.add-opt', { hasText: 'One artist, album or song' }).click();
  const card = shown(app).first();
  const title = card.locator('div[style*="pre-wrap"]').first();
  const size = () => title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  const before = await size();
  const corner = (await app.locator('.handle.h-se').boundingBox())!;
  await app.mouse.move(corner.x + 3, corner.y + 3);
  await app.mouse.down();
  await app.mouse.move(corner.x - 120, corner.y - 150, { steps: 6 });
  await app.mouse.up();
  await expect.poll(size).toBeLessThan(before * 0.8);
  await app.getByRole('button', { name: 'Fill the whole slide' }).click();
  await expect(app.locator('.selection .dims')).toHaveText('1080 × 1920');
  // a whole-slide one from the slide menu, its settings open
  await app.getByRole('button', { name: '+ New' }).click();
  await app.getByRole('menuitem', { name: /^Card/ }).click();
  await expect(app.locator('.slide-thumb')).toHaveCount(2);
  await expect(app.locator('.right-panel .inspector')).toContainText("Who it's about", { ignoreCase: true });
  expect(errors).toEqual([]);
});

test('a watermark on every slide, off on one, and the same on the next wrapped', async ({ app, errors }) => {
  await template(app, CARDS);
  const panel = app.locator('.right-panel');
  const marks = app.locator('.slide-thumb [data-watermark]');
  await expect(marks).toHaveCount(0);
  await tab(app, 0);
  await app.locator('.add-opt', { hasText: 'Watermark' }).click();
  await panel.getByPlaceholder('@yourhandle').fill('@ugnews');
  await panel.getByRole('button', { name: 'Upload', exact: true }).click();
  await panel.locator('#watermark-settings input[type=file]').setInputFiles(path.join(here, 'blue.png'));
  await panel.getByTitle('Bottom left').click();
  await tab(app, 0); // (a phone's thumbnails catch up when they're looked at)
  await expect(marks).toHaveCount(3);
  await expect(marks.first()).toHaveText('@ugnews');
  await expect(marks.first().locator('img')).toHaveCount(1);
  await tab(app, 2);
  await panel.locator('label.toggle', { hasText: 'Show on this slide' }).click();
  await tab(app, 0);
  await expect(marks).toHaveCount(2);
  await app.waitForTimeout(900);

  await template(app, 'Start from nothing');
  await tab(app, 0);
  await expect(marks).toHaveCount(0);
  await app.locator('.add-opt', { hasText: 'Watermark' }).click();
  await expect(panel.getByPlaceholder('@yourhandle')).toHaveValue('@ugnews');
  await tab(app, 0);
  await expect(marks).toHaveCount(1);
  await expect(marks.first()).toHaveText('@ugnews');
  await expect(marks.first().locator('img')).toHaveCount(1);
  expect(errors).toEqual([]);
});
