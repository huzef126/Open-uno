import {
  COLORS,
  drawFamily,
  drawValue,
  isDrawCard,
  isIdentical,
  isSameRank,
  isWild,
  type Card,
} from '@card-clash/game-config';
import type { Action, GameState } from './types';

export function topCard(state: GameState): Card | undefined {
  return state.discardPile[state.discardPile.length - 1];
}

export function activeSeats(state: GameState): number[] {
  return state.players.filter((p) => !p.eliminated).map((p) => p.seat);
}

export function activeCount(state: GameState): number {
  let n = 0;
  for (const p of state.players) if (!p.eliminated) n++;
  return n;
}

/** The seat `steps` positions after `from` in the given direction, skipping eliminated players. */
export function nextSeat(state: GameState, from: number, steps = 1, dir = state.direction): number {
  const n = state.players.length;
  if (activeCount(state) === 0) return from;
  let s = from;
  for (let i = 0; i < steps; i++) {
    do {
      s = (((s + dir) % n) + n) % n;
    } while (state.players[s]!.eliminated);
  }
  return s;
}

/** Normal matching: colour, number, symbol, or any wild. */
export function canPlayOnTop(state: GameState, card: Card): boolean {
  if (isWild(card)) return true;
  if (card.color !== null && card.color === state.activeColor) return true;
  const top = topCard(state);
  if (!top || isWild(top)) return false;
  if (card.kind !== top.kind) return false;
  return card.kind !== 'number' || card.value === top.value;
}

/** Whether stacking is enabled for the family of this draw card. */
export function stackingEnabledFor(state: GameState, card: Card): boolean {
  const fam = drawFamily(card);
  if (fam === 'two') return state.rules.stackDrawTwo;
  if (fam === 'four_plus') return state.rules.stackDrawFour;
  return false;
}

/** May `card` be stacked onto the pending penalty? (Colour is irrelevant when stacking.) */
export function canStack(state: GameState, card: Card): boolean {
  const pp = state.pendingPenalty;
  if (!pp || !isDrawCard(card) || !stackingEnabledFor(state, card)) return false;
  const lastFamily = pp.lastValue === 2 ? 'two' : 'four_plus';
  if (!state.rules.stackMixed && drawFamily(card) !== lastFamily) return false;
  if (state.rules.stackEqualOrHigher && drawValue(card) < pp.lastValue) return false;
  return true;
}

export function isRoundOver(state: GameState): boolean {
  return state.phase === 'ROUND_FINISHED' || state.phase === 'MATCH_FINISHED';
}

export interface LegalSummary {
  seat: number;
  /** The game is waiting on this seat. */
  isActing: boolean;
  /** Cards that may be played right now (on turn, after a draw, or when stacking). */
  playable: string[];
  /** Cards that may be jumped in out of turn. */
  jumpIn: string[];
  canDraw: boolean;
  canPass: boolean;
  canAcceptPenalty: boolean;
  canChallenge: boolean;
  canDeclineChallenge: boolean;
  chooseColor: boolean;
  chooseRouletteColor: boolean;
  swapTargets: number[];
  canDeclareClash: boolean;
  catchTargets: number[];
  canReady: boolean;
  multiPlay: boolean;
}

function playableFor(state: GameState, seat: number): string[] {
  const p = state.players[seat];
  if (!p || p.eliminated || seat !== state.current) return [];
  switch (state.phase) {
    case 'PLAYER_TURN':
      return p.hand.filter((c) => canPlayOnTop(state, c)).map((c) => c.id);
    case 'AFTER_DRAW': {
      const c = p.hand.find((x) => x.id === state.drawnCardId);
      return c && canPlayOnTop(state, c) ? [c.id] : [];
    }
    case 'DRAW_PENALTY':
      return p.hand.filter((c) => canStack(state, c)).map((c) => c.id);
    default:
      return [];
  }
}

function jumpInFor(state: GameState, seat: number): string[] {
  const p = state.players[seat];
  const top = topCard(state);
  if (!state.rules.jumpIn || !p || p.eliminated || seat === state.current) return [];
  if (state.phase !== 'PLAYER_TURN' || state.pendingPenalty || !top) return [];
  return p.hand.filter((c) => isIdentical(c, top)).map((c) => c.id);
}

