import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3100);
const SERVER_PORT = Number(process.env.E2E_SERVER_PORT ?? 4100);
const WEB = `http://localhost:${WEB_PORT}`;
const SERVER = `http://localhost:${SERVER_PORT}`;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'tests/e2e/report' }]],
  outputDir: 'tests/e2e/results',
  use: {
    baseURL: WEB,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'node tests/e2e/start-game-server.mjs',
      url: `${SERVER}/ready`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { E2E_SERVER_PORT: String(SERVER_PORT), E2E_WEB_ORIGIN: WEB },
    },
    {
      command: `pnpm --filter @card-clash/web build && pnpm --filter @card-clash/web exec next start --port ${WEB_PORT}`,
      url: `${WEB}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
      env: { NEXT_PUBLIC_GAME_SERVER_URL: SERVER, NEXT_TELEMETRY_DISABLED: '1' },
    },
  ],
});
