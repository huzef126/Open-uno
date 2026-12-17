import { buildRules, type AiDifficulty, type RuleSet } from '@card-clash/game-config';
import {
  applyAction,
  checkInvariants,
  createMatch,
  projectEvent,
  seededRng,
  shuffleInPlace,
  toPlayerView,
  type GameEvent,
  type GameState,
} from '@card-clash/game-engine';
import { BotBrain } from './bot';

export interface BotMatchResult {
  winner: number;
  state: GameState;
  actions: number;
  rejected: number;
}

/**
 * Play a full match between bots that only ever see their own PlayerView. Used to verify that bots never
 * attempt illegal moves and to compare difficulty levels.
 */
export function playBotMatch(
  difficulties: AiDifficulty[],
  seed: number | string,
  rules: RuleSet = buildRules('classic'),
  maxActions = 30_000,
): BotMatchResult {
  const rng = seededRng(`arena-${seed}`);
  let now = 0;
  const created = createMatch(
    {
      matchId: `arena-${seed}`,
      rules: { ...rules, turnTimerSec: 0 },
      participants: difficulties.map((d, i) => ({
        id: `bot${i}`,
        name: `${d}-${i}`,
        avatar: 'robot',
        color: 'slate',
        isBot: true,
      })),
    },
    { rng, now },
  );
  const brains = difficulties.map((d, i) => new BotBrain(i, d, seededRng(`${seed}-brain-${i}`)));
  const broadcast = (evs: GameEvent[]) => {
    for (const b of brains) {
      b.observe(evs.map((e) => projectEvent(e, b.seat)).filter((e): e is GameEvent => e !== null));
    }
  };
  let state = created.state;
  broadcast(created.events);

  let actions = 0;
  let rejected = 0;
  while (state.phase !== 'MATCH_FINISHED' && actions < maxActions) {
    now += 1000;
    // Out-of-turn reactions (catching, self-calls, jump-ins) in random order.
    const order = shuffleInPlace(
      state.players.map((p) => p.seat),
      rng,
    );
    for (const seat of order) {
      if (state.phase === 'ROUND_FINISHED' || state.phase === 'MATCH_FINISHED') break;
      if (state.players[seat]!.eliminated) continue;
      const a = brains[seat]!.react(toPlayerView(state, seat));
      if (!a) continue;
      try {
        const res = applyAction(state, a, { rng, now });
        state = res.state;
        broadcast(res.events);
        actions++;
      } catch {
        rejected++;
      }
    }
    if (state.phase === 'MATCH_FINISHED') break;

    const seats =
      state.phase === 'ROUND_FINISHED'
        ? state.players.filter((p) => !state.readySeats.includes(p.seat)).map((p) => p.seat)
        : [state.current];
    for (const seat of seats) {
      const action = brains[seat]!.decide(toPlayerView(state, seat));
      if (!action) throw new Error(`bot ${seat} had no move in ${state.phase}`);
      const res = applyAction(state, action, { rng, now });
      state = res.state;
      broadcast(res.events);
      actions++;
      const errs = checkInvariants(state);
      if (errs.length) throw new Error(errs.join('; '));
    }
  }
  return { winner: state.matchWinner ?? -1, state, actions, rejected };
}
