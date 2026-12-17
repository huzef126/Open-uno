import {
  COLORS,
  buildDeck,
  cardPoints,
  drawValue,
  isDrawCard,
  isSameRank,
  isWild,
  matchWinsNeeded,
  type Card,
  type Color,
} from '@card-clash/game-config';
import {
  activeCount,
  activeSeats,
  canDeclareClash,
  canPlayOnTop,
  canStack,
  getLegalSummary,
  isRoundOver,
  nextSeat,
  stackingEnabledFor,
  topCard,
} from './legal';
import { randomToken, shuffleInPlace } from './rng';
import {
  EngineError,
  type Action,
  type ApplyResult,
  type DrawReason,
  type EngineContext,
  type GameEvent,
  type GameState,
  type MatchSetup,
  type Phase,
  type PlayerStats,
  type RoundSummary,
} from './types';

/** Pause between rounds before the next one starts automatically (timed games only). */
export const ROUND_BREAK_MS = 20_000;
/** Bonus a No Mercy-style round winner scores for every player knocked out during the round. */
export const ELIMINATION_BONUS = 250;

const zeroStats = (): PlayerStats => ({
  cardsPlayed: 0,
  clashCalls: 0,
  clashPenalties: 0,
  eliminations: 0,
  roundsWon: 0,
});

/** Mutable transaction over a private copy of the state. */
class Tx {
  readonly events: GameEvent[] = [];
  constructor(
    public s: GameState,
    public readonly ctx: EngineContext,
  ) {}
  emit(e: GameEvent) {
    this.events.push(e);
  }
  get over() {
    return isRoundOver(this.s);
  }
}

// ───────────────────────────────────────────────────────────── public API

export function createMatch(setup: MatchSetup, ctx: EngineContext): ApplyResult {
  const n = setup.participants.length;
  if (n < 2 || n > 6) throw new EngineError('INVALID_ACTION', 'A match needs 2–6 players.');
  const state: GameState = {
    schema: 1,
    matchId: setup.matchId,
    rules: { ...setup.rules },
    players: setup.participants.map((p, seat) => ({
      ...p,
      seat,
      hand: [],
      eliminated: false,
      clashDeclared: false,
      roundWins: 0,
      points: 0,
      stats: zeroStats(),
      roundStats: zeroStats(),
    })),
    round: 0,
    dealer: ctx.rng.int(n),
    phase: 'PLAYER_TURN',
    current: 0,
    direction: 1,
    drawPile: [],
    discardPile: [],
    setAside: [],
    activeColor: null,
    pendingPenalty: null,
    pendingColor: null,
    pendingSwap: null,
    pendingChallenge: null,
    pendingRoulette: null,
    drawnCardId: null,
    clashVulnerable: null,
    deadline: null,
    version: 0,
    roundWinner: null,
    matchWinner: null,
    history: [],
    readySeats: [],
    stalls: 0,
    startedAt: ctx.now,
    roundStartedAt: ctx.now,
    finishedAt: null,
  };
  const tx = new Tx(state, ctx);
  startRound(tx, true);
  tx.s.version = 1;
  return { state: tx.s, events: tx.events };
}

/**
 * Apply one action. Pure: the input state is never mutated. Throws EngineError for illegal actions.
 */
export function applyAction(prev: GameState, action: Action, ctx: EngineContext): ApplyResult {
  if (prev.phase === 'MATCH_FINISHED') throw new EngineError('GAME_OVER', 'The match is over.');
  const tx = new Tx(structuredClone(prev), ctx);
  const s = tx.s;

  if (action.type !== 'timeout') {
    const p = s.players[action.seat];
    if (!p) throw new EngineError('INVALID_ACTION', 'Unknown seat.');
    if (p.eliminated && action.type !== 'round-ready') {
      throw new EngineError('ELIMINATED', 'Eliminated players cannot act.');
    }
  }

  // The CLASH! catch window closes as soon as another player begins their turn.
  const actor = action.type === 'timeout' ? s.current : action.seat;
  if (
    s.clashVulnerable !== null &&
    actor !== s.clashVulnerable &&
    (action.type === 'play' ||
      action.type === 'draw' ||
      action.type === 'pass' ||
      action.type === 'accept' ||
      action.type === 'challenge' ||
      action.type === 'timeout')
  ) {
    s.clashVulnerable = null;
  }

  switch (action.type) {
    case 'play':
      handlePlay(tx, action.seat, action.cardIds, action.color, action.swapTarget);
      break;
    case 'draw':
      requireActing(s, action.seat, ['PLAYER_TURN']);
      if (!getLegalSummary(s, action.seat).canDraw) {
        throw new EngineError('NOT_ALLOWED', 'You must play a card when you can.');
      }
      doDraw(tx, action.seat);
      break;
    case 'pass':
      requireActing(s, action.seat, ['AFTER_DRAW']);
      if (s.rules.forcedPlay) throw new EngineError('NOT_ALLOWED', 'Forced play: you must play the drawn card.');
      s.drawnCardId = null;
      setTurn(tx, nextSeat(s, action.seat), 'PLAYER_TURN');
      break;
    case 'choose-color':
      requireActing(s, action.seat, ['AWAITING_COLOR', 'AWAITING_ROULETTE']);
      assertColor(action.color);
      if (s.phase === 'AWAITING_COLOR') resolveColor(tx, action.color);
      else resolveRoulette(tx, action.color);
      break;
    case 'swap':
      requireActing(s, action.seat, ['AWAITING_SWAP']);
      resolveSwap(tx, action.seat, action.target);
      break;
    case 'challenge':
      requireActing(s, action.seat, ['AWAITING_CHALLENGE']);
      resolveChallenge(tx, true);
      break;
    case 'accept':
      requireActing(s, action.seat, ['DRAW_PENALTY', 'AWAITING_CHALLENGE']);
      if (s.phase === 'DRAW_PENALTY') acceptPenalty(tx);
      else resolveChallenge(tx, false);
      break;
    case 'declare-clash':
      declareClash(tx, action.seat);
      break;
    case 'catch-clash':
      catchClash(tx, action.seat, action.target);
      break;
    case 'round-ready':
      roundReady(tx, action.seat);
      break;
    case 'timeout':
      handleTimeout(tx);
      break;
    default:
      throw new EngineError('INVALID_ACTION', 'Unknown action.');
  }

  s.version = prev.version + 1;
  return { state: s, events: tx.events };
}

