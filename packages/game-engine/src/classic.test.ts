import { buildClassicDeck, buildRules, cardPoints } from '@card-clash/game-config';
import { describe, expect, it } from 'vitest';
import { applyAction, createMatch } from './engine';
import { checkInvariants } from './invariants';
import { getLegalSummary } from './legal';
import { seededRng } from './rng';
import { T0, codeOf, hand, id, newMatch, play, rig, run } from './test-utils';

describe('Classic deck', () => {
  it('has the official 108-card composition', () => {
    const deck = buildClassicDeck();
    expect(deck).toHaveLength(108);
    const count = (pred: (c: (typeof deck)[number]) => boolean) => deck.filter(pred).length;
    expect(count((c) => c.kind === 'number')).toBe(76);
    expect(count((c) => c.kind === 'number' && c.value === 0)).toBe(4);
    expect(count((c) => c.kind === 'number' && c.value === 7)).toBe(8);
    expect(count((c) => c.kind === 'skip')).toBe(8);
    expect(count((c) => c.kind === 'reverse')).toBe(8);
    expect(count((c) => c.kind === 'draw2')).toBe(8);
    expect(count((c) => c.kind === 'wild')).toBe(4);
    expect(count((c) => c.kind === 'wild_draw4')).toBe(4);
    for (const color of ['red', 'blue', 'green', 'yellow'] as const) {
      expect(count((c) => c.color === color)).toBe(25);
    }
  });

  it('scores cards with the official point values', () => {
    expect(cardPoints({ kind: 'number', value: 7 })).toBe(7);
    expect(cardPoints({ kind: 'skip', value: null })).toBe(20);
    expect(cardPoints({ kind: 'draw2', value: null })).toBe(20);
    expect(cardPoints({ kind: 'wild_draw4', value: null })).toBe(50);
  });
});

describe('Classic setup', () => {
  it.each([2, 3, 4, 5, 6])('deals 7 cards each to %i players and conserves cards', (n) => {
    const { state } = newMatch('classic', n);
    expect(state.players.every((p) => p.hand.length === 7 || p.hand.length === 9)).toBe(true);
    expect(checkInvariants(state)).toEqual([]);
    expect(state.round).toBe(1);
  });

  it('never starts on a Wild Draw Four and applies the start-card rules', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 400; seed++) {
      const { state } = newMatch('classic', 4, {}, seed);
      const start = state.discardPile[0]!;
      seen.add(start.kind);
      expect(start.kind).not.toBe('wild_draw4');
      const first = (state.dealer + 1) % 4;
      switch (start.kind) {
        case 'wild':
          expect(state.phase).toBe('AWAITING_COLOR');
          expect(state.current).toBe(first);
          break;
        case 'draw2':
          expect(state.players[first]!.hand).toHaveLength(9);
          expect(state.current).toBe((first + 1) % 4);
          break;
        case 'skip':
          expect(state.current).toBe((first + 1) % 4);
          break;
        case 'reverse':
          expect(state.current).toBe(state.dealer);
          expect(state.direction).toBe(-1);
          break;
        default:
          expect(state.current).toBe(first);
      }
    }
    expect(seen).toContain('wild');
    expect(seen).toContain('draw2');
    expect(seen).toContain('reverse');
  });
});

