import type { PlayerView, PublicGameView } from '@card-clash/game-engine';

export type { Action, GameEvent, PlayerView, Rng } from '@card-clash/game-engine';

/** Next active seat from a public view (mirrors the engine's turn order, without needing hidden state). */
export function nextSeatOf(view: PublicGameView | PlayerView, from: number, dir: 1 | -1 = view.direction): number {
  const n = view.players.length;
  let s = from;
  for (let i = 0; i < n; i++) {
    s = (((s + dir) % n) + n) % n;
    if (!view.players[s]!.eliminated) return s;
  }
  return from;
}