// ───────────────────────────────────────────────────────────── helpers

function requireActing(s: GameState, seat: number, phases: Phase[]) {
  if (isRoundOver(s)) throw new EngineError('INVALID_PHASE', 'The round is over.');
  if (seat !== s.current) throw new EngineError('NOT_YOUR_TURN', 'It is not your turn.');
  if (!phases.includes(s.phase)) throw new EngineError('INVALID_PHASE', `Not allowed during ${s.phase}.`);
}

function assertColor(color: string): asserts color is Color {
  if (!(COLORS as readonly string[]).includes(color)) throw new EngineError('INVALID_ACTION', 'Unknown colour.');
}

function setTurn(tx: Tx, seat: number, phase: Phase) {
  const s = tx.s;
  s.current = seat;
  s.phase = phase;
  s.deadline = s.rules.turnTimerSec > 0 ? tx.ctx.now + s.rules.turnTimerSec * 1000 : null;
  tx.emit({ type: 'turn-changed', seat, phase });
}

function bumpStat(tx: Tx, seat: number, key: keyof PlayerStats, by = 1) {
  const p = tx.s.players[seat]!;
  p.stats[key] += by;
  p.roundStats[key] += by;
}

function mostCommonColor(hand: Card[]): Color {
  const counts: Record<Color, number> = { red: 0, blue: 0, green: 0, yellow: 0 };
  for (const c of hand) if (c.color) counts[c.color]++;
  let best: Color = 'red';
  for (const c of COLORS) if (counts[c] > counts[best]) best = c;
  return best;
}

// ───────────────────────────────────────────────────────────── rounds

