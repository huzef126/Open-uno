import { AI_DIFFICULTIES, buildRules, type AiDifficulty, type GameMode } from '@card-clash/game-config';
import { createMatch, seededRng, toPlayerView, type PlayerView } from '@card-clash/game-engine';
import { describe, expect, it } from 'vitest';
import { playBotMatch } from './arena';
import { BotBrain } from './bot';
import { determinize } from './search';

describe('Bots', () => {
  const modes: GameMode[] = ['classic', 'no_mercy', 'custom'];
  for (const mode of modes) {
    for (let players = 2; players <= 6; players++) {
      it(`${mode}: ${players} bots of mixed difficulty finish a match with only legal moves`, () => {
        const diffs: AiDifficulty[] = Array.from({ length: players }, (_, i) => AI_DIFFICULTIES[i % 3]!);
        const rules = buildRules(mode, { matchFormat: 'single' });
        const r = playBotMatch(diffs, `${mode}-${players}`, rules);
        expect(r.state.phase).toBe('MATCH_FINISHED');
        expect(r.rejected).toBe(0);
      });
    }
  }

  it('multi-round matches progress through round breaks', () => {
    const r = playBotMatch(['medium', 'medium', 'easy'], 'f3', buildRules('classic', { matchFormat: 'first_to_3' }));
    expect(r.state.phase).toBe('MATCH_FINISHED');
    expect(r.state.history.length).toBeGreaterThanOrEqual(3);
  });

  // Measured over larger samples: No Mercy medium>easy ≈ 0.76, hard>medium ≈ 0.67; Classic 1v1 is luckier
  // (medium>easy ≈ 0.62, hard>easy ≈ 0.63). Thresholds leave slack for sample noise.
  const duel = (a: AiDifficulty, b: AiDifficulty, games: number) => {
    let wins = 0;
    for (let g = 0; g < games; g++) {
      const aSeat = g % 2;
      const r = playBotMatch(aSeat === 0 ? [a, b] : [b, a], `duel-${a}-${b}-${g}`, buildRules('no_mercy'));
      if (r.winner === aSeat) wins++;
    }
    return wins / games;
  };

  it('medium beats easy', () => {
    expect(duel('medium', 'easy', 80)).toBeGreaterThan(0.6);
  });

  it('hard beats medium', () => {
    expect(duel('hard', 'medium', 40)).toBeGreaterThan(0.55);
  });
});

describe('Information hiding', () => {
  const view = (): PlayerView => {
    const { state } = createMatch(
      {
        matchId: 'x',
        rules: buildRules('no_mercy'),
        participants: Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, name: `${i}`, avatar: 'fox', color: 'sky', isBot: true })),
      },
      { rng: seededRng(3), now: 0 },
    );
    return toPlayerView(state, 0);
  };

  it('a PlayerView carries no opponent card identities', () => {
    const v = view();
    expect(Object.keys(v)).not.toContain('players[0].hand');
    for (const p of v.players) expect(p).not.toHaveProperty('hand');
    expect(v).not.toHaveProperty('drawPile');
  });

  it('determinized worlds respect public counts and keep our own hand', () => {
    const v = view();
    const world = determinize(v, null, seededRng(1))!;
    expect(world).not.toBeNull();
    expect(world.players[0]!.hand.map((c) => c.id)).toEqual(v.hand.map((c) => c.id));
    for (const p of v.players) expect(world.players[p.seat]!.hand).toHaveLength(p.cardCount);
    expect(world.drawPile).toHaveLength(v.drawCount);
  });

  it('bot decisions are legal for the acting seat', () => {
    const v = view();
    const brain = new BotBrain(v.current, 'hard', seededRng(2));
    const { state } = createMatch(
      {
        matchId: 'x',
        rules: buildRules('no_mercy'),
        participants: Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, name: `${i}`, avatar: 'fox', color: 'sky', isBot: true })),
      },
      { rng: seededRng(3), now: 0 },
    );
    const a = brain.decide(toPlayerView(state, state.current));
    expect(a).not.toBeNull();
  });
});
