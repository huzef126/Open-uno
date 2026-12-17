import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // Workspace packages are TypeScript sources: bundle them. Real npm dependencies stay external.
  noExternal: [/^@card-clash\//],
  external: ['@prisma/client', '@prisma/adapter-pg', 'pg', 'socket.io', 'pino', 'pino-pretty', 'zod', 'dotenv'],
  banner: {
    js: "import { createRequire as __ccCreateRequire } from 'node:module'; const require = __ccCreateRequire(import.meta.url);",
  },
});