function startRound(tx: Tx, first: boolean) {
  const s = tx.s;
  const { rng } = tx.ctx;
  s.round += 1;
  if (!first) s.dealer = (s.dealer + 1) % s.players.length;

  // Build and shuffle the deck. Ids are random per round so they reveal nothing about card faces.
  const faces = shuffleInPlace(buildDeck(s.rules.deck), rng);
  const used = new Set<string>();
  const deck: Card[] = faces.map((f) => {
    let id: string;
    do id = randomToken(rng, 8);
    while (used.has(id));
    used.add(id);
    return { ...f, id };
  });

  for (const p of s.players) {
    p.hand = [];
    p.eliminated = false;
    p.clashDeclared = false;
    p.roundStats = zeroStats();
  }
  Object.assign(s, {
    drawPile: deck,
    discardPile: [],
    setAside: [],
    direction: 1,
    activeColor: null,
    pendingPenalty: null,
    pendingColor: null,
    pendingSwap: null,
    pendingChallenge: null,
    pendingRoulette: null,
    drawnCardId: null,
    clashVulnerable: null,
    roundWinner: null,
    readySeats: [],
    stalls: 0,
    roundStartedAt: tx.ctx.now,
  } satisfies Partial<GameState>);

  // Deal one card at a time, starting left of the dealer.
  for (let r = 0; r < s.rules.startingHandSize; r++) {
    for (let i = 1; i <= s.players.length; i++) {
      const seat = (s.dealer + i) % s.players.length;
      s.players[seat]!.hand.push(s.drawPile.pop()!);
    }
  }

  const firstSeat = nextSeat(s, s.dealer);
  let start: Card;
  if (s.rules.deck === 'classic') {
    // A Wild Draw Four start card goes back into the deck and a new card is turned.
    for (;;) {
      start = s.drawPile.pop()!;
      if (start.kind !== 'wild_draw4') break;
      s.drawPile.push(start);
      shuffleInPlace(s.drawPile, rng);
    }
    s.discardPile.push(start);
    s.activeColor = start.color;
    tx.emit({ type: 'round-started', round: s.round, dealer: s.dealer, first: firstSeat, startCard: start });
    switch (start.kind) {
      case 'wild':
        // The player left of the dealer names the colour, then plays as normal.
        s.pendingColor = { seat: firstSeat, cardIds: [], initial: true, wd4Legal: null };
        setTurn(tx, firstSeat, 'AWAITING_COLOR');
        return;
      case 'draw2':
        drawCards(tx, firstSeat, 2, 'penalty');
        tx.emit({ type: 'penalty-applied', seat: firstSeat, amount: 2 });
        tx.emit({ type: 'skipped', seats: [firstSeat] });
        setTurn(tx, nextSeat(s, firstSeat), 'PLAYER_TURN');
        return;
      case 'skip':
        tx.emit({ type: 'skipped', seats: [firstSeat] });
        setTurn(tx, nextSeat(s, firstSeat), 'PLAYER_TURN');
        return;
      case 'reverse':
        // The dealer goes first and play moves the other way.
        s.direction = -1;
        tx.emit({ type: 'direction-changed', direction: -1 });
        setTurn(tx, s.dealer, 'PLAYER_TURN');
        return;
      default:
        setTurn(tx, firstSeat, 'PLAYER_TURN');
        return;
    }
  }

  // No Mercy deck: action and wild cards are ignored; keep turning until a number card shows.
  for (;;) {
    start = s.drawPile.pop()!;
    s.discardPile.push(start);
    if (start.kind === 'number') break;
  }
  s.activeColor = start.color;
  tx.emit({ type: 'round-started', round: s.round, dealer: s.dealer, first: firstSeat, startCard: start });
  setTurn(tx, firstSeat, 'PLAYER_TURN');
}

function finishRound(tx: Tx, winner: number, reason: RoundSummary['reason']) {
  const s = tx.s;
  const w = s.players[winner]!;
  let points = 0;
  let knockedOut = 0;
  for (const p of s.players) {
    if (p.seat === winner) continue;
    if (p.eliminated) knockedOut++;
    else for (const c of p.hand) points += cardPoints(c);
  }
  if (s.rules.mercyElimination) points += knockedOut * ELIMINATION_BONUS;
  w.points += points;
  w.roundWins += 1;
  bumpStat(tx, winner, 'roundsWon');

  const summary: RoundSummary = {
    round: s.round,
    winner,
    reason,
    points,
    cardsRemaining: s.players.map((p) => p.hand.length),
    eliminated: s.players.map((p) => p.eliminated),
    stats: s.players.map((p) => ({ ...p.roundStats })),
  };
  s.history.push(summary);
  s.roundWinner = winner;
  s.pendingPenalty = null;
  s.pendingColor = null;
  s.pendingSwap = null;
  s.pendingChallenge = null;
  s.pendingRoulette = null;
  s.drawnCardId = null;
  s.clashVulnerable = null;
  tx.emit({ type: 'round-finished', summary });

  const need = matchWinsNeeded(s.rules.matchFormat);
  const matchOver = need !== null ? w.roundWins >= need : w.points >= s.rules.pointsTarget;
  if (matchOver) {
    s.phase = 'MATCH_FINISHED';
    s.matchWinner = winner;
    s.finishedAt = tx.ctx.now;
    s.deadline = null;
    tx.emit({ type: 'match-finished', winner, standings: computeStandings(s) });
  } else {
    s.phase = 'ROUND_FINISHED';
    s.readySeats = [];
    s.deadline = s.rules.turnTimerSec > 0 ? tx.ctx.now + ROUND_BREAK_MS : null;
  }
}

/** Final ranking: match winner first, then round wins, points, and fewest cards in the last round. */
export function computeStandings(s: GameState): number[] {
  const last = s.history[s.history.length - 1];
  return s.players
    .map((p) => p.seat)
    .sort((a, b) => {
      if (a === s.matchWinner) return -1;
      if (b === s.matchWinner) return 1;
      const pa = s.players[a]!;
      const pb = s.players[b]!;
      if (pb.roundWins !== pa.roundWins) return pb.roundWins - pa.roundWins;
      if (pb.points !== pa.points) return pb.points - pa.points;
      const ea = last?.eliminated[a] ? 1 : 0;
      const eb = last?.eliminated[b] ? 1 : 0;
      if (ea !== eb) return ea - eb;
      return (last?.cardsRemaining[a] ?? 0) - (last?.cardsRemaining[b] ?? 0);
    });
}

function roundReady(tx: Tx, seat: number) {
  const s = tx.s;
  if (s.phase !== 'ROUND_FINISHED') throw new EngineError('INVALID_PHASE', 'The round is still in progress.');
  if (!s.readySeats.includes(seat)) s.readySeats.push(seat);
  if (s.players.every((p) => s.readySeats.includes(p.seat))) startRound(tx, false);
}

