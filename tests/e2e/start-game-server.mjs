// Starts the game server for Playwright against a dedicated `<db>_e2e` database (created and migrated here).
import { execSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
loadEnv({ path: path.join(root, '.env'), quiet: true });
const base = process.env.DATABASE_URL;
if (!base) throw new Error('DATABASE_URL must be set (copy .env.example to .env).');

const url = new URL(base);
const dbName = `${url.pathname.slice(1) || 'cardclash'}_e2e`;
const e2eUrl = new URL(base);
e2eUrl.pathname = `/${dbName}`;
const admin = new URL(base);
admin.pathname = '/postgres';
admin.search = '';

const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
if (!exists.rowCount) await client.query(`CREATE DATABASE "${dbName}"`);
await client.end();

const env = { ...process.env, DATABASE_URL: e2eUrl.toString() };
execSync('pnpm exec prisma migrate deploy', { cwd: path.join(root, 'packages/database'), env, stdio: 'ignore' });

// Fresh state each run.
const db = new pg.Client({ connectionString: e2eUrl.toString() });
await db.connect();
const { rows } = await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'");
if (rows.length) await db.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} CASCADE`);
await db.end();

const child = spawn('pnpm', ['exec', 'tsx', 'src/index.ts'], {
  cwd: path.join(root, 'apps/game-server'),
  env: {
    ...env,
    NODE_ENV: 'test',
    PORT: process.env.E2E_SERVER_PORT ?? '4100',
    CORS_ORIGINS: process.env.E2E_WEB_ORIGIN ?? 'http://localhost:3100',
    LOG_LEVEL: 'warn',
    DISCONNECT_GRACE_SECONDS: '5',
    RATE_LIMIT_SCALE: '1000',
    BOT_DELAY_SCALE: '0.3',
  },
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
