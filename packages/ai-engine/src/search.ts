import { COLORS, buildDeck, isWild, type Card, type CardFace, type Color } from '@card-clash/game-config';
import {
  applyAction,
  listLegalActions,
  shuffleInPlace,
  type Action,
  type GameState,
  type PlayerView,
  type Rng,
} from '@card-clash/game-engine';
import type { BotMemory } from './memory';

const key = (c: CardFace) => `${c.kind}|${c.color ?? '-'}|${c.value ?? '-'}`;

function removeFaces(pool: CardFace[], remove: CardFace[]): boolean {
  for (const r of remove) {
    const k = key(r);
    const i = pool.findIndex((c) => key(c) === k);
    if (i < 0) return false;
    pool.splice(i, 1);
  }
  return true;
}

export function mostCommonColor(hand: CardFace[]): Color {
  const counts: Record<Color, number> = { red: 0, blue: 0, green: 0, yellow: 0 };
  for (const c of hand) if (c.color) counts[c.color]++;
  let best: Color = COLORS[0];
  for (const c of COLORS) if (counts[c] > counts[best]) best = c;
  return best;
}

/**
 * Build one full game state consistent with everything the bot legally knows: its own hand, public card
 * counts, the visible discard pile and its memory. Opponents' hidden cards are sampled from the unseen pool,
 * avoiding colours an opponent has shown they lack. Returns null if the information is inconsistent.
 */
export function determinize(view: PlayerView, memory: BotMemory | null, rng: Rng): GameState | null {
  const pool = buildDeck(view.rules.deck);
  if (!removeFaces(pool, view.hand)) return null;

  let knownDiscard: CardFace[] = view.discardTop;
  if (memory?.discardComplete && memory.discard.length === view.discardCount) {
    const top = memory.discard[memory.discard.length - 1];
    const vTop = view.discardTop[view.discardTop.length - 1];
    if (top && vTop && key(top) === key(vTop)) knownDiscard = memory.discard;
  }
  if (!removeFaces(pool, knownDiscard)) {
    knownDiscard = view.discardTop;
    const fresh = buildDeck(view.rules.deck);
    removeFaces(fresh, view.hand);
    if (!removeFaces(fresh, knownDiscard)) return null;
    pool.length = 0;
    pool.push(...fresh);
  }

  const opponents = view.players.filter((p) => p.seat !== view.mySeat);
  const needed =
    opponents.reduce((a, p) => a + p.cardCount, 0) +
    view.drawCount +
    view.setAsideCount +
    (view.discardCount - knownDiscard.length);
  if (needed !== pool.length) return null;

  shuffleInPlace(pool, rng);
  let n = 0;
  const mk = (f: CardFace): Card => ({ ...f, id: `s${n++}` });
  const takeFor = (seat: number, count: number): Card[] => {
    const out: Card[] = [];
    for (let i = 0; i < count; i++) {
      // Prefer cards of colours the opponent is not known to lack.
      let idx = memory ? pool.findIndex((c) => !c.color || !memory.lacks(seat, c.color)) : 0;
      if (idx < 0) idx = 0;
      out.push(mk(pool.splice(idx, 1)[0]!));
    }
    return out;
  };
  const hands = new Map<number, Card[]>();
  for (const p of opponents) hands.set(p.seat, takeFor(p.seat, p.cardCount));
  const setAside = pool.splice(0, view.setAsideCount).map(mk);
  const discardFill = pool.splice(0, view.discardCount - knownDiscard.length).map(mk);
  const drawPile = pool.map(mk);

  return {
    schema: 1,
    matchId: view.matchId,
    rules: { ...view.rules, turnTimerSec: 0 },
    players: view.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      isBot: true,
      seat: p.seat,
      hand: p.seat === view.mySeat ? view.hand.map((c) => ({ ...c })) : hands.get(p.seat)!,
      eliminated: p.eliminated,
      clashDeclared: true,
      roundWins: p.roundWins,
      points: p.points,
      stats: { cardsPlayed: 0, clashCalls: 0, clashPenalties: 0, eliminations: 0, roundsWon: 0 },
      roundStats: { cardsPlayed: 0, clashCalls: 0, clashPenalties: 0, eliminations: 0, roundsWon: 0 },
    })),
    round: view.round,
    dealer: view.dealer,
    phase: view.phase,
    current: view.current,
    direction: view.direction,
    drawPile,
    discardPile: [...discardFill, ...knownDiscard.map((f, i) => ({ ...f, id: `k${i}` }))],
    setAside,
    activeColor: view.activeColor,
    pendingPenalty: view.pendingPenalty ? { ...view.pendingPenalty, sourceSeat: view.current } : null,
    pendingColor: null,
    pendingSwap: null,
    pendingChallenge: null,
    pendingRoulette: null,
    drawnCardId: view.drawnCardId,
    clashVulnerable: null,
    deadline: null,
    version: view.version,
    roundWinner: null,
    matchWinner: null,
    history: [],
    readySeats: [],
    stalls: 0,
    startedAt: view.startedAt,
    roundStartedAt: view.roundStartedAt,
    finishedAt: null,
  };
}

