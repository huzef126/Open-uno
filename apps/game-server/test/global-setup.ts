import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');

/** Creates (once) and migrates a dedicated `<db>_test` database; the development database is never touched. */
export default async function setup() {
  loadEnv({ path: path.join(root, '.env'), quiet: true });
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL must be set (see .env.example) to run game-server tests.');
  const url = new URL(base);
  const dbName = `${url.pathname.slice(1) || 'cardclash'}_test`;
  const testUrl = new URL(base);
  testUrl.pathname = `/${dbName}`;

  const adminUrl = new URL(base);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (!exists.rowCount) await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`);
  } finally {
    await admin.end();
  }

  execSync('pnpm exec prisma migrate deploy', {
    cwd: path.join(root, 'packages/database'),
    env: { ...process.env, DATABASE_URL: testUrl.toString() },
    stdio: 'pipe',
  });
  process.env.TEST_DATABASE_URL = testUrl.toString();
}
