import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'game-server',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/global-setup.ts'],
    // Every file starts its own server against one shared test database; run files one at a time so
    // room restoration in one file never picks up rooms from another.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
