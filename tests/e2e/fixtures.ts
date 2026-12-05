import { test as base, expect, type Page } from '@playwright/test';

/** A page on the app with the demo history loaded, offline from Last.fm and the server, collecting page errors. */
export const test = base.extend<{ app: Page; errors: string[] }>({
  // (Playwright needs the braces, even with nothing in them)
  // oxlint-disable-next-line no-empty-pattern
  errors: async ({}, provide) => {
    await provide([]);
  },
  app: async ({ page, context, errors }, provide) => {
    await context.route(/workers\.dev|last\.fm|audioscrobbler|deezer|itunes|fonts\.(googleapis|gstatic)/, (r) => r.abort());
    await context.addInitScript(() => {
      try {
        if (!localStorage.getItem('sw.prefs')) localStorage.setItem('sw.prefs', JSON.stringify({ lookChosen: true }));
      } catch {
        /* private mode */
      }
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.getByText('or try it with demo data first').click();
    await expect(page.locator('.page')).toContainText(/\d/, { timeout: 30_000 });
    await provide(page);
  },
});

export { expect };

/** Go to an in-app address (#/...). */
export const go = (page: Page, hash: string) => page.evaluate((h) => (location.hash = h), hash);

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1000) < 900;
