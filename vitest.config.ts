import { defineConfig } from 'vitest/config';

// unit tests: the stats math, name tidying, rules, merges and imports (no browser needed)
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // a fixed time zone, so day and month boundaries are the same on every machine
    env: { TZ: 'America/New_York' },
  },
});
