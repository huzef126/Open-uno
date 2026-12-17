import type { Card, Color, RuleSet } from '@card-clash/game-config';
import { getLegalSummary, type LegalSummary } from './legal';
import type { Direction, GameEvent, GameState, Phase, RoundSummary } from './types';

export interface PublicPlayerView {
  seat: number;
  id: string;
  name: string;
  avatar: string;
  color: string;
  isBot: boolean;
  cardCount: number;
  eliminated: boolean;
  roundWins: number;
  points: number;
  clashDeclared: boolean;
  /** Down to one card without calling CLASH! — can be caught. */
  catchable: boolean;
}

export type PendingDecisionView =
  | { kind: 'color'; seat: number; initial: boolean }
  | { kind: 'swap'; seat: number }
  | { kind: 'challenge'; seat: number; offender: number; amount: number }
  | { kind: 'roulette'; seat: number; attacker: number }
  | null;

/** Everything any viewer (players and spectators) may know. Contains no hidden card identities. */
export interface PublicGameView {
  matchId: string;
  rules: RuleSet;
  round: number;
  dealer: number;
  phase: Phase;
  current: number;
  direction: Direction;
  drawCount: number;
  discardCount: number;
  /** The top few discard cards (top is last) — these are face up for everyone. */
  discardTop: Card[];
  setAsideCount: number;
  activeColor: Color | null;
  pendingPenalty: { amount: number; lastValue: number } | null;
  pending: PendingDecisionView;
  deadline: number | null;
  version: number;
  roundWinner: number | null;
  matchWinner: number | null;
  history: RoundSummary[];
  readySeats: number[];
  players: PublicPlayerView[];
  startedAt: number;
  roundStartedAt: number;
  finishedAt: number | null;
}

/** A seated player's view: public view plus their own hand and legal moves. */
export interface PlayerView extends PublicGameView {
  mySeat: number;
  hand: Card[];
  drawnCardId: string | null;
  legal: LegalSummary;
}

const DISCARD_VISIBLE = 6;

export function toPublicView(s: GameState): PublicGameView {
  let pending: PendingDecisionView = null;
  if (s.phase === 'AWAITING_COLOR' && s.pendingColor) {
    pending = { kind: 'color', seat: s.pendingColor.seat, initial: s.pendingColor.initial };
  } else if (s.phase === 'AWAITING_SWAP' && s.pendingSwap) {
    pending = { kind: 'swap', seat: s.pendingSwap.seat };
  } else if (s.phase === 'AWAITING_CHALLENGE' && s.pendingChallenge) {
    // wasLegal is deliberately omitted.
    pending = {
      kind: 'challenge',
      seat: s.pendingChallenge.challenger,
      offender: s.pendingChallenge.offender,
      amount: s.pendingChallenge.amount,
    };
  } else if (s.phase === 'AWAITING_ROULETTE' && s.pendingRoulette) {
    pending = { kind: 'roulette', seat: s.pendingRoulette.chooser, attacker: s.pendingRoulette.attacker };
  }
  return {
    matchId: s.matchId,
    rules: s.rules,
    round: s.round,
    dealer: s.dealer,
    phase: s.phase,
    current: s.current,
    direction: s.direction,
    drawCount: s.drawPile.length,
    discardCount: s.discardPile.length,
    discardTop: s.discardPile.slice(-DISCARD_VISIBLE).map((c) => ({ ...c })),
    setAsideCount: s.setAside.length,
    activeColor: s.activeColor,
    pendingPenalty: s.pendingPenalty
      ? { amount: s.pendingPenalty.amount, lastValue: s.pendingPenalty.lastValue }
      : null,
    pending,
    deadline: s.deadline,
    version: s.version,
    roundWinner: s.roundWinner,
    matchWinner: s.matchWinner,
    history: s.history,
    readySeats: [...s.readySeats],
    players: s.players.map((p) => ({
      seat: p.seat,
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      isBot: p.isBot,
      cardCount: p.hand.length,
      eliminated: p.eliminated,
      roundWins: p.roundWins,
      points: p.points,
      clashDeclared: p.clashDeclared,
      catchable: s.clashVulnerable === p.seat,
    })),
    startedAt: s.startedAt,
    roundStartedAt: s.roundStartedAt,
    finishedAt: s.finishedAt,
  };
}

export function toPlayerView(s: GameState, seat: number): PlayerView {
  const p = s.players[seat];
  if (!p) throw new Error(`No seat ${seat}`);
  return {
    ...toPublicView(s),
    mySeat: seat,
    hand: p.hand.map((c) => ({ ...c })),
    drawnCardId: s.current === seat ? s.drawnCardId : null,
    legal: getLegalSummary(s, seat),
  };
}

/** Spectators see exactly the public view. */
export const toSpectatorView = toPublicView;

/**
 * Project an engine event for a viewer. `viewerSeat` is null for spectators.
 * Returns null when the event must not be delivered at all.
 */
export function projectEvent(e: GameEvent, viewerSeat: number | null): GameEvent | null {
  switch (e.type) {
    case 'cards-drawn':
      return e.seat === viewerSeat ? e : { ...e, cards: [] };
    case 'hand-revealed':
      return e.to === viewerSeat ? e : null;
    default:
      return e;
  }
}
