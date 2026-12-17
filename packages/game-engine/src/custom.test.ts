import { buildRules, presetRules, validateRuleSet } from '@card-clash/game-config';
import { describe, expect, it } from 'vitest';
import { getLegalSummary } from './legal';
import { hand, id, newMatch, play, rig, run } from './test-utils';

describe('Rule validation', () => {
  it('accepts the presets', () => {
    expect(validateRuleSet(presetRules('classic'), 4)).toEqual([]);
    expect(validateRuleSet(presetRules('no_mercy'), 6)).toEqual([]);
    expect(validateRuleSet(presetRules('custom'), 6)).toEqual([]);
  });

  it('rejects incompatible combinations', () => {
    const fields = (r: Parameters<typeof validateRuleSet>[0]) => validateRuleSet(r).map((i) => i.field);
    expect(fields(buildRules('custom', { stackMixed: true, stackDrawFour: false }))).toContain('stackMixed');
    expect(fields(buildRules('custom', { deck: 'no_mercy', wildDrawFourChallenge: true, stackDrawFour: false }))).toContain(
      'wildDrawFourChallenge',
    );
    expect(fields(buildRules('custom', { wildDrawFourChallenge: true, stackDrawFour: true }))).toContain(
      'wildDrawFourChallenge',
    );
    expect(fields(buildRules('custom', { mercyElimination: true, mercyThreshold: 10, startingHandSize: 9 }))).toContain(
      'mercyThreshold',
    );
    expect(validateRuleSet(buildRules('custom'), 7).map((i) => i.field)).toContain('general');
    expect(validateRuleSet(buildRules('custom'), 1).map((i) => i.field)).toContain('general');
  });

  it('Classic and No Mercy presets ignore house-rule overrides', () => {
    const r = buildRules('classic', { zeroRotate: true, stackDrawTwo: true, turnTimerSec: 60, matchFormat: 'first_to_3' });
    expect(r.zeroRotate).toBe(false);
    expect(r.stackDrawTwo).toBe(false);
    expect(r.turnTimerSec).toBe(60);
    expect(r.matchFormat).toBe('first_to_3');
    const nm = buildRules('no_mercy', { mercyElimination: false, jumpIn: true });
    expect(nm.mercyElimination).toBe(true);
    expect(nm.jumpIn).toBe(false);
  });
});

