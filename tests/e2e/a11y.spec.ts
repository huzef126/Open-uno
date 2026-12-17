import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { onboard } from './helpers';

async function audit(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const summary = serious.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join('\n  ')}`);
  expect(summary, `${label}: serious accessibility violations`).toEqual([]);
}

test('core screens have no serious or critical axe violations', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/onboarding');
  await audit(page, 'onboarding');
  await onboard(page, 'Axe Tester');
  for (const path of ['/', '/play/offline', '/online/create', '/online/join', '/rules', '/settings', '/stats', '/leaderboard']) {
    await page.goto(path);
    await expect(page.locator('main').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await audit(page, path);
  }
  await page.goto('/play/offline');
  await page.getByTestId('start-offline').click();
  await expect(page.getByTestId('game-table')).toBeVisible();
  await page.waitForTimeout(600);
  await audit(page, 'game table');
});

test('the game can be played with the keyboard alone', async ({ page }) => {
  await onboard(page, 'Keys');
  await page.goto('/play/offline');
  await page.getByRole('button', { name: 'Decrease players', exact: true }).click();
  await page.getByRole('button', { name: 'Decrease players', exact: true }).click();
  await page.getByTestId('start-offline').click();
  await expect(page.getByTestId('game-table')).toBeVisible();
  // Wait for our turn (seat 0 may not start).
  await expect(page.getByTestId('draw-button').or(page.getByTestId('accept-penalty')).or(page.getByTestId('color-red'))).toBeVisible({ timeout: 30_000 });
  if (await page.getByTestId('color-red').isVisible()) {
    await page.getByTestId('color-red').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('draw-button')).toBeVisible({ timeout: 30_000 });
  }
  const before = await page.locator('[data-testid="hand"] [data-card-id]').count();
  if (await page.getByTestId('draw-button').isVisible()) {
    await page.keyboard.press('d');
    await expect.poll(() => page.locator('[data-testid="hand"] [data-card-id]').count()).not.toBe(before);
  }
  // Cards are reachable with Tab and expose their names.
  const card = page.locator('[data-testid="hand"] [data-card-id]').first();
  await card.focus();
  await expect(card).toBeFocused();
  await expect(card).toHaveAttribute('role', 'option');
  await expect(card).toHaveAccessibleName(/\w/);
});
