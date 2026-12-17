import path from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// Load the monorepo root .env (if present) so `pnpm db:*` works from any directory.
config({ path: path.resolve(import.meta.dirname, '../../.env'), quiet: true });
config({ quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // `prisma generate` / `validate` do not connect; a placeholder keeps them working without a database.
    url: process.env.DATABASE_URL ?? 'postgresql://cardclash:cardclash@localhost:5432/cardclash?schema=public',
  },
});