// ───────────────────────────────────────────────────────────── drawing

function reshuffle(tx: Tx) {
  const s = tx.s;
  const top = s.discardPile.pop();
  const pool = [...s.discardPile, ...s.setAside];
  s.discardPile = top ? [top] : [];
  s.setAside = [];
  if (pool.length === 0) return;
  shuffleInPlace(pool, tx.ctx.rng);
  s.drawPile = pool.concat(s.drawPile);
  tx.emit({ type: 'deck-reshuffled', count: pool.length });
}

function drawOne(tx: Tx): Card | null {
  if (tx.s.drawPile.length === 0) reshuffle(tx);
  return tx.s.drawPile.pop() ?? null;
}

function afterHandChange(tx: Tx, seat: number) {
  const p = tx.s.players[seat]!;
  if (p.hand.length > 2 || p.hand.length === 0) p.clashDeclared = false;
  if (tx.s.clashVulnerable === seat && p.hand.length !== 1) tx.s.clashVulnerable = null;
}

/** Draw up to n cards (fewer only if every card is in someone's hand). Applies the mercy rule afterwards. */
function drawCards(tx: Tx, seat: number, n: number, reason: DrawReason): Card[] {
  const p = tx.s.players[seat]!;
  const got: Card[] = [];
  for (let i = 0; i < n; i++) {
    const c = drawOne(tx);
    if (!c) break;
    p.hand.push(c);
    got.push(c);
  }
  if (got.length) tx.emit({ type: 'cards-drawn', seat, count: got.length, reason, cards: got });
  afterHandChange(tx, seat);
  checkMercy(tx, seat);
  return got;
}

/** Mercy rule: a player who ever holds the threshold or more is knocked out; their hand is set aside. */
function checkMercy(tx: Tx, seat: number) {
  const s = tx.s;
  const p = s.players[seat]!;
  if (!s.rules.mercyElimination || p.eliminated || tx.over) return;
  if (p.hand.length < s.rules.mercyThreshold) return;
  const count = p.hand.length;
  s.setAside.push(...p.hand);
  p.hand = [];
  p.eliminated = true;
  p.clashDeclared = false;
  if (s.clashVulnerable === seat) s.clashVulnerable = null;
  bumpStat(tx, seat, 'eliminations');
  tx.emit({ type: 'player-eliminated', seat, cardCount: count });
  if (activeCount(s) === 1) finishRound(tx, activeSeats(s)[0]!, 'last_standing');
}

/**
 * Stalemate guard (not covered by the official rules): every card is in a hand, nothing can be drawn and
 * nobody has played for two full rotations. The round ends; the active player with the fewest cards wins
 * (ties: fewest points held, then lowest seat).
 */
function resolveStalemate(tx: Tx) {
  const s = tx.s;
  const handPoints = (seat: number) => s.players[seat]!.hand.reduce((a, c) => a + cardPoints(c), 0);
  const winner = activeSeats(s).sort((a, b) => {
    const d = s.players[a]!.hand.length - s.players[b]!.hand.length;
    return d !== 0 ? d : handPoints(a) - handPoints(b) || a - b;
  })[0]!;
  finishRound(tx, winner, 'stalemate');
}

function doDraw(tx: Tx, seat: number) {
  const s = tx.s;
  const p = s.players[seat]!;
  const handBefore = p.hand.length;
  let last: Card | null = null;
  if (s.rules.drawUntilPlayable) {
    const got: Card[] = [];
    for (;;) {
      const c = drawOne(tx);
      if (!c) break;
      p.hand.push(c);
      got.push(c);
      if (canPlayOnTop(s, c)) {
        last = c;
        break;
      }
    }
    if (got.length) tx.emit({ type: 'cards-drawn', seat, count: got.length, reason: 'draw', cards: got });
  } else {
    const got = drawOne(tx);
    if (got) {
      p.hand.push(got);
      tx.emit({ type: 'cards-drawn', seat, count: 1, reason: 'draw', cards: [got] });
      if (canPlayOnTop(s, got)) last = got;
    }
  }
  const drewNothing = p.hand.length === handBefore;
  afterHandChange(tx, seat);
  checkMercy(tx, seat);
  if (tx.over) return;
  if (p.eliminated) {
    setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
    return;
  }
  if (!last) {
    if (drewNothing && ++s.stalls >= activeCount(s) * 2) {
      resolveStalemate(tx);
      return;
    }
    setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
    return;
  }
  if (s.rules.forcedPlay) {
    playCards(tx, seat, [last], { auto: true });
    return;
  }
  s.drawnCardId = last.id;
  setTurn(tx, seat, 'AFTER_DRAW');
}

// ───────────────────────────────────────────────────────────── playing

