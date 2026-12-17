import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'game-engine',
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Full-match simulations are CPU-heavy.
    testTimeout: 180_000,
  },
});