/** Cheap greedy policy used inside rollouts (full information of the sampled world). */
export function quickPolicy(state: GameState, seat: number, rng: Rng): Action | null {
  const acts = listLegalActions(state, seat).filter(
    (a) => a.type !== 'catch-clash' && a.type !== 'declare-clash' && a.type !== 'round-ready',
  );
  if (!acts.length) return null;
  const hand = state.players[seat]!.hand;
  const colorAct = acts.find((a) => a.type === 'choose-color');
  if (colorAct) return { type: 'choose-color', seat, color: mostCommonColor(hand) };
  const swaps = acts.filter((a): a is Extract<Action, { type: 'swap' }> => a.type === 'swap');
  if (swaps.length) {
    return swaps.sort((a, b) => state.players[a.target]!.hand.length - state.players[b.target]!.hand.length)[0]!;
  }
  const plays = acts.filter((a): a is Extract<Action, { type: 'play' }> => a.type === 'play' && a.cardIds.length === 1);
  if (plays.length) {
    const nonWild = plays.filter((a) => {
      const c = hand.find((x) => x.id === a.cardIds[0]);
      return c && !isWild(c);
    });
    const pick = nonWild.length ? nonWild : plays;
    return pick[rng.int(pick.length)]!;
  }
  return acts.find((a) => a.type === 'accept') ?? acts.find((a) => a.type === 'draw') ?? acts.find((a) => a.type === 'pass') ?? acts[0]!;
}

/** Score a sampled world from `seat`'s perspective after a rollout. Higher is better. */
function evaluate(state: GameState, seat: number): number {
  if (state.roundWinner !== null) return state.roundWinner === seat ? 100 : -60;
  const me = state.players[seat]!;
  if (me.eliminated) return -100;
  const opp = state.players.filter((p) => p.seat !== seat && !p.eliminated).map((p) => p.hand.length);
  const minOpp = opp.length ? Math.min(...opp) : 0;
  const avgOpp = opp.length ? opp.reduce((a, b) => a + b, 0) / opp.length : 0;
  return avgOpp * 0.6 + minOpp * 0.6 - me.hand.length * 1.6;
}

export interface SearchOptions {
  samples: number;
  depth: number;
}

/**
 * Monte Carlo evaluation of candidate actions over determinized worlds. Returns the mean rollout score per
 * candidate (same order), or null when determinization fails.
 */
export function evaluateCandidates(
  view: PlayerView,
  memory: BotMemory | null,
  candidates: Action[],
  rng: Rng,
  opts: SearchOptions,
): number[] | null {
  const totals = candidates.map(() => 0);
  let worlds = 0;
  for (let k = 0; k < opts.samples; k++) {
    const world = determinize(view, memory, rng);
    if (!world) return null;
    worlds++;
    candidates.forEach((action, i) => {
      let res: GameState;
      try {
        res = applyAction(world, action, { rng, now: 0 }).state;
      } catch {
        totals[i]! += -1000;
        return;
      }
      for (let d = 0; d < opts.depth && res.roundWinner === null && res.phase !== 'MATCH_FINISHED'; d++) {
        const a = quickPolicy(res, res.current, rng);
        if (!a) break;
        try {
          res = applyAction(res, a, { rng, now: 0 }).state;
        } catch {
          break;
        }
      }
      totals[i]! += evaluate(res, view.mySeat);
    });
  }
  return worlds ? totals.map((t) => t / worlds) : null;
}