function handlePlay(tx: Tx, seat: number, cardIds: string[], color?: Color, swapTarget?: number) {
  const s = tx.s;
  if (isRoundOver(s)) throw new EngineError('INVALID_PHASE', 'The round is over.');
  const p = s.players[seat]!;
  if (!Array.isArray(cardIds) || cardIds.length === 0) throw new EngineError('INVALID_ACTION', 'No card selected.');
  if (new Set(cardIds).size !== cardIds.length) throw new EngineError('INVALID_ACTION', 'Duplicate card.');
  const cards = cardIds.map((id) => {
    const c = p.hand.find((x) => x.id === id);
    if (!c) throw new EngineError('CARD_NOT_IN_HAND', 'That card is not in your hand.');
    return c;
  });
  const first = cards[0]!;
  if (cards.length > 1) {
    if (!s.rules.multiPlay) throw new EngineError('NOT_ALLOWED', 'Only one card per turn.');
    if (!cards.every((c) => isSameRank(c, first))) {
      throw new EngineError('ILLEGAL_CARD', 'Multiple cards must share the same number or symbol.');
    }
    if (s.phase === 'AFTER_DRAW') throw new EngineError('NOT_ALLOWED', 'Only the drawn card may be played.');
  }
  if (color !== undefined) assertColor(color);

  let jumpIn = false;
  if (seat !== s.current) {
    const legal = getLegalSummary(s, seat);
    if (!legal.jumpIn.includes(first.id)) throw new EngineError('NOT_YOUR_TURN', 'It is not your turn.');
    jumpIn = true;
  } else {
    switch (s.phase) {
      case 'PLAYER_TURN':
        if (!canPlayOnTop(s, first)) throw new EngineError('ILLEGAL_CARD', 'That card does not match.');
        break;
      case 'AFTER_DRAW':
        if (first.id !== s.drawnCardId || !canPlayOnTop(s, first)) {
          throw new EngineError('ILLEGAL_CARD', 'Only the card you just drew may be played.');
        }
        break;
      case 'DRAW_PENALTY':
        if (!canStack(s, first)) throw new EngineError('ILLEGAL_CARD', 'That card cannot be stacked.');
        break;
      default:
        throw new EngineError('INVALID_PHASE', `Cannot play during ${s.phase}.`);
    }
  }
  if (jumpIn) s.current = seat;
  playCards(tx, seat, cards, { color, swapTarget, jumpIn });
}

interface PlayOpts {
  color?: Color;
  swapTarget?: number;
  jumpIn?: boolean;
  auto?: boolean;
}

function playCards(tx: Tx, seat: number, cards: Card[], opts: PlayOpts) {
  const s = tx.s;
  const p = s.players[seat]!;
  const top = cards[cards.length - 1]!;
  const ids = new Set(cards.map((c) => c.id));

  // Wild Draw Four legality is judged on the hand before the play (colour match only).
  const wd4Legal =
    top.kind === 'wild_draw4' ? !p.hand.some((c) => !ids.has(c.id) && c.color === s.activeColor) : null;

  p.hand = p.hand.filter((c) => !ids.has(c.id));
  s.discardPile.push(...cards);
  s.drawnCardId = null;
  s.stalls = 0;
  bumpStat(tx, seat, 'cardsPlayed', cards.length);
  if (!isWild(top)) s.activeColor = top.color;
  tx.emit({ type: 'card-played', seat, cards, jumpIn: !!opts.jumpIn, auto: !!opts.auto });

  if (top.kind === 'discard_all') {
    const extra = p.hand.filter((c) => c.color === top.color);
    if (extra.length) {
      p.hand = p.hand.filter((c) => c.color !== top.color);
      // The extra cards go underneath the Discard All card, which stays on top.
      s.discardPile.splice(s.discardPile.length - 1, 0, ...extra);
      tx.emit({ type: 'discarded-all', seat, cards: extra });
    }
  }

  // CLASH! obligation: going down to one card by your own play without having called it.
  if (p.hand.length === 1) {
    if (!p.clashDeclared) s.clashVulnerable = seat;
  } else {
    afterHandChange(tx, seat);
  }

  if (p.hand.length === 0) {
    if (s.rules.finalDrawCardCounts && isDrawCard(top)) {
      // Classic: the next player still draws the cards so they count towards the winner's points.
      const target = nextSeat(s, seat);
      const amount = drawValue(top) * cards.length;
      drawCards(tx, target, amount, 'final-card');
      if (!tx.over) tx.emit({ type: 'penalty-applied', seat: target, amount });
    }
    if (!tx.over) finishRound(tx, seat, 'emptied_hand');
    return;
  }

  if (isWild(top) && top.kind !== 'wild_roulette') {
    if (opts.color) {
      s.activeColor = opts.color;
      tx.emit({ type: 'color-chosen', seat, color: opts.color });
    } else {
      s.pendingColor = { seat, cardIds: cards.map((c) => c.id), initial: false, wd4Legal };
      setTurn(tx, seat, 'AWAITING_COLOR');
      return;
    }
  }
  resolveEffects(tx, seat, cards, wd4Legal, opts.swapTarget);
}

