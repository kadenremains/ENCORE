import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests on the built app with demo data (nothing reaches Last.fm or the server): every
 * page opens, the editor edits / saves / exports, and a failing page doesn't take the app down.
 * Run with `npm run test:e2e`.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4317/', trace: 'off' },
  projects: [
    { name: 'phone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'desktop', use: { viewport: { width: 1400, height: 900 } } },
  ],
  webServer: { command: 'npx vite preview --port 4317 --strictPort', port: 4317, reuseExistingServer: !process.env.CI },
});