describe('Classic play', () => {
  const base = () => newMatch('classic', 4).state;

  it('matches by colour, number and symbol; rejects non-matching cards', () => {
    const s = rig(base(), { hands: { 0: ['r3', 'b5', 'g9', 'yS'] }, top: 'r5' });
    const legal = getLegalSummary(s, 0);
    expect(legal.playable.sort()).toEqual([id(s, 0, 'r3'), id(s, 0, 'b5')].sort());
    expect(() => run(s, [play(s, 0, 'g9')])).toThrow(/does not match/);
    const r = run(s, [play(s, 0, 'b5')]);
    expect(r.state.activeColor).toBe('blue');
    expect(r.state.current).toBe(1);
  });

  it('rejects playing out of turn and cards not in hand', () => {
    const s = rig(base(), { hands: { 0: ['r3'], 1: ['r4'] }, top: 'r5' });
    expect(() => run(s, [play(s, 1, 'r4')])).toThrow(/not your turn/);
    expect(() => run(s, [{ type: 'play', seat: 0, cardIds: ['nope'] }])).toThrow(/not in your hand/);
  });

  it('skip skips the next player; reverse changes direction', () => {
    let s = rig(base(), { hands: { 0: ['rS', 'b1'], 3: ['rR', 'g2'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'rS')]);
    expect(r.state.current).toBe(2);
    s = rig(base(), { hands: { 0: ['rR', 'b1'] }, top: 'r5' });
    r = run(s, [play(s, 0, 'rR')]);
    expect(r.state.direction).toBe(-1);
    expect(r.state.current).toBe(3);
  });

  it('two-player reverse and skip let the same player go again', () => {
    const two = newMatch('classic', 2).state;
    let s = rig(two, { hands: { 0: ['rR', 'b1'], 1: ['g1', 'g2'] }, top: 'r5' });
    expect(run(s, [play(s, 0, 'rR')]).state.current).toBe(0);
    s = rig(two, { hands: { 0: ['rS', 'b1'], 1: ['g1', 'g2'] }, top: 'r5' });
    expect(run(s, [play(s, 0, 'rS')]).state.current).toBe(0);
  });

  it('draw two makes the next player draw 2 and lose their turn (no stacking)', () => {
    const s = rig(base(), { hands: { 0: ['r+2', 'b1'], 1: ['y+2', 'g7'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r+2')]);
    expect(r.state.players[1]!.hand).toHaveLength(4);
    expect(r.state.current).toBe(2);
    expect(r.state.pendingPenalty).toBeNull();
  });

  it('wild asks for a colour, then continues', () => {
    const s = rig(base(), { hands: { 0: ['W', 'b1'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'W')]);
    expect(r.state.phase).toBe('AWAITING_COLOR');
    expect(r.state.current).toBe(0);
    r = run(r.state, [{ type: 'choose-color', seat: 0, color: 'green' }]);
    expect(r.state.activeColor).toBe('green');
    expect(r.state.current).toBe(1);
  });

  it('draw one: may play the drawn card or pass, but not another card', () => {
    const s = rig(base(), { hands: { 0: ['r3', 'g9'] }, top: 'r5', drawTop: ['r7'] });
    let r = run(s, [{ type: 'draw', seat: 0 }]);
    expect(r.state.phase).toBe('AFTER_DRAW');
    expect(() => run(r.state, [play(r.state, 0, 'r3')])).toThrow(/Only the card you just drew/);
    const passed = run(r.state, [{ type: 'pass', seat: 0 }]);
    expect(passed.state.current).toBe(1);
    r = run(r.state, [play(r.state, 0, 'r7')]);
    expect(r.state.current).toBe(1);
    expect(hand(r.state, 0).sort()).toEqual(['g9', 'r3']);
  });

  it('an unplayable drawn card ends the turn automatically', () => {
    const s = rig(base(), { hands: { 0: ['g9'] }, top: 'r5', drawTop: ['b1'] });
    const r = run(s, [{ type: 'draw', seat: 0 }]);
    expect(r.state.current).toBe(1);
    expect(r.state.phase).toBe('PLAYER_TURN');
  });

  it('does not allow stacking, jump-in, 0 rotation or 7 swap', () => {
    let s = rig(base(), { hands: { 0: ['r+2', 'b1'], 1: ['b+2', 'g1'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r+2')]);
    expect(r.state.phase).toBe('PLAYER_TURN');
    expect(r.state.players[1]!.hand).toHaveLength(4);
    s = rig(base(), { hands: { 0: ['r0', 'b1'], 1: ['g1', 'g2', 'g3'] }, top: 'r5' });
    r = run(s, [play(s, 0, 'r0')]);
    expect(hand(r.state, 0)).toEqual(['b1']);
    s = rig(base(), { hands: { 0: ['r7', 'b1'] }, top: 'r5' });
    r = run(s, [play(s, 0, 'r7')]);
    expect(r.state.phase).toBe('PLAYER_TURN');
    expect(r.state.current).toBe(1);
    s = rig(base(), { hands: { 0: ['r4', 'b1'], 2: ['r3', 'g1'] }, top: 'r3' });
    expect(getLegalSummary(s, 2).jumpIn).toEqual([]);
  });
});

describe('Wild Draw Four challenge', () => {
  const base = () => newMatch('classic', 3).state;

  it('accepting: victim draws 4 and loses turn', () => {
    const s = rig(base(), { hands: { 0: ['W+4', 'b1'], 1: ['g1'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'W+4'), { type: 'choose-color', seat: 0, color: 'blue' }]);
    expect(r.state.phase).toBe('AWAITING_CHALLENGE');
    expect(r.state.current).toBe(1);
    r = run(r.state, [{ type: 'accept', seat: 1 }]);
    expect(r.state.players[1]!.hand).toHaveLength(5);
    expect(r.state.current).toBe(2);
    expect(r.state.activeColor).toBe('blue');
  });

  it('guilty: offender draws 4, challenger plays normally, colour stands', () => {
    // Seat 0 holds a red card while red is the active colour → illegal play.
    const s = rig(base(), { hands: { 0: ['W+4', 'r1', 'b2'], 1: ['g1'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'W+4'), { type: 'choose-color', seat: 0, color: 'green' }]);
    r = run(r.state, [{ type: 'challenge', seat: 1 }]);
    expect(r.state.players[0]!.hand).toHaveLength(6);
    expect(r.state.players[1]!.hand).toHaveLength(1);
    expect(r.state.current).toBe(1);
    expect(r.state.activeColor).toBe('green');
    const reveal = r.events.find((e) => e.type === 'hand-revealed');
    expect(reveal && reveal.type === 'hand-revealed' && reveal.to).toBe(1);
  });

  it('innocent: challenger draws 6 and loses turn', () => {
    // Matching number/action cards are allowed — only the colour matters.
    const s = rig(base(), { hands: { 0: ['W+4', 'b5', 'gS'], 1: ['g1'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'W+4'), { type: 'choose-color', seat: 0, color: 'green' }]);
    r = run(r.state, [{ type: 'challenge', seat: 1 }]);
    expect(r.state.players[1]!.hand).toHaveLength(7);
    expect(r.state.players[0]!.hand).toHaveLength(2);
    expect(r.state.current).toBe(2);
  });

  it('the victim of a +4 cannot answer it with their own +4 (no stacking in Classic)', () => {
    const s = rig(base(), { hands: { 0: ['W+4', 'b1'], 1: ['W+4', 'g1'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'W+4'), { type: 'choose-color', seat: 0, color: 'blue' }]);
    expect(r.state.current).toBe(1);
    expect(getLegalSummary(r.state, 1).playable).toEqual([]);
    expect(() => run(r.state, [play(r.state, 1, 'W+4')])).toThrow();
    const after = run(r.state, [{ type: 'accept', seat: 1 }]);
    expect(after.state.players[1]!.hand).toHaveLength(6);
    expect(after.state.current).toBe(2);
  });

  it('a wild in hand does not make the Wild Draw Four illegal', () => {
    const s = rig(base(), { hands: { 0: ['W+4', 'W', 'b2'], 1: ['g1'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'W+4'), { type: 'choose-color', seat: 0, color: 'green' }]);
    r = run(r.state, [{ type: 'challenge', seat: 1 }]);
    expect(r.state.players[1]!.hand).toHaveLength(7);
  });
});

describe('CLASH! declaration', () => {
  const base = () => newMatch('classic', 3).state;

  it('catching an undeclared last card costs 2 cards', () => {
    const s = rig(base(), { hands: { 0: ['r3', 'b1'], 1: ['g1', 'g2'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r3')]);
    expect(r.state.clashVulnerable).toBe(0);
    expect(getLegalSummary(r.state, 2).catchTargets).toEqual([0]);
    r = run(r.state, [{ type: 'catch-clash', seat: 2, target: 0 }]);
    expect(r.state.players[0]!.hand).toHaveLength(3);
    expect(r.state.players[0]!.stats.clashPenalties).toBe(1);
    expect(r.state.clashVulnerable).toBeNull();
  });

  it('declaring before playing the second-to-last card is safe', () => {
    const s = rig(base(), { hands: { 0: ['r3', 'b1'] }, top: 'r5' });
    const r = run(s, [{ type: 'declare-clash', seat: 0 }, play(s, 0, 'r3')]);
    expect(r.state.clashVulnerable).toBeNull();
    expect(() => run(r.state, [{ type: 'catch-clash', seat: 1, target: 0 }])).toThrow();
  });

  it('you cannot call ahead with two cards when neither can be played', () => {
    const s = rig(base(), { hands: { 0: ['g3', 'y1'] }, top: 'b5' });
    expect(getLegalSummary(s, 0).canDeclareClash).toBe(false);
    expect(() => run(s, [{ type: 'declare-clash', seat: 0 }])).toThrow();
  });

  it('you can call ahead with two cards when one of them can be played', () => {
    const s = rig(base(), { hands: { 0: ['b3', 'y1'] }, top: 'b5' });
    expect(getLegalSummary(s, 0).canDeclareClash).toBe(true);
  });

  it('declaring yourself during the window is safe', () => {
    const s = rig(base(), { hands: { 0: ['r3', 'b1'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r3'), { type: 'declare-clash', seat: 0 }]);
    expect(r.state.clashVulnerable).toBeNull();
    expect(r.state.players[0]!.clashDeclared).toBe(true);
  });

  it('the window closes when the next player begins their turn', () => {
    const s = rig(base(), { hands: { 0: ['r3', 'b1'], 1: ['r1', 'g2', 'g3'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r3')]);
    r = run(r.state, [play(r.state, 1, 'r1')]);
    expect(r.state.clashVulnerable).toBeNull();
    expect(() => run(r.state, [{ type: 'catch-clash', seat: 2, target: 0 }])).toThrow();
  });

  it('you cannot catch yourself or a player who is not vulnerable', () => {
    const s = rig(base(), { hands: { 0: ['r3', 'b1', 'g4'] }, top: 'r5' });
    expect(() => run(s, [{ type: 'catch-clash', seat: 1, target: 0 }])).toThrow();
    expect(() => run(s, [{ type: 'declare-clash', seat: 0 }])).toThrow();
  });
});

describe('Classic round end and scoring', () => {
  it('first to empty their hand wins; the final draw card still makes the next player draw', () => {
    const { state } = newMatch('classic', 3, { matchFormat: 'points' });
    const s = rig(state, { hands: { 0: ['r+2'], 1: ['g1', 'b9'], 2: ['W'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r+2')]);
    expect(r.state.phase).toBe('ROUND_FINISHED');
    expect(r.state.roundWinner).toBe(0);
    expect(r.state.players[1]!.hand).toHaveLength(4);
    const expected =
      r.state.players[1]!.hand.reduce((a, c) => a + cardPoints(c), 0) + 50; /* seat 2 holds a Wild */
    expect(r.state.players[0]!.points).toBe(expected);
    expect(r.state.history[0]!.points).toBe(expected);
  });

  it('a 500-point Classic match ends when the target is reached', () => {
    const { state } = newMatch('classic', 2, { matchFormat: 'points' });
    expect(state.rules.pointsTarget).toBe(500);
    const s = rig(state, { hands: { 0: ['r3'], 1: ['W', 'W', 'W', 'W', 'W+4', 'W+4', 'W+4', 'W+4', 'r9'] }, top: 'r5' });
    s.players[0]!.points = 100;
    const r = run(s, [play(s, 0, 'r3')]);
    expect(r.state.players[0]!.points).toBe(100 + 8 * 50 + 9);
    expect(r.state.phase).toBe('MATCH_FINISHED');
    expect(r.state.matchWinner).toBe(0);
  });

  it('first-to-2 continues after the first round win and resets hands', () => {
    const { state } = newMatch('classic', 3, { matchFormat: 'first_to_2', turnTimerSec: 20 });
    const s = rig(state, { hands: { 0: ['r3'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r3')]);
    expect(r.state.phase).toBe('ROUND_FINISHED');
    expect(r.state.players[0]!.roundWins).toBe(1);
    r = run(r.state, [
      { type: 'round-ready', seat: 0 },
      { type: 'round-ready', seat: 1 },
      { type: 'round-ready', seat: 2 },
    ]);
    expect(r.state.round).toBe(2);
    expect(r.state.players.every((p) => p.hand.length >= 7)).toBe(true);
    expect(r.state.players[0]!.roundWins).toBe(1);
    expect(r.state.dealer).toBe((state.dealer + 1) % 3);
  });

  it('round break times out into the next round', () => {
    const { state } = newMatch('classic', 2, { matchFormat: 'first_to_3' });
    const s = rig(state, { hands: { 0: ['r3'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r3')]);
    const rng = seededRng(5);
    expect(() => applyAction(r.state, { type: 'timeout' }, { rng, now: T0 + 1 })).toThrow(/deadline/);
    const next = applyAction(r.state, { type: 'timeout' }, { rng, now: r.state.deadline! });
    expect(next.state.round).toBe(2);
  });
});

describe('Classic reshuffle', () => {
  it('reshuffles the discard pile (keeping the top card) when the draw pile runs out', () => {
    const { state } = newMatch('classic', 2);
    const s = rig(state, { hands: { 0: ['g9'], 1: ['b2'] }, top: 'r5' });
    // Move almost everything to the discard pile under the top card.
    const top = s.discardPile.pop()!;
    s.discardPile = [...s.drawPile, top];
    s.drawPile = [];
    const r = run(s, [{ type: 'draw', seat: 0 }]);
    expect(r.events.some((e) => e.type === 'deck-reshuffled')).toBe(true);
    expect(r.state.discardPile.map(codeOf)).toEqual(['r5']);
  });
});

describe('Stalemate guard', () => {
  it('ends the round when nothing can be drawn and nobody plays for two full rotations', () => {
    const { state } = newMatch('classic', 2);
    const st = structuredClone(rig(state, { hands: { 0: ['g9'], 1: ['b2'] }, top: 'r5' }));
    const all = [...st.drawPile, ...st.players[0]!.hand, ...st.players[1]!.hand];
    const deadFor0 = (c: (typeof all)[number]) => c.color !== null && c.color !== 'red' && c.value !== 5;
    st.players[0]!.hand = all.filter(deadFor0);
    st.players[1]!.hand = all.filter((c) => !deadFor0(c));
    st.drawPile = [];
    const draws = [0, 1, 0, 1].map((seat) => ({ type: 'draw', seat }) as const);
    const r = run(st, draws.slice(0, 3));
    expect(r.state.stalls).toBe(3);
    const end = run(r.state, draws.slice(3));
    expect(end.state.phase).toBe('MATCH_FINISHED');
    expect(end.state.history[0]!.reason).toBe('stalemate');
    expect(end.state.matchWinner).toBe(1);
  });
});
describe('Classic full random matches', () => {
  it('createMatch rejects bad player counts', () => {
    const rules = buildRules('classic');
    const mk = (n: number) =>
      createMatch(
        {
          matchId: 'x',
          rules,
          participants: Array.from({ length: n }, (_, i) => ({ id: `${i}`, name: 'x', avatar: 'fox', color: 'sky', isBot: true })),
        },
        { rng: seededRng(1), now: 0 },
      );
    expect(() => mk(1)).toThrow();
    expect(() => mk(7)).toThrow();
  });
});