function resolveColor(tx: Tx, color: Color) {
  const s = tx.s;
  const pc = s.pendingColor;
  if (!pc) throw new EngineError('INVALID_PHASE', 'No colour to choose.');
  s.activeColor = color;
  s.pendingColor = null;
  tx.emit({ type: 'color-chosen', seat: pc.seat, color });
  if (pc.initial) {
    setTurn(tx, pc.seat, 'PLAYER_TURN');
    return;
  }
  const cards = pc.cardIds.map((id) => s.discardPile.find((c) => c.id === id)!).filter(Boolean);
  resolveEffects(tx, pc.seat, cards, pc.wd4Legal);
}

function resolveEffects(tx: Tx, seat: number, cards: Card[], wd4Legal: boolean | null, swapTarget?: number) {
  const s = tx.s;
  const top = cards[cards.length - 1]!;
  const n = cards.length;
  const twoPlayers = activeCount(s) === 2;

  switch (top.kind) {
    case 'number': {
      if (top.value === 0 && s.rules.zeroRotate) {
        rotateHands(tx);
        if (tx.over) return;
        setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
        return;
      }
      if (top.value === 7 && s.rules.sevenSwap) {
        const eligible = activeSeats(s).filter((x) => x !== seat);
        if (eligible.length === 1) {
          swapHands(tx, seat, eligible[0]!, true);
        } else if (swapTarget !== undefined && eligible.includes(swapTarget)) {
          swapHands(tx, seat, swapTarget, false);
        } else {
          s.pendingSwap = { seat };
          tx.emit({ type: 'swap-pending', seat });
          setTurn(tx, seat, 'AWAITING_SWAP');
          return;
        }
        if (tx.over) return;
        setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
        return;
      }
      setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
      return;
    }
    case 'skip': {
      const skipped: number[] = [];
      let t = seat;
      for (let i = 0; i < n; i++) {
        t = nextSeat(s, t);
        skipped.push(t);
      }
      tx.emit({ type: 'skipped', seats: skipped });
      setTurn(tx, nextSeat(s, t), 'PLAYER_TURN');
      return;
    }
    case 'reverse': {
      if (n % 2 === 1) {
        s.direction = s.direction === 1 ? -1 : 1;
        tx.emit({ type: 'direction-changed', direction: s.direction });
      }
      if (twoPlayers) {
        // With two players a Reverse acts like a Skip: the same player goes again.
        tx.emit({ type: 'skipped', seats: [nextSeat(s, seat)] });
        setTurn(tx, seat, 'PLAYER_TURN');
      } else {
        setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
      }
      return;
    }
    case 'skip_all': {
      tx.emit({ type: 'skipped', seats: activeSeats(s).filter((x) => x !== seat) });
      setTurn(tx, seat, 'PLAYER_TURN');
      return;
    }
    case 'wild_roulette': {
      const victim = nextSeat(s, seat);
      s.pendingRoulette = { attacker: seat, chooser: victim };
      setTurn(tx, victim, 'AWAITING_ROULETTE');
      return;
    }
    case 'draw2':
    case 'draw4':
    case 'wild_draw4':
    case 'wild_reverse_draw4':
    case 'wild_draw6':
    case 'wild_draw10': {
      let selfHit = false;
      if (top.kind === 'wild_reverse_draw4' && n % 2 === 1) {
        s.direction = s.direction === 1 ? -1 : 1;
        tx.emit({ type: 'direction-changed', direction: s.direction });
        // Two players: the reverse skips the opponent, so the player who played it must draw (or stack back).
        selfHit = twoPlayers;
      }
      const amount = drawValue(top) * n;
      const target = selfHit ? seat : nextSeat(s, seat);
      if (stackingEnabledFor(s, top)) {
        if (s.pendingPenalty) {
          s.pendingPenalty.amount += amount;
          s.pendingPenalty.lastValue = drawValue(top);
        } else {
          s.pendingPenalty = { amount, lastValue: drawValue(top), sourceSeat: seat };
        }
        tx.emit({ type: 'penalty-stacked', seat, amount: s.pendingPenalty.amount });
        setTurn(tx, target, 'DRAW_PENALTY');
        return;
      }
      if (top.kind === 'wild_draw4' && s.rules.wildDrawFourChallenge && !selfHit) {
        s.pendingChallenge = { offender: seat, challenger: target, wasLegal: wd4Legal ?? true, amount };
        setTurn(tx, target, 'AWAITING_CHALLENGE');
        return;
      }
      drawCards(tx, target, amount, 'penalty');
      if (tx.over) return;
      tx.emit({ type: 'penalty-applied', seat: target, amount });
      tx.emit({ type: 'skipped', seats: [target] });
      setTurn(tx, nextSeat(s, target), 'PLAYER_TURN');
      return;
    }
    case 'discard_all':
    case 'wild':
    default:
      setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
  }
}

