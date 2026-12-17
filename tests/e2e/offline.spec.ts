import { expect, test } from '@playwright/test';
import { handIds, onboard, playToEnd, shortCustomGame, step } from './helpers';

test.describe('offline play vs computer', () => {
  test('onboarding gate redirects, then a full short match finishes and is recorded locally', async ({ page }) => {
    await page.goto('/play/offline');
    await page.waitForURL(/\/onboarding\?next=/);
    await page.getByLabel('Display name').fill('x');
    await page.getByRole('button', { name: 'Let’s play' }).click();
    await expect(page.getByText(/at least 2/i)).toBeVisible();
    await page.getByLabel('Display name').fill('Solo Tester');
    await page.getByRole('button', { name: 'Let’s play' }).click();
    await page.waitForURL('**/play/offline');

    await shortCustomGame(page, { players: 2, hand: 3 });
    await page.getByRole('radio', { name: 'Easy' }).click();
    await page.getByTestId('start-offline').click();
    await page.waitForURL(/\/play\/offline\/[^/]+$/);
    await expect(page.getByTestId('game-table')).toBeVisible();
    await expect(page.locator('[data-testid="hand"] [data-card-id]')).toHaveCount(3);
    await expect(page.getByTestId('seat-1')).toBeVisible();

    await playToEnd([page], 100_000);
    await expect(page.getByTestId('match-summary')).toBeVisible();

    // Offline results are recorded once, on this device only.
    await page.goto('/stats');
    await expect(page.getByText(/^[01]\/1 won/)).toBeVisible();
  });

  test('a saved game resumes after reload and while the network is offline', async ({ page, context }) => {
    await onboard(page, 'Resumer');
    await page.goto('/play/offline');
    await page.getByRole('radio', { name: 'Classic' }).click();
    await page.getByTestId('start-offline').click();
    await page.waitForURL(/\/play\/offline\/[^/]+$/);
    const url = page.url();
    await expect(page.getByTestId('game-table')).toBeVisible();

    // Take a couple of real actions so the save differs from the deal.
    for (let acted = 0, i = 0; acted < 2 && i < 200; i++) {
      if ((await step(page)) === 'acted') acted++;
      else await page.waitForTimeout(150);
    }
    await page.waitForTimeout(800);
    const before = (await handIds(page)).sort();
    expect(before.length).toBeGreaterThan(0);

    await page.reload();
    await expect(page.getByTestId('game-table')).toBeVisible();
    await expect.poll(async () => (await handIds(page)).sort()).toEqual(before);

    // The service worker must be controlling the page before going offline.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.waitForTimeout(500);

    await context.setOffline(true);
    try {
      await page.goto(url);
      await expect(page.getByTestId('game-table')).toBeVisible();
      await expect.poll(async () => (await handIds(page)).length).toBeGreaterThan(0);
      // Still playable offline.
      let acted = false;
      for (let i = 0; i < 100 && !acted; i++) {
        acted = (await step(page)) === 'acted';
        if (!acted) await page.waitForTimeout(150);
      }
      expect(acted).toBe(true);

      // Other cached screens open offline too; online-only screens explain themselves.
      await page.goto('/rules');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });
});