export function canDeclareClash(state: GameState, seat: number): boolean {
  const p = state.players[seat];
  if (!p || p.eliminated || isRoundOver(state)) return false;
  if (state.clashVulnerable === seat) return true;
  // Calling ahead is only allowed when a card can actually be played now, leaving one in hand.
  return (
    seat === state.current &&
    p.hand.length === 2 &&
    !p.clashDeclared &&
    (state.phase === 'PLAYER_TURN' || state.phase === 'AFTER_DRAW' || state.phase === 'DRAW_PENALTY') &&
    playableFor(state, seat).length > 0
  );
}

export function getLegalSummary(state: GameState, seat: number): LegalSummary {
  const p = state.players[seat];
  const acting = !!p && !p.eliminated && seat === state.current && !isRoundOver(state);
  const playable = playableFor(state, seat);
  const forcedBlock = state.rules.forcedPlay && playable.length > 0;
  const vulnerable = state.clashVulnerable;
  return {
    seat,
    isActing: acting,
    playable,
    jumpIn: jumpInFor(state, seat),
    canDraw: acting && state.phase === 'PLAYER_TURN' && !forcedBlock,
    canPass: acting && state.phase === 'AFTER_DRAW',
    canAcceptPenalty: acting && state.phase === 'DRAW_PENALTY',
    canChallenge: acting && state.phase === 'AWAITING_CHALLENGE',
    canDeclineChallenge: acting && state.phase === 'AWAITING_CHALLENGE',
    chooseColor: acting && state.phase === 'AWAITING_COLOR',
    chooseRouletteColor: acting && state.phase === 'AWAITING_ROULETTE',
    swapTargets:
      acting && state.phase === 'AWAITING_SWAP' ? activeSeats(state).filter((s) => s !== seat) : [],
    canDeclareClash: canDeclareClash(state, seat),
    catchTargets:
      vulnerable !== null && vulnerable !== seat && p && !p.eliminated && !isRoundOver(state) ? [vulnerable] : [],
    canReady: state.phase === 'ROUND_FINISHED' && !!p && !state.readySeats.includes(seat),
    multiPlay: state.rules.multiPlay,
  };
}

/** Enumerate every legal action for a seat (used by AI search, timeouts and fuzz tests). */
export function listLegalActions(state: GameState, seat: number): Action[] {
  const legal = getLegalSummary(state, seat);
  const p = state.players[seat];
  if (!p) return [];
  const out: Action[] = [];
  const pushPlays = (ids: string[]) => {
    for (const id of ids) out.push({ type: 'play', seat, cardIds: [id] });
    if (state.rules.multiPlay && state.phase !== 'AFTER_DRAW') {
      for (const id of ids) {
        const first = p.hand.find((c) => c.id === id)!;
        const extra = p.hand.filter((c) => c.id !== id && isSameRank(c, first)).map((c) => c.id);
        if (extra.length) out.push({ type: 'play', seat, cardIds: [id, ...extra] });
      }
    }
  };
  pushPlays(legal.playable);
  pushPlays(legal.jumpIn);
  if (legal.canDraw) out.push({ type: 'draw', seat });
  if (legal.canPass) out.push({ type: 'pass', seat });
  if (legal.canAcceptPenalty || legal.canDeclineChallenge) out.push({ type: 'accept', seat });
  if (legal.canChallenge) out.push({ type: 'challenge', seat });
  if (legal.chooseColor || legal.chooseRouletteColor) {
    for (const color of COLORS) out.push({ type: 'choose-color', seat, color });
  }
  for (const target of legal.swapTargets) out.push({ type: 'swap', seat, target });
  if (legal.canDeclareClash) out.push({ type: 'declare-clash', seat });
  for (const target of legal.catchTargets) out.push({ type: 'catch-clash', seat, target });
  if (legal.canReady) out.push({ type: 'round-ready', seat });
  return out;
}
