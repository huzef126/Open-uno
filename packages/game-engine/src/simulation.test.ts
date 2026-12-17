import { buildRules, validateRuleSet, type GameMode } from '@card-clash/game-config';
import { describe, expect, it } from 'vitest';
import { seededRng } from './rng';
import { simulate } from './simulate';
import type { GameState } from './types';
import { toPlayerView, toPublicView } from './views';

function assertNoHiddenCards(state: GameState) {
  const pub = JSON.stringify(toPublicView(state));
  for (const p of state.players) for (const c of p.hand) expect(pub).not.toContain(c.id);
  for (const c of state.drawPile) expect(pub).not.toContain(c.id);
  for (const viewer of state.players) {
    const view = JSON.stringify(toPlayerView(state, viewer.seat));
    for (const p of state.players) {
      if (p.seat === viewer.seat) continue;
      for (const c of p.hand) expect(view).not.toContain(c.id);
    }
  }
}

const MODES: GameMode[] = ['classic', 'no_mercy', 'custom'];

describe('Full-match simulations', () => {
  for (const mode of MODES) {
    for (let players = 2; players <= 6; players++) {
      it(`${mode} with ${players} players finishes with all invariants intact`, () => {
        for (let seed = 1; seed <= 6; seed++) {
          const rules = buildRules(mode, { matchFormat: seed % 2 ? 'single' : 'first_to_2' });
          const { state } = simulate(rules, players, seed * 31 + players);
          expect(state.phase).toBe('MATCH_FINISHED');
          expect(state.matchWinner).not.toBeNull();
          assertNoHiddenCards(state);
        }
      });
    }
  }

  it('first-to-3 and points matches terminate', () => {
    const a = simulate(buildRules('classic', { matchFormat: 'first_to_3' }), 3, 7);
    expect(a.state.players.some((p) => p.roundWins === 3)).toBe(true);
    const b = simulate(buildRules('classic', { matchFormat: 'points' }), 4, 8, 60_000);
    expect(b.state.players.some((p) => p.points >= 500)).toBe(true);
  });

  it('random valid custom rule sets play to completion', () => {
    const rng = seededRng('custom-fuzz');
    let ran = 0;
    let finished = 0;
    for (let i = 0; i < 400 && ran < 40; i++) {
      const bool = () => rng.int(2) === 1;
      const rules = buildRules('custom', {
        deck: bool() ? 'classic' : 'no_mercy',
        startingHandSize: 5 + rng.int(4),
        stackDrawTwo: bool(),
        stackDrawFour: bool(),
        stackMixed: bool(),
        stackEqualOrHigher: bool(),
        zeroRotate: bool(),
        sevenSwap: bool(),
        jumpIn: bool(),
        multiPlay: bool(),
        drawUntilPlayable: bool(),
        forcedPlay: bool(),
        mercyElimination: bool(),
        mercyThreshold: 15 + rng.int(20),
        wildDrawFourChallenge: bool(),
        finalDrawCardCounts: bool(),
        matchFormat: 'single',
      });
      const players = 2 + rng.int(5);
      if (validateRuleSet(rules, players).length) continue;
      // Invariants are checked after every action inside simulate(). Purely random play under some
      // stacking-without-mercy rule sets can take 50k+ actions, so only most runs must finish in budget.
      const { state } = simulate(rules, players, i, 30_000);
      if (state.phase === 'MATCH_FINISHED') finished++;
      ran++;
    }
    expect(ran).toBeGreaterThanOrEqual(30);
    expect(finished / ran).toBeGreaterThanOrEqual(0.8);
  });

  it('exercises every No Mercy mechanic across simulations', () => {
    const kinds = new Set<string>();
    for (let seed = 0; seed < 30; seed++) {
      for (const k of simulate(buildRules('no_mercy'), 4, 1000 + seed).kinds) kinds.add(k);
    }
    for (const k of [
      'hands-rotated',
      'hands-swapped',
      'penalty-applied',
      'player-eliminated',
      'discarded-all',
      'cards-revealed',
      'deck-reshuffled',
      'clash-caught',
    ]) {
      expect(kinds, k).toContain(k);
    }
    // Draw cards are never stacked in the preset modes.
    expect(kinds).not.toContain('penalty-stacked');
  });

  it('stacks draw cards when a Custom room switches stacking on', () => {
    const rules = buildRules('custom', {
      deck: 'no_mercy',
      stackDrawTwo: true,
      stackDrawFour: true,
      stackMixed: true,
      stackEqualOrHigher: true,
      mercyElimination: true,
      mercyThreshold: 25,
    });
    const kinds = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      for (const k of simulate(rules, 4, 2000 + seed).kinds) kinds.add(k);
    }
    expect(kinds).toContain('penalty-stacked');
  });
});
