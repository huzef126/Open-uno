import { expect, test, type Page } from '@playwright/test';
import { closeAll, handIds, onboard, playToEnd, shortCustomGame, trackedContext } from './helpers';

const NAMES = ['Host Hana', 'Pat', 'Quinn', 'Remy', 'Sasha', 'Toby'];

/** Card ids appear in payloads as JSON string values. */
const leaks = (frames: string[], ids: string[]) => ids.filter((id) => frames.some((f) => f.includes(`"${id}"`)));

test('six players in separate browsers play a full private-room match; hands stay private', async ({ browser }) => {
  test.setTimeout(300_000);
  const players = await Promise.all(NAMES.map(() => trackedContext(browser)));
  const pages: Page[] = await Promise.all(players.map((p) => p.context.newPage()));
  const spectator = await trackedContext(browser);
  const watchPage = await spectator.context.newPage();
  try {
    await Promise.all(pages.map((p, i) => onboard(p, NAMES[i]!)));
    await onboard(watchPage, 'Watcher');

    // Host creates a 6-seat Custom room with 3-card hands to keep the match short.
    const host = pages[0]!;
    await host.goto('/online/create');
    await shortCustomGame(host, { players: 6, hand: 3 });
    await host.getByTestId('create-room').click();
    await host.waitForURL(/\/room\/[A-Z0-9]{6}$/);
    const code = (await host.getByTestId('room-code').textContent())!.trim();
    expect(code).toMatch(/^[A-Z0-9]{6}$/);

    // Everyone else joins with the code and readies up.
    for (const p of pages.slice(1)) {
      await p.goto('/online/join');
      await p.getByTestId('join-code').fill(code.toLowerCase());
      await expect(p.getByTestId('join-button')).toBeEnabled();
      await p.getByTestId('join-button').click();
      await p.waitForURL(`**/room/${code}`);
      await p.getByTestId('ready-toggle').click();
      await expect(p.getByTestId('ready-toggle')).toHaveText(/Not ready/);
    }
    await expect(host.getByTestId('lobby-seats').locator('li')).toHaveCount(6);
    await expect(host.getByTestId('start-match')).toHaveText(/Start match/);

    await host.getByTestId('start-match').click();
    for (const p of pages) await expect(p.getByTestId('game-table')).toBeVisible();
    // 3 cards each (a Draw Two start card can hand the first player 2 more).
    for (const p of pages) await expect.poll(async () => (await handIds(p)).length).toBeGreaterThanOrEqual(3);

    // Privacy: nobody (players or spectator) ever received another player's card ids.
    const hands = await Promise.all(pages.map(handIds));
    for (let i = 0; i < pages.length; i++) {
      const others = hands.filter((_, j) => j !== i).flat();
      expect(leaks(players[i]!.received, others), `player ${i} received foreign card ids`).toEqual([]);
    }

    await watchPage.goto(`/room/${code}?watch=1`);
    await expect(watchPage.getByTestId('game-table')).toBeVisible();
    await expect(watchPage.getByText('You are watching this match.')).toBeVisible();
    await expect(watchPage.getByTestId('hand')).toHaveCount(0);
    await expect(watchPage.getByTestId('draw-button')).toHaveCount(0);
    const stillHidden = (await Promise.all(pages.map(handIds))).flat();
    expect(leaks(spectator.received, stillHidden), 'spectator received hidden card ids').toEqual([]);
    await expect(host.getByLabel(/1 watching/)).toBeVisible();

    // Reconnect: a player refreshes mid-match and gets their own hand back.
    const p3 = pages[3]!;
    const handBefore = (await handIds(p3)).sort();
    await p3.reload();
    await expect(p3.getByTestId('game-table')).toBeVisible();
    await expect.poll(async () => (await handIds(p3)).length).toBeGreaterThan(0);
    const handAfter = (await handIds(p3)).sort();
    // Their hand may have changed if play continued, but it is theirs: never another seat's cards.
    if (handAfter.join() !== handBefore.join()) {
      const othersNow = (await Promise.all(pages.filter((p) => p !== p3).map(handIds))).flat();
      expect(handAfter.filter((id) => othersNow.includes(id))).toEqual([]);
    }

    const actions = await playToEnd(pages, 200_000);
    expect(actions).toBeGreaterThan(5);
    for (const p of pages) await expect(p.getByTestId('match-summary')).toBeVisible();
    await expect(watchPage.getByTestId('match-summary')).toBeVisible();
    // Players are offered a rematch; the spectator is not.
    await expect(host.getByTestId('rematch-yes')).toBeVisible();
    await expect(watchPage.getByTestId('rematch-yes')).toHaveCount(0);

    // Online stats were finalised server-side for the host.
    await host.goto('/stats');
    await expect(host.getByText('Matches').first()).toBeVisible();
  } finally {
    await closeAll([...players.map((p) => p.context), spectator.context]);
  }
});

test('room codes are validated and a started match refuses new players', async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  try {
    const host = await a.newPage();
    const late = await b.newPage();
    await onboard(host, 'Starter');
    await onboard(late, 'Latecomer');

    await late.goto('/online/join');
    await late.getByTestId('join-code').fill('ZZZZZZ');
    await expect(late.getByText('No open room with that code.')).toBeVisible();
    await expect(late.getByTestId('join-button')).toBeDisabled();

    await host.goto('/online/create');
    await host.getByRole('button', { name: 'Increase AI players' }).click();
    await host.getByTestId('create-room').click();
    await host.waitForURL(/\/room\/[A-Z0-9]{6}$/);
    const code = (await host.getByTestId('room-code').textContent())!.trim();
    await host.getByTestId('start-match').click();
    await expect(host.getByTestId('game-table')).toBeVisible();

    await late.goto(`/room/${code}`);
    await expect(late.getByText('This match has already started.')).toBeVisible();
    await late.getByRole('button', { name: 'Watch instead' }).click();
    await expect(late.getByTestId('game-table')).toBeVisible();
    await expect(late.getByTestId('hand')).toHaveCount(0);
  } finally {
    await closeAll([a, b]);
  }
});
