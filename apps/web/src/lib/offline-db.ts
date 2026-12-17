'use client';

import type { AiDifficulty, GameMode } from '@card-clash/game-config';
import type { GameState } from '@card-clash/game-engine';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

/** A locally saved offline match (seat 0 is always the local player). */
export interface OfflineSave {
  id: string;
  createdAt: number;
  updatedAt: number;
  difficulty: AiDifficulty;
  state: GameState;
  /** Set once the match result has been added to local statistics. */
  recorded: boolean;
}

export interface OfflineStats {
  id: 'local';
  byMode: Record<GameMode, { played: number; won: number; roundsWon: number; clashCalls: number; cardsPlayed: number }>;
  currentStreak: number;
  longestStreak: number;
  recent: { at: number; mode: GameMode; won: boolean; players: number; difficulty: AiDifficulty }[];
}

interface CardClashDB extends DBSchema {
  saves: { key: string; value: OfflineSave; indexes: { updatedAt: number } };
  stats: { key: string; value: OfflineStats };
}

let dbPromise: Promise<IDBPDatabase<CardClashDB>> | null = null;

export function db() {
  dbPromise ??= openDB<CardClashDB>('card-clash', 1, {
    upgrade(d) {
      const saves = d.createObjectStore('saves', { keyPath: 'id' });
      saves.createIndex('updatedAt', 'updatedAt');
      d.createObjectStore('stats', { keyPath: 'id' });
    },
  });
  return dbPromise;
}

export async function saveGame(save: OfflineSave) {
  await (await db()).put('saves', { ...save, updatedAt: Date.now() });
}

export async function loadGame(id: string): Promise<OfflineSave | undefined> {
  return (await db()).get('saves', id);
}

export async function deleteGame(id: string) {
  await (await db()).delete('saves', id);
}

/** Unfinished saves, newest first. */
export async function listGames(): Promise<OfflineSave[]> {
  const all = await (await db()).getAllFromIndex('saves', 'updatedAt');
  return all.filter((s) => s.state.phase !== 'MATCH_FINISHED').reverse();
}

const emptyMode = () => ({ played: 0, won: 0, roundsWon: 0, clashCalls: 0, cardsPlayed: 0 });

const emptyStats = (): OfflineStats => ({
  id: 'local',
  byMode: { classic: emptyMode(), no_mercy: emptyMode(), custom: emptyMode() },
  currentStreak: 0,
  longestStreak: 0,
  recent: [],
});

export async function getOfflineStats(): Promise<OfflineStats> {
  return (await (await db()).get('stats', 'local')) ?? emptyStats();
}

/** Add a finished offline match to local statistics exactly once. */
export async function recordOfflineResult(save: OfflineSave): Promise<void> {
  const d = await db();
  const tx = d.transaction(['saves', 'stats'], 'readwrite');
  const fresh = await tx.objectStore('saves').get(save.id);
  if (!fresh || fresh.recorded || save.state.matchWinner === null) {
    await tx.done;
    return;
  }
  // Only await requests of this transaction in here: awaiting anything else lets IndexedDB
  // auto-commit it, and the writes below would then fail.
  const stats = (await tx.objectStore('stats').get('local')) ?? emptyStats();
  const me = save.state.players[0]!;
  const won = save.state.matchWinner === 0;
  const m = stats.byMode[save.state.rules.mode];
  m.played += 1;
  m.won += won ? 1 : 0;
  m.roundsWon += me.roundWins;
  m.clashCalls += me.stats.clashCalls;
  m.cardsPlayed += me.stats.cardsPlayed;
  stats.currentStreak = won ? stats.currentStreak + 1 : 0;
  stats.longestStreak = Math.max(stats.longestStreak, stats.currentStreak);
  stats.recent = [
    { at: Date.now(), mode: save.state.rules.mode, won, players: save.state.players.length, difficulty: save.difficulty },
    ...stats.recent,
  ].slice(0, 20);
  await tx.objectStore('stats').put(stats);
  await tx.objectStore('saves').put({ ...fresh, recorded: true, state: save.state, updatedAt: Date.now() });
  await tx.done;
}

export async function clearOfflineData() {
  const d = await db();
  await d.clear('saves');
  await d.clear('stats');
}
