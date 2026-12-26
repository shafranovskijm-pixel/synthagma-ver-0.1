import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['scripts/pwa/shellPrecache.test.ts', 'scripts/pwa/previousHome.test.ts', 'scripts/pwa/staticMime.test.ts'],
  },
});