function acceptPenalty(tx: Tx) {
  const s = tx.s;
  const pp = s.pendingPenalty;
  if (!pp) throw new EngineError('INVALID_PHASE', 'There is no penalty to accept.');
  const victim = s.current;
  s.pendingPenalty = null;
  drawCards(tx, victim, pp.amount, 'penalty');
  if (tx.over) return;
  tx.emit({ type: 'penalty-applied', seat: victim, amount: pp.amount });
  tx.emit({ type: 'skipped', seats: [victim] });
  setTurn(tx, nextSeat(s, victim), 'PLAYER_TURN');
}

function resolveChallenge(tx: Tx, challenge: boolean) {
  const s = tx.s;
  const pc = s.pendingChallenge;
  if (!pc) throw new EngineError('INVALID_PHASE', 'There is nothing to challenge.');
  s.pendingChallenge = null;
  if (!challenge) {
    drawCards(tx, pc.challenger, pc.amount, 'penalty');
    if (tx.over) return;
    tx.emit({ type: 'penalty-applied', seat: pc.challenger, amount: pc.amount });
    tx.emit({ type: 'skipped', seats: [pc.challenger] });
    setTurn(tx, nextSeat(s, pc.challenger), 'PLAYER_TURN');
    return;
  }
  tx.emit({ type: 'challenge-issued', challenger: pc.challenger, offender: pc.offender });
  // The challenged player shows their hand to the challenger only.
  tx.emit({
    type: 'hand-revealed',
    to: pc.challenger,
    seat: pc.offender,
    cards: s.players[pc.offender]!.hand.map((c) => ({ ...c })),
  });
  const guilty = !pc.wasLegal;
  tx.emit({ type: 'challenge-result', challenger: pc.challenger, offender: pc.offender, guilty });
  if (guilty) {
    drawCards(tx, pc.offender, pc.amount, 'challenge');
    if (tx.over) return;
    tx.emit({ type: 'penalty-applied', seat: pc.offender, amount: pc.amount });
    // The successful challenger takes their turn as normal.
    setTurn(tx, s.players[pc.challenger]!.eliminated ? nextSeat(s, pc.challenger) : pc.challenger, 'PLAYER_TURN');
  } else {
    drawCards(tx, pc.challenger, pc.amount + 2, 'challenge');
    if (tx.over) return;
    tx.emit({ type: 'penalty-applied', seat: pc.challenger, amount: pc.amount + 2 });
    tx.emit({ type: 'skipped', seats: [pc.challenger] });
    setTurn(tx, nextSeat(s, pc.challenger), 'PLAYER_TURN');
  }
}

function resolveRoulette(tx: Tx, color: Color) {
  const s = tx.s;
  const pr = s.pendingRoulette;
  if (!pr) throw new EngineError('INVALID_PHASE', 'No roulette in progress.');
  s.pendingRoulette = null;
  const victim = pr.chooser;
  const p = s.players[victim]!;
  s.activeColor = color;
  tx.emit({ type: 'color-chosen', seat: victim, color });
  // Reveal cards one at a time until the chosen colour appears (wild cards never count).
  const revealed: Card[] = [];
  for (;;) {
    const c = drawOne(tx);
    if (!c) break;
    revealed.push(c);
    if (!isWild(c) && c.color === color) break;
  }
  p.hand.push(...revealed);
  tx.emit({ type: 'cards-revealed', seat: victim, cards: revealed, color });
  if (revealed.length) {
    tx.emit({ type: 'cards-drawn', seat: victim, count: revealed.length, reason: 'roulette', cards: revealed });
  }
  afterHandChange(tx, victim);
  checkMercy(tx, victim);
  if (tx.over) return;
  tx.emit({ type: 'skipped', seats: [victim] });
  setTurn(tx, nextSeat(s, victim), 'PLAYER_TURN');
}

// ───────────────────────────────────────────────────────────── 0 and 7

/** Every active player's hand moves simultaneously to the next active player in the direction of play. */
function rotateHands(tx: Tx) {
  const s = tx.s;
  const seats = activeSeats(s);
  if (seats.length < 2) return;
  const before = new Map(seats.map((seat) => [seat, s.players[seat]!.hand]));
  for (const seat of seats) {
    const receiver = nextSeat(s, seat);
    s.players[receiver]!.hand = before.get(seat)!;
  }
  for (const seat of seats) s.players[seat]!.clashDeclared = false;
  s.clashVulnerable = null;
  tx.emit({ type: 'hands-rotated', direction: s.direction, seats });
  for (const seat of seats) checkMercy(tx, seat);
}

function swapHands(tx: Tx, a: number, b: number, auto: boolean) {
  const s = tx.s;
  const pa = s.players[a]!;
  const pb = s.players[b]!;
  [pa.hand, pb.hand] = [pb.hand, pa.hand];
  pa.clashDeclared = false;
  pb.clashDeclared = false;
  s.clashVulnerable = null;
  tx.emit({ type: 'hands-swapped', a, b, auto });
  checkMercy(tx, a);
  checkMercy(tx, b);
}

