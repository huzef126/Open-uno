import { expect, test, type Page } from '@playwright/test';
import { onboard } from './helpers';

/**
 * The widths from the brief (320, 375, 390, 768, 1024, 1440, 1920), each in portrait and landscape.
 * Phones/tablets rotate (the short side becomes the height); desktop widths use a common landscape
 * height and a rotated-monitor portrait height.
 */
const SIZES: { name: string; w: number; h: number }[] = [
  { name: '320-portrait', w: 320, h: 568 },
  { name: '320-landscape', w: 568, h: 320 },
  { name: '375-portrait', w: 375, h: 667 },
  { name: '375-landscape', w: 667, h: 375 },
  { name: '390-portrait', w: 390, h: 844 },
  { name: '390-landscape', w: 844, h: 390 },
  { name: '768-portrait', w: 768, h: 1024 },
  { name: '768-landscape', w: 1024, h: 768 },
  { name: '1024-portrait', w: 1024, h: 1366 },
  { name: '1024-landscape', w: 1366, h: 1024 },
  { name: '1440-landscape', w: 1440, h: 900 },
  { name: '1440-portrait', w: 1440, h: 2560 },
  { name: '1920-landscape', w: 1920, h: 1080 },
  { name: '1920-portrait', w: 1920, h: 3413 },
];

type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

async function noHorizontalScroll(page: Page) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(sw, 'page scrolls horizontally').toBeLessThanOrEqual(iw + 1);
}

async function inViewport(page: Page, testId: string) {
  const box = (await page.getByTestId(testId).boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box, `${testId} not rendered`).not.toBeNull();
  expect(box.x, `${testId} cut off left`).toBeGreaterThanOrEqual(-1);
  expect(box.y, `${testId} cut off top`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${testId} cut off right`).toBeLessThanOrEqual(vp.width + 1);
  expect(box.y + box.height, `${testId} cut off bottom`).toBeLessThanOrEqual(vp.height + 1);
  return box;
}

test('menus and the 6-player table fit every required screen size', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await onboard(page, 'Layout');
  await page.goto('/play/offline');
  await page.getByRole('radio', { name: 'No Mercy' }).click();
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Increase players', exact: true }).click();
  await expect(page.getByRole('group', { name: 'players', exact: true }).locator('output')).toHaveText('6');
  await page.getByTestId('start-offline').click();
  await page.waitForURL(/\/play\/offline\/[^/]+$/);
  const tableUrl = page.url();

  for (const s of SIZES) {
    await test.step(s.name, async () => {
      await page.setViewportSize({ width: s.w, height: s.h });

      for (const path of ['/', '/play/offline', '/rules', '/settings']) {
        await page.goto(path);
        await expect(page.locator('main').first()).toBeVisible();
        await noHorizontalScroll(page);
      }

      await page.goto(tableUrl);
      await expect(page.getByTestId('game-table')).toBeVisible();
      await page.waitForTimeout(400);
      await noHorizontalScroll(page);
      const piles = await inViewport(page, 'draw-pile');
      const hand = await inViewport(page, 'hand');
      expect(hand.height).toBeGreaterThan(40);
      const seats: Box[] = [];
      for (let seat = 1; seat <= 5; seat++) {
        const box = await inViewport(page, `seat-${seat}`);
        expect(overlap(box, piles), `seat ${seat} covers the draw pile`).toBeLessThan(box.width * box.height * 0.15);
        for (const other of seats) expect(overlap(box, other), `seat ${seat} overlaps another seat`).toBeLessThan(box.width * box.height * 0.2);
        seats.push(box);
      }
      // At least the first card of the hand is fully on screen and tappable (44px minimum target).
      const first = (await page.locator('[data-testid="hand"] [data-card-id]').first().boundingBox())!;
      expect(first.height).toBeGreaterThanOrEqual(44);
      const shot = await page.screenshot({ path: testInfo.outputPath(`table-${s.name}.png`) });
      await testInfo.attach(`table-${s.name}.png`, { body: shot, contentType: 'image/png' });
    });
  }
});
