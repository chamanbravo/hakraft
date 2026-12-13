import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/**/*.{test,spec}.ts'],
    hookTimeout: 120_000,
    testTimeout: 60_000,
  },
});
