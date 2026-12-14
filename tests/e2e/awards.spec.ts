import { test, expect, go, isPhone } from './fixtures';
import type { Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

async function awards(app: Page) {
  await go(app, '#/create');
  await app.locator('.template', { hasText: 'Music Awards' }).click();
  await app.waitForSelector('.editor .hitbox');
}
/** Select the n-th Picks block on the current slide (blocks go title, rule, picks for each category). */
const selectPicks = async (app: Page, n: number) => {
  await app.locator('.stage .hitbox').nth(n * 3 + 2).click();
  await expect(app.locator('.pick-rows')).toBeVisible();
};

test.describe('award picks', () => {
  test.beforeEach(({ app }) => test.skip(isPhone(app), 'the same panels on a phone; checked once on desktop'));

  test('the Awards template has a cover and every category, empty and ready to fill', async ({ app, errors }) => {
    await awards(app);
    await expect(app.locator('.slide-thumb')).toHaveCount(6);
    await expect(app.locator('.stage').first()).toContainText(/UG Music Awards/);
    await app.locator('.slide-thumb').nth(1).click();
    await expect(app.locator('.stage')).toContainText('Album Of The Year');
    await expect(app.locator('.stage')).toContainText('Pick an album');
    expect(errors).toEqual([]);
  });

  test('pick nominees from your history, a featured artist, plays for the whole wrapped', async ({ app, errors }) => {
    await awards(app);
    await app.locator('.slide-thumb').nth(2).click();
    await selectPicks(app, 1); // Feature Performance Of The Year
    // choose a song from the search
    await app.locator('.pick-row').first().locator('.pick-text').click();
    await app.locator('.pick-editor input.text-input').first().fill('a');
    const song = (await app.locator('.pick-results .pick-name').first().innerText()).trim();
    await app.locator('.pick-results button').first().click();
    await expect(app.locator('.stage')).toContainText(song);
    // the texts are behind the ▾ (closed until you want them): a featured artist goes first, the song under it
    await expect(app.getByPlaceholder('e.g. Che')).toHaveCount(0);
    await app.locator('.pick-row').first().getByTitle('Edit the texts').click();
    await app.getByPlaceholder('e.g. Che').fill('Che');
    await expect(app.locator('.stage')).toContainText(`on ${song} by`);
    // written your way, then back to the usual with one button
    await app.locator('.pick-texts input').first().fill('My Title');
    await app.locator('.pick-texts input').last().fill('Molly Santana, Rico Nasty & Pz′');
    await expect(app.locator('.stage')).toContainText('My Title');
    await expect(app.locator('.stage')).toContainText('Molly Santana, Rico Nasty & Pz′');
    await app.getByRole('button', { name: 'Reset to default' }).click();
    await expect(app.locator('.stage')).not.toContainText('My Title');
    await expect(app.locator('.stage')).toContainText(song);
    await app.getByPlaceholder('e.g. Che').fill('Che');
    await app.locator('.pick-row').first().getByTitle('Edit the texts').click();
    // reorder: down, and back up
    await app.locator('.pick-row').first().getByTitle('Down').click();
    await expect(app.locator('.pick-row').nth(1)).toContainText('Che');
    await app.locator('.pick-row').nth(1).getByTitle('Up').click();
    await expect(app.locator('.pick-row').first()).toContainText('Che');
    // plays: off by default, on for every pick with one switch
    await expect(app.locator('.stage')).not.toContainText(/\d plays/);
    await app.keyboard.press('Escape');
    await app.locator('.stage').click({ position: { x: 3, y: 3 } });
    await app.locator('label.toggle', { hasText: 'Show plays on picks' }).click();
    await expect(app.locator('.stage')).toContainText(/\d+ plays/);
    await expect(app.locator('.stage')).not.toContainText(/Pick a song\s*0 plays/);
    expect(errors).toEqual([]);
  });

  test('a typed pick (a producer), and a picture for this wrapped or everywhere', async ({ app, errors }) => {
    await awards(app);
    await app.locator('.slide-thumb').nth(2).click();
    await selectPicks(app, 2); // Producer Of The Year
    await app.locator('.pick-row').first().locator('.pick-text').click();
    await app.locator('.pick-editor input.text-input').first().fill('NateCXO');
    await app.getByRole('button', { name: /Use “NateCXO” as typed/ }).click();
    await expect(app.locator('.stage')).toContainText('NateCXO');
    // this wrapped only
    await app.locator('.pick-row').first().locator('.pick-thumb').click();
    await app.locator('.image-editor input[type=file]').setInputFiles(path.join(here, 'red.png'));
    await app.getByRole('button', { name: 'Save image' }).click();
    await expect(app.locator('.stage img[src^="data:image"]')).toHaveCount(1);
    // everywhere: it becomes NateCXO's own picture, so a new wrapped's pick of them shows it too
    await app.locator('.pick-row').first().locator('.pick-thumb').click();
    await app.locator('.image-editor input[type=file]').setInputFiles(path.join(here, 'blue.png'));
    await app.locator('.pick-everywhere input').check();
    await app.getByRole('button', { name: 'Save image' }).click();
    // the pick now shows their own picture (not one of its own), and it's listed with your custom pictures
    await expect(app.locator('.stage img[src^="data:image"]')).toHaveCount(1);
    await go(app, '#/settings/images');
    await expect(app.locator('.page')).toContainText(/1 uploaded/);
    expect(errors).toEqual([]);
  });

  test('"+ New" adds ready-made slides', async ({ app }) => {
    await awards(app);
    const before = await app.locator('.slide-thumb').count();
    await app.getByRole('button', { name: '+ New' }).click();
    await app.getByRole('menuitem', { name: /2 teams of 5/ }).click();
    await expect(app.locator('.slide-thumb')).toHaveCount(before + 1);
    await expect(app.locator('.stage')).toContainText('Second Team');
    await expect(app.locator('.stage .hitbox')).toHaveCount(6);
  });
});