describe('Custom house rules', () => {
  it('jump-in: an identical card may be played out of turn and play continues from the jumper', () => {
    const { state } = newMatch('custom', 4, { jumpIn: true });
    const s = rig(state, { hands: { 0: ['r3', 'b1'], 2: ['r5', 'g1'] }, top: 'r5' });
    expect(getLegalSummary(s, 2).jumpIn).toEqual([id(s, 2, 'r5')]);
    const r = run(s, [play(s, 2, 'r5')]);
    expect(r.state.current).toBe(3);
    expect(r.events.find((e) => e.type === 'card-played' && e.jumpIn)).toBeTruthy();
  });

  it('jump-in is not allowed with a non-identical card', () => {
    const { state } = newMatch('custom', 4, { jumpIn: true });
    const s = rig(state, { hands: { 0: ['r3', 'b1'], 2: ['b5', 'g1'] }, top: 'r5' });
    expect(() => run(s, [play(s, 2, 'b5')])).toThrow(/not your turn/);
  });

  it('multiple identical cards: effects add up', () => {
    const { state } = newMatch('custom', 4, { multiPlay: true, stackDrawTwo: false, stackDrawFour: false });
    let s = rig(state, { hands: { 0: ['rS', 'bS', 'g1'] }, top: 'r5' });
    let r = run(s, [{ type: 'play', seat: 0, cardIds: [id(s, 0, 'rS'), id(s, 0, 'bS')] }]);
    expect(r.state.current).toBe(3);
    expect(r.state.activeColor).toBe('blue');
    s = rig(state, { hands: { 0: ['r+2', 'g+2', 'g1'], 1: ['y1'] }, top: 'r5' });
    r = run(s, [{ type: 'play', seat: 0, cardIds: [id(s, 0, 'r+2'), id(s, 0, 'g+2')] }]);
    expect(r.state.players[1]!.hand).toHaveLength(5);
  });

  it('multiple cards must share a rank, and need the rule', () => {
    const { state } = newMatch('custom', 3, { multiPlay: true });
    const s = rig(state, { hands: { 0: ['r3', 'r4', 'g1'] }, top: 'r5' });
    expect(() => run(s, [{ type: 'play', seat: 0, cardIds: [id(s, 0, 'r3'), id(s, 0, 'r4')] }])).toThrow(/same number/);
    const off = rig(newMatch('custom', 3).state, { hands: { 0: ['r3', 'b3', 'g1'] }, top: 'r5' });
    expect(() => run(off, [{ type: 'play', seat: 0, cardIds: [id(off, 0, 'r3'), id(off, 0, 'b3')] }])).toThrow(
      /one card/,
    );
  });

  it('progressive stacking: Draw Two only on Draw Two when mixing is off', () => {
    const { state } = newMatch('custom', 3, { stackDrawTwo: true, stackDrawFour: true, stackMixed: false });
    const s = rig(state, { hands: { 0: ['r+2', 'g1'], 1: ['W+4', 'b+2', 'g2'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r+2')]);
    expect(getLegalSummary(r.state, 1).playable).toEqual([id(r.state, 1, 'b+2')]);
  });

  it('mixed stacking without the equal-or-higher restriction allows lower cards', () => {
    const { state } = newMatch('custom', 3, {
      stackDrawTwo: true,
      stackDrawFour: true,
      stackMixed: true,
      stackEqualOrHigher: false,
    });
    const s = rig(state, { hands: { 0: ['W+4', 'g1'], 1: ['b+2', 'g2'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'W+4'), { type: 'choose-color', seat: 0, color: 'red' }]);
    expect(getLegalSummary(r.state, 1).playable).toEqual([id(r.state, 1, 'b+2')]);
    const r2 = run(r.state, [play(r.state, 1, 'b+2')]);
    expect(r2.state.pendingPenalty!.amount).toBe(6);
  });

  it('draw until playable without forced play lets the player keep the card', () => {
    const { state } = newMatch('custom', 3, { drawUntilPlayable: true, forcedPlay: false });
    const s = rig(state, { hands: { 0: ['g1'] }, top: 'r5', drawTop: ['b1', 'r9'] });
    const r = run(s, [{ type: 'draw', seat: 0 }]);
    expect(r.state.phase).toBe('AFTER_DRAW');
    expect(hand(r.state, 0).sort()).toEqual(['b1', 'g1', 'r9']);
    expect(run(r.state, [{ type: 'pass', seat: 0 }]).state.current).toBe(1);
  });

  it('custom starting hand size and CLASH! penalty apply', () => {
    const { state } = newMatch('custom', 3, { startingHandSize: 5, clashPenalty: 4 });
    expect(state.players.every((p) => p.hand.length >= 5 && p.hand.length <= 7)).toBe(true);
    const s = rig(state, { hands: { 0: ['r3', 'b1'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r3'), { type: 'catch-clash', seat: 1, target: 0 }]);
    expect(r.state.players[0]!.hand).toHaveLength(5);
  });

  it('custom mercy threshold', () => {
    const { state } = newMatch('custom', 3, { mercyElimination: true, mercyThreshold: 12, stackDrawTwo: false });
    const many = ['b0', 'b1', 'b1', 'b2', 'b2', 'b3', 'b3', 'b4', 'b4', 'b6'];
    const s = rig(state, { hands: { 0: ['r+2', 'g1'], 1: many }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r+2')]);
    expect(r.state.players[1]!.eliminated).toBe(true);
  });

  it('points format with a custom target', () => {
    const { state } = newMatch('custom', 2, { matchFormat: 'points', pointsTarget: 100 });
    const s = rig(state, { hands: { 0: ['r3'], 1: ['W', 'W', 'r9'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r3')]);
    expect(r.state.players[0]!.points).toBe(109);
    expect(r.state.phase).toBe('MATCH_FINISHED');
  });
});
