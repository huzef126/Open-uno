/* Random full-match simulator used by tests and diagnostics (not part of the public package API). */
import type { RuleSet } from '@card-clash/game-config';
import { applyAction, createMatch } from './engine';
import { checkInvariants } from './invariants';
import { listLegalActions } from './legal';
import { seededRng, type Rng } from './rng';
import type { Action, GameEvent, GameState } from './types';
import { projectEvent } from './views';

export interface SimulationResult {
  state: GameState;
  actions: number;
  kinds: Set<string>;
}

/** Play a full match with uniformly random legal actions (plus random catches, jump-ins and timeouts). */
export function simulate(rules: RuleSet, players: number, seed: number | string, maxActions = 20_000): SimulationResult {
  const rng: Rng = seededRng(seed);
  let now = 1_000_000;
  let { state } = createMatch(
    {
      matchId: `sim-${seed}`,
      rules,
      participants: Array.from({ length: players }, (_, i) => ({
        id: `p${i}`,
        name: `P${i}`,
        avatar: 'fox',
        color: 'sky',
        isBot: false,
      })),
    },
    { rng, now },
  );
  let actions = 0;
  const kinds = new Set<string>();
  while (state.phase !== 'MATCH_FINISHED' && actions < maxActions) {
    now += 500;
    let action: Action | undefined;
    const roll = rng.int(100);
    if (roll < 4 && state.deadline !== null) {
      now = Math.max(now, state.deadline);
      action = { type: 'timeout' };
    } else if (state.phase === 'ROUND_FINISHED') {
      const seat = state.players.find((p) => !state.readySeats.includes(p.seat))!.seat;
      action = { type: 'round-ready', seat };
    } else {
      // Occasionally let a non-acting player try an out-of-turn action (catch / jump-in).
      const others = state.players.filter((p) => p.seat !== state.current && !p.eliminated);
      const outOfTurn =
        roll < 15
          ? others.flatMap((p) =>
              listLegalActions(state, p.seat).filter((a) => a.type === 'catch-clash' || a.type === 'play'),
            )
          : [];
      let pool = outOfTurn.length ? outOfTurn : listLegalActions(state, state.current);
      // Players usually play when they can (purely random drawing makes hands grow without bound).
      const plays = pool.filter((a) => a.type === 'play');
      if (plays.length && rng.int(100) < 85) pool = plays;
      action = pool[rng.int(pool.length)];
    }
    if (!action) throw new Error(`no legal action in ${state.phase} for seat ${state.current}`);
    const res = applyAction(state, action, { rng, now });
    for (const e of res.events) {
      kinds.add(e.type);
      assertPrivacy(e, state);
    }
    state = res.state;
    actions++;
    const errs = checkInvariants(state);
    if (errs.length) throw new Error(`seed ${seed} action ${actions} ${JSON.stringify(action)}: ${errs.join('; ')}`);
  }
  return { state, actions, kinds };
}

/** Private card identities must never be projected to anyone but their owner. */
function assertPrivacy(e: GameEvent, state: GameState) {
  if (e.type === 'cards-drawn') {
    for (const p of state.players) {
      if (p.seat === e.seat) continue;
      const pe = projectEvent(e, p.seat);
      if (pe && pe.type === 'cards-drawn' && pe.cards.length) throw new Error('drawn cards leaked to opponent');
    }
    const spec = projectEvent(e, null);
    if (spec && spec.type === 'cards-drawn' && spec.cards.length) throw new Error('drawn cards leaked to spectator');
  }
  if (e.type === 'hand-revealed') {
    for (const p of state.players) {
      if (p.seat !== e.to && projectEvent(e, p.seat)) throw new Error('revealed hand leaked');
    }
    if (projectEvent(e, null)) throw new Error('revealed hand leaked to spectator');
  }
}
