import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const SERVER = `http://localhost:${process.env.E2E_SERVER_PORT ?? 4100}`;

/** Create a profile through the onboarding screen and land on the home menu. */
export async function onboard(page: Page, name: string, next?: string): Promise<void> {
  await page.goto(next ? `/onboarding?next=${encodeURIComponent(next)}` : '/onboarding');
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Let’s play' }).click();
  await page.waitForURL((u) => (next ? u.pathname === next : u.pathname === '/'));
}

/** A browser context that records every Socket.IO payload the page receives (WebSocket frames and polling bodies). */
export async function trackedContext(browser: Browser, opts: Parameters<Browser['newContext']>[0] = {}) {
  const context = await browser.newContext(opts);
  const received: string[] = [];
  context.on('page', (page) => attachRecorder(page, received));
  return { context, received };
}

function attachRecorder(page: Page, received: string[]) {
  page.on('websocket', (ws) => {
    ws.on('framereceived', (f) => {
      if (typeof f.payload === 'string') received.push(f.payload);
    });
  });
  page.on('response', async (res) => {
    if (!res.url().includes('/socket.io/') || res.request().method() !== 'GET') return;
    try {
      received.push(await res.text());
    } catch {
      /* long-poll aborted */
    }
  });
}

export async function handIds(page: Page): Promise<string[]> {
  return page.locator('[data-testid="hand"] [data-card-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-card-id')!));
}

const quick = { timeout: 2_000 } as const;

async function tryClick(page: Page, selector: ReturnType<Page['locator']>, position?: { x: number; y: number }): Promise<boolean> {
  try {
    if (!(await selector.isVisible()) || !(await selector.isEnabled())) return false;
    await selector.click({ ...quick, position });
    return true;
  } catch {
    return false;
  }
}

export type StepResult = 'acted' | 'idle' | 'done';

/**
 * Take at most one sensible action for the player on this page: answer any open prompt, otherwise
 * play the first playable card, otherwise draw / pass / accept. Never catches opponents (keeps games short).
 */
export async function step(page: Page): Promise<StepResult> {
  if (await page.getByTestId('match-summary').isVisible()) return 'done';
  if (await tryClick(page, page.getByTestId('color-red'))) return 'acted';
  if (await tryClick(page, page.getByTestId('round-ready'))) return 'acted';
  const swap = page.getByRole('dialog', { name: 'Swap hands' });
  if (await swap.isVisible()) return (await tryClick(page, swap.getByRole('button').first())) ? 'acted' : 'idle';
  const challenge = page.getByRole('dialog', { name: 'Wild Draw Four!' });
  if (await challenge.isVisible()) return (await tryClick(page, challenge.getByRole('button', { name: /^Draw/ }))) ? 'acted' : 'idle';
  if (await tryClick(page, page.getByTestId('clash-button'))) return 'acted';
  if (await tryClick(page, page.getByTestId('accept-penalty'))) return 'acted';
  const card = page.locator('[data-testid="hand"] [data-playable="true"]').first();
  // Click the card's exposed left edge: neighbours overlap the rest of it.
  if (await tryClick(page, card, { x: 10, y: 40 })) {
    await tryClick(page, page.getByRole('button', { name: /^Play \d+$/ }));
    return 'acted';
  }
  if (await tryClick(page, page.getByTestId('draw-button'))) return 'acted';
  if (await tryClick(page, page.getByTestId('pass-button'))) return 'acted';
  return 'idle';
}

/** Drive every page until all of them show the match summary. */
export async function playToEnd(pages: Page[], timeoutMs: number): Promise<number> {
  const end = Date.now() + timeoutMs;
  let actions = 0;
  while (Date.now() < end) {
    let done = 0;
    for (const p of pages) {
      const r = await step(p);
      if (r === 'done') done++;
      if (r === 'acted') actions++;
    }
    if (done === pages.length) return actions;
    await pages[0]!.waitForTimeout(80);
  }
  throw new Error(`Match did not finish within ${timeoutMs} ms (${actions} actions taken).`);
}

/** Configure the shared match-settings form for a short Custom game. */
export async function shortCustomGame(page: Page, opts: { players?: number; hand?: number } = {}): Promise<void> {
  await page.getByRole('radio', { name: 'Custom' }).click();
  const hand = opts.hand ?? 3;
  for (let i = 7; i > hand; i--) await page.getByRole('button', { name: 'Decrease starting hand' }).click();
  await expect(page.getByRole('group', { name: 'starting hand' }).locator('output')).toHaveText(String(hand));
  if (opts.players) {
    const output = page.getByRole('group', { name: 'players', exact: true }).locator('output');
    for (let i = 0; i < 6 && Number(await output.textContent()) !== opts.players; i++) {
      const cur = Number(await output.textContent());
      await page.getByRole('button', { name: cur < opts.players ? 'Increase players' : 'Decrease players', exact: true }).click();
    }
    await expect(output).toHaveText(String(opts.players));
  }
}

export async function closeAll(contexts: BrowserContext[]): Promise<void> {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
}
