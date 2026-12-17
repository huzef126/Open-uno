import 'fake-indexeddb/auto';
import { buildRules } from '@card-clash/game-config';
import { createMatch, seededRng } from '@card-clash/game-engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearOfflineData, getOfflineStats, listGames, loadGame, recordOfflineResult, saveGame, type OfflineSave } from './offline-db';

function finishedSave(id: string, winner: number): OfflineSave {
  const participants = [0, 1, 2].map((i) => ({ id: `p${i}`, name: `P${i}`, avatar: 'fox' as const, color: 'emerald' as const, isBot: i > 0 }));
  const { state } = createMatch({ matchId: id, rules: buildRules('custom'), participants }, { rng: seededRng(7), now: 0 });
  return {
    id,
    createdAt: 0,
    updatedAt: 0,
    difficulty: 'easy',
    recorded: false,
    state: { ...state, phase: 'MATCH_FINISHED', matchWinner: winner },
  };
}

describe('offline saves and statistics', () => {
  beforeEach(async () => {
    await clearOfflineData();
  });

  it('records a finished match exactly once, even the very first one on a device', async () => {
    const save = finishedSave('m1', 0);
    await saveGame(save);
    await recordOfflineResult(save);
    await recordOfflineResult(save); // e.g. a second persist after the final event
    const stats = await getOfflineStats();
    expect(stats.byMode.custom).toMatchObject({ played: 1, won: 1 });
    expect(stats.currentStreak).toBe(1);
    expect((await loadGame('m1'))?.recorded).toBe(true);
  });

  it('tracks losses, streaks and hides finished games from the resume list', async () => {
    const win = finishedSave('w', 0);
    const loss = finishedSave('l', 2);
    for (const s of [win, loss]) {
      await saveGame(s);
      await recordOfflineResult(s);
    }
    const stats = await getOfflineStats();
    expect(stats.byMode.custom).toMatchObject({ played: 2, won: 1 });
    expect(stats.currentStreak).toBe(0);
    expect(stats.longestStreak).toBe(1);
    expect(stats.recent).toHaveLength(2);
    expect(await listGames()).toEqual([]);
  });

  it('ignores unknown or unfinished saves', async () => {
    await recordOfflineResult(finishedSave('never-saved', 0));
    expect((await getOfflineStats()).byMode.custom.played).toBe(0);
  });
});
