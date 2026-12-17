import type { Rng } from './rng';
import type { Card, Color, RuleSet } from '@card-clash/game-config';

export type Phase =
  | 'PLAYER_TURN'
  | 'AFTER_DRAW'
  | 'DRAW_PENALTY'
  | 'AWAITING_COLOR'
  | 'AWAITING_SWAP'
  | 'AWAITING_CHALLENGE'
  | 'AWAITING_ROULETTE'
  | 'ROUND_FINISHED'
  | 'MATCH_FINISHED';

export type Direction = 1 | -1;

export interface ParticipantInfo {
  /** Stable participant id (guest id, bot id or local id). */
  id: string;
  name: string;
  avatar: string;
  color: string;
  isBot: boolean;
}

export interface PlayerStats {
  cardsPlayed: number;
  clashCalls: number;
  clashPenalties: number;
  eliminations: number;
  roundsWon: number;
}

export interface PlayerState extends ParticipantInfo {
  seat: number;
  hand: Card[];
  eliminated: boolean;
  /** Called CLASH! for the current 1-card (or about-to-be 1-card) hand. */
  clashDeclared: boolean;
  roundWins: number;
  points: number;
  stats: PlayerStats;
  /** Per-round counters, reset every round. */
  roundStats: PlayerStats;
}

export interface PendingPenalty {
  amount: number;
  /** Draw value of the last draw card played onto the stack. */
  lastValue: number;
  /** Seat that played the first card of the stack. */
  sourceSeat: number;
}

export interface PendingColor {
  seat: number;
  /** Ids of the cards whose effects resolve after the colour is chosen. */
  cardIds: string[];
  /** Colour choice for a wild flipped at the start of a Classic round. */
  initial: boolean;
  /** For a Wild Draw Four: was it legal when played (no card of the active colour)? */
  wd4Legal: boolean | null;
}

export interface PendingChallenge {
  offender: number;
  challenger: number;
  /** Was the Wild Draw Four legal when played? Server-only knowledge. */
  wasLegal: boolean;
  amount: number;
}

export interface PendingRoulette {
  /** The player who played the roulette card. */
  attacker: number;
  /** The victim, who chooses a colour and reveals cards. */
  chooser: number;
}

export interface RoundSummary {
  round: number;
  winner: number;
  reason: 'emptied_hand' | 'last_standing' | 'stalemate';
  /** Points scored by the winner this round (0 when scoring is off). */
  points: number;
  cardsRemaining: number[];
  eliminated: boolean[];
  stats: PlayerStats[];
}

export interface GameState {
  schema: 1;
  matchId: string;
  rules: RuleSet;
  players: PlayerState[];
  round: number;
  dealer: number;
  phase: Phase;
  /** Seat whose decision the current phase is waiting on (for AWAITING_CHALLENGE / ROULETTE: the victim). */
  current: number;
  direction: Direction;
  /** Top of the draw pile is the LAST element. */
  drawPile: Card[];
  /** Top of the discard pile is the LAST element. */
  discardPile: Card[];
  /** Eliminated players' hands, returned to play at the next reshuffle (No Mercy rule). */
  setAside: Card[];
  activeColor: Color | null;
  pendingPenalty: PendingPenalty | null;
  pendingColor: PendingColor | null;
  pendingSwap: { seat: number } | null;
  pendingChallenge: PendingChallenge | null;
  pendingRoulette: PendingRoulette | null;
  /** Card drawn this turn that may be played (AFTER_DRAW). */
  drawnCardId: string | null;
  /** Seat that went down to one card without calling CLASH! and can be caught. */
  clashVulnerable: number | null;
  /** Absolute epoch ms deadline of the current decision, or null when untimed. */
  deadline: number | null;
  version: number;
  roundWinner: number | null;
  matchWinner: number | null;
  history: RoundSummary[];
  /** Seats that pressed "ready" during ROUND_FINISHED. */
  readySeats: number[];
  /** Consecutive turns that ended without a card played because nothing could be drawn (stalemate guard). */
  stalls: number;
  startedAt: number;
  roundStartedAt: number;
  finishedAt: number | null;
}

export type Action =
  | { type: 'play'; seat: number; cardIds: string[]; color?: Color; swapTarget?: number }
  | { type: 'draw'; seat: number }
  | { type: 'pass'; seat: number }
  | { type: 'choose-color'; seat: number; color: Color }
  | { type: 'swap'; seat: number; target: number }
  | { type: 'challenge'; seat: number }
  | { type: 'accept'; seat: number }
  | { type: 'declare-clash'; seat: number }
  | { type: 'catch-clash'; seat: number; target: number }
  | { type: 'round-ready'; seat: number }
  | { type: 'timeout' };

export type ActionType = Action['type'];

export type DrawReason = 'draw' | 'penalty' | 'clash' | 'challenge' | 'roulette' | 'final-card';

/** Engine events. Fields marked private are stripped for viewers who may not see them (see views.ts). */
export type GameEvent =
  | { type: 'round-started'; round: number; dealer: number; first: number; startCard: Card }
  | { type: 'card-played'; seat: number; cards: Card[]; jumpIn: boolean; auto: boolean }
  | { type: 'cards-drawn'; seat: number; count: number; reason: DrawReason; /** private */ cards: Card[] }
  | { type: 'cards-revealed'; seat: number; cards: Card[]; color: Color }
  | { type: 'color-chosen'; seat: number; color: Color }
  | { type: 'skipped'; seats: number[] }
  | { type: 'direction-changed'; direction: Direction }
  | { type: 'penalty-stacked'; seat: number; amount: number }
  | { type: 'penalty-applied'; seat: number; amount: number }
  | { type: 'hands-rotated'; direction: Direction; seats: number[] }
  | { type: 'swap-pending'; seat: number }
  | { type: 'hands-swapped'; a: number; b: number; auto: boolean }
  | { type: 'discarded-all'; seat: number; cards: Card[] }
  | { type: 'challenge-issued'; challenger: number; offender: number }
  | { type: 'challenge-result'; challenger: number; offender: number; guilty: boolean }
  | { type: 'hand-revealed'; to: number; seat: number; /** private to `to` */ cards: Card[] }
  | { type: 'player-eliminated'; seat: number; cardCount: number }
  | { type: 'clash-declared'; seat: number }
  | { type: 'clash-caught'; seat: number; by: number; penalty: number }
  | { type: 'deck-reshuffled'; count: number }
  | { type: 'turn-changed'; seat: number; phase: Phase }
  | { type: 'timeout'; seat: number; phase: Phase }
  | { type: 'round-finished'; summary: RoundSummary }
  | { type: 'match-finished'; winner: number; standings: number[] };

export interface EngineContext {
  rng: Rng;
  now: number;
}

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export type EngineErrorCode =
  | 'NOT_YOUR_TURN'
  | 'INVALID_PHASE'
  | 'CARD_NOT_IN_HAND'
  | 'ILLEGAL_CARD'
  | 'INVALID_TARGET'
  | 'INVALID_ACTION'
  | 'NOT_ALLOWED'
  | 'ELIMINATED'
  | 'GAME_OVER';

export class EngineError extends Error {
  constructor(
    public readonly code: EngineErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

export interface MatchSetup {
  matchId: string;
  rules: RuleSet;
  participants: ParticipantInfo[];
}