function resolveSwap(tx: Tx, seat: number, target: number) {
  const s = tx.s;
  if (!Number.isInteger(target) || target === seat || !s.players[target] || s.players[target]!.eliminated) {
    throw new EngineError('INVALID_TARGET', 'Choose an active opponent.');
  }
  s.pendingSwap = null;
  swapHands(tx, seat, target, false);
  if (tx.over) return;
  setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
}

// ───────────────────────────────────────────────────────────── CLASH!

function declareClash(tx: Tx, seat: number) {
  const s = tx.s;
  if (!canDeclareClash(s, seat)) throw new EngineError('NOT_ALLOWED', 'You cannot call CLASH! right now.');
  s.players[seat]!.clashDeclared = true;
  if (s.clashVulnerable === seat) s.clashVulnerable = null;
  bumpStat(tx, seat, 'clashCalls');
  tx.emit({ type: 'clash-declared', seat });
}

function catchClash(tx: Tx, seat: number, target: number) {
  const s = tx.s;
  if (isRoundOver(s)) throw new EngineError('INVALID_PHASE', 'The round is over.');
  if (target === seat || s.clashVulnerable !== target) {
    throw new EngineError('INVALID_TARGET', 'That player cannot be caught.');
  }
  s.clashVulnerable = null;
  bumpStat(tx, target, 'clashPenalties');
  tx.emit({ type: 'clash-caught', seat: target, by: seat, penalty: s.rules.clashPenalty });
  drawCards(tx, target, s.rules.clashPenalty, 'clash');
}

// ───────────────────────────────────────────────────────────── timeouts

/**
 * Resolve the pending decision with a safe, legal default. Only valid once the deadline has passed.
 *  - Turn: draw (then pass if allowed); under forced play, play a legal card.
 *  - After drawing: pass.   - Penalty: accept.   - Challenge: decline (accept the draw).
 *  - Colour / roulette colour: most common colour in hand.   - Swap: the opponent with the fewest cards.
 *  - Between rounds: start the next round.
 */
function handleTimeout(tx: Tx) {
  const s = tx.s;
  if (s.deadline === null || tx.ctx.now < s.deadline) {
    throw new EngineError('NOT_ALLOWED', 'The deadline has not passed.');
  }
  const seat = s.current;
  if (s.phase === 'ROUND_FINISHED') {
    startRound(tx, false);
    return;
  }
  tx.emit({ type: 'timeout', seat, phase: s.phase });
  autoResolve(tx, seat);
}

/** Make default decisions for `seat` until the game no longer waits on them (bounded). */
export function autoResolveSeat(state: GameState, ctx: EngineContext): ApplyResult {
  const tx = new Tx(structuredClone(state), ctx);
  autoResolve(tx, state.current);
  tx.s.version = state.version + 1;
  return { state: tx.s, events: tx.events };
}

function autoResolve(tx: Tx, seat: number) {
  const s = tx.s;
  for (let step = 0; step < 8 && !tx.over && s.current === seat; step++) {
    // Follow-up decisions (colour, swap, after-draw) are resolved too, but never a fresh turn.
    if (step > 0 && s.phase === 'PLAYER_TURN') return;
    const p = s.players[seat]!;
    switch (s.phase) {
      case 'PLAYER_TURN': {
        const legal = getLegalSummary(s, seat);
        if (legal.canDraw) {
          doDraw(tx, seat);
          continue;
        }
        const card = pickDefaultCard(s, legal.playable);
        playCards(tx, seat, [card], { auto: true });
        continue;
      }
      case 'AFTER_DRAW':
        s.drawnCardId = null;
        setTurn(tx, nextSeat(s, seat), 'PLAYER_TURN');
        return;
      case 'DRAW_PENALTY':
        acceptPenalty(tx);
        return;
      case 'AWAITING_CHALLENGE':
        resolveChallenge(tx, false);
        return;
      case 'AWAITING_COLOR':
        resolveColor(tx, mostCommonColor(p.hand));
        continue;
      case 'AWAITING_ROULETTE':
        resolveRoulette(tx, mostCommonColor(p.hand));
        return;
      case 'AWAITING_SWAP': {
        const target = activeSeats(s)
          .filter((x) => x !== seat)
          .sort((a, b) => s.players[a]!.hand.length - s.players[b]!.hand.length)[0]!;
        resolveSwap(tx, seat, target);
        return;
      }
      default:
        return;
    }
  }
}

/** Default card for forced auto-play: a non-wild matching card if possible, else the first legal card. */
function pickDefaultCard(s: GameState, playable: string[]): Card {
  const hand = s.players[s.current]!.hand;
  const cards = playable.map((id) => hand.find((c) => c.id === id)!);
  return cards.find((c) => !isWild(c)) ?? cards[0]!;
}

export { topCard };
