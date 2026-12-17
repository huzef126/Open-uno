import type { Card, Color } from '@card-clash/game-config';
import type { GameEvent, LegalSummary, PublicGameView } from '@card-clash/game-engine';
import type { MatchResultDto } from '@card-clash/shared-types';

export interface MySeatView {
  seat: number;
  hand: Card[];
  legal: LegalSummary;
  drawnCardId: string | null;
  /** The private hand is older than the public state (an update is in flight): don't allow actions. */
  stale: boolean;
}

export interface TableSnapshot {
  view: PublicGameView;
  me: MySeatView | null;
  /** Per-seat connection info (online only). */
  connection: { connected: boolean; aiControlled: boolean }[] | null;
  spectatorCount: number;
  /** serverTime − clientTime, used to render deadlines. */
  clockOffset: number;
  result: MatchResultDto | null;
}

export type Intent =
  | { type: 'play'; cardIds: string[]; color?: Color; swapTarget?: number }
  | { type: 'draw' }
  | { type: 'pass' }
  | { type: 'choose-color'; color: Color }
  | { type: 'swap'; target: number }
  | { type: 'challenge' }
  | { type: 'accept' }
  | { type: 'declare-clash' }
  | { type: 'catch-clash'; target: number }
  | { type: 'round-ready' };

export type IntentResult = { ok: true } | { ok: false; message: string; code?: string };

export interface GameController {
  readonly kind: 'online' | 'offline';
  subscribe(listener: () => void): () => void;
  getSnapshot(): TableSnapshot | null;
  /** Engine events as seen by the local player (for animations, sounds and the event feed). */
  onEvent(listener: (e: GameEvent) => void): () => void;
  send(intent: Intent): Promise<IntentResult>;
  dispose(): void;
}
