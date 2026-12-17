import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'game-config',
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
