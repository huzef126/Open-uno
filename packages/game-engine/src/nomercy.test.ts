import { buildNoMercyDeck } from '@card-clash/game-config';
import { describe, expect, it } from 'vitest';
import { getLegalSummary } from './legal';
import { hand, id, newMatch, play, rig, run } from './test-utils';

const nm = (players = 4) => newMatch('no_mercy', players).state;

/** A Custom room with the No Mercy deck and stacking switched on (stacking is off in the preset modes). */
const nmStack = (players = 4) =>
  newMatch('custom', players, {
    deck: 'no_mercy',
    stackDrawTwo: true,
    stackDrawFour: true,
    stackMixed: true,
    stackEqualOrHigher: true,
    drawUntilPlayable: true,
    forcedPlay: true,
    mercyElimination: true,
    mercyThreshold: 25,
    wildDrawFourChallenge: false,
  }).state;

/** n distinct-enough number cards that never clash with codes used elsewhere in these tests. */
const bigHand = (n: number) =>
  Array.from({ length: n }, (_, i) => ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9', 'g5', 'g6', 'g7', 'g8', 'g9'][Math.floor(i / 2)]!);

describe('No Mercy deck', () => {
  it('has 168 cards with the expected distribution', () => {
    const deck = buildNoMercyDeck();
    expect(deck).toHaveLength(168);
    const count = (kind: string) => deck.filter((c) => c.kind === kind).length;
    expect(count('number')).toBe(80);
    expect(count('skip')).toBe(12);
    expect(count('reverse')).toBe(12);
    expect(count('draw2')).toBe(12);
    expect(count('discard_all')).toBe(12);
    expect(count('draw4')).toBe(8);
    expect(count('skip_all')).toBe(8);
    expect(count('wild_reverse_draw4')).toBe(8);
    expect(count('wild_draw6')).toBe(4);
    expect(count('wild_draw10')).toBe(4);
    expect(count('wild_roulette')).toBe(8);
    expect(count('wild')).toBe(0);
    expect(count('wild_draw4')).toBe(0);
  });

  it('always starts on a number card', () => {
    for (let seed = 0; seed < 200; seed++) {
      const { state } = newMatch('no_mercy', 3, {}, seed);
      expect(state.discardPile[state.discardPile.length - 1]!.kind).toBe('number');
      expect(state.phase).toBe('PLAYER_TURN');
    }
  });
});

describe('No Mercy draw cards (no stacking)', () => {
  it('the player hit by a draw card takes the cards and loses their turn — they cannot answer with a draw card', () => {
    const s = rig(nm(3), { hands: { 0: ['r+4', 'g1'], 1: ['b+4', 'W+6', 'g2'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r+4')]);
    expect(r.state.phase).toBe('PLAYER_TURN');
    expect(r.state.pendingPenalty).toBeNull();
    expect(r.state.players[1]!.hand).toHaveLength(7);
    expect(r.state.current).toBe(2);
    expect(r.events.some((e) => e.type === 'penalty-stacked')).toBe(false);
    expect(r.events.some((e) => e.type === 'penalty-applied')).toBe(true);
  });

  it('wild reverse draw four reverses first, so the previous player is hit', () => {
    const s = rig(nm(4), { hands: { 0: ['WR+4', 'g1'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'WR+4'), { type: 'choose-color', seat: 0, color: 'blue' }]);
    expect(r.state.direction).toBe(-1);
    expect(r.state.players[3]!.hand).toHaveLength(9);
    expect(r.state.current).toBe(2);
    expect(r.state.activeColor).toBe('blue');
  });

  it('with two players wild reverse draw four makes its own player draw', () => {
    const s = rig(nm(2), { hands: { 0: ['WR+4', 'W+6', 'g1'], 1: ['g2', 'g3'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'WR+4'), { type: 'choose-color', seat: 0, color: 'blue' }]);
    expect(r.state.players[0]!.hand).toHaveLength(6);
    expect(r.state.current).toBe(1);
  });
});

describe('Custom stacking (No Mercy deck, stacking switched on)', () => {
  it('stacks equal-or-higher draw cards and accumulates the penalty (+2 → +4 → +6 → +10 = 22)', () => {
    const s = rig(nmStack(5), {
      hands: { 0: ['r+2', 'g1'], 1: ['b+4', 'g2'], 2: ['W+6', 'g3'], 3: ['W+10', 'g4'], 4: ['y1', 'y2'] },
      top: 'r5',
    });
    let r = run(s, [play(s, 0, 'r+2')]);
    expect(r.state.phase).toBe('DRAW_PENALTY');
    expect(r.state.current).toBe(1);
    r = run(r.state, [play(r.state, 1, 'b+4')]);
    r = run(r.state, [play(r.state, 2, 'W+6'), { type: 'choose-color', seat: 2, color: 'yellow' }]);
    r = run(r.state, [play(r.state, 3, 'W+10'), { type: 'choose-color', seat: 3, color: 'green' }]);
    expect(r.state.pendingPenalty!.amount).toBe(22);
    expect(r.state.current).toBe(4);
    r = run(r.state, [{ type: 'accept', seat: 4 }]);
    expect(r.state.players[4]!.hand).toHaveLength(24);
    expect(r.state.current).toBe(0);
    expect(r.state.pendingPenalty).toBeNull();
  });

  it('rejects stacking a lower draw card', () => {
    const s = rig(nmStack(3), { hands: { 0: ['r+4', 'g1'], 1: ['b+2', 'y+2', 'g2'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r+4')]);
    expect(getLegalSummary(r.state, 1).playable).toEqual([]);
    expect(() => run(r.state, [play(r.state, 1, 'b+2')])).toThrow(/cannot be stacked/);
  });

  it('stacking ignores colour; non-draw cards cannot be played on a pending penalty', () => {
    const s = rig(nmStack(3), { hands: { 0: ['r+2', 'g1'], 1: ['b+2', 'r7', 'g2'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r+2')]);
    expect(getLegalSummary(r.state, 1).playable).toEqual([id(r.state, 1, 'b+2')]);
    expect(getLegalSummary(r.state, 1).canDraw).toBe(false);
  });

  it('wild reverse draw four reverses first, so the previous player is hit', () => {
    const s = rig(nmStack(4), { hands: { 0: ['WR+4', 'g1'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'WR+4'), { type: 'choose-color', seat: 0, color: 'blue' }]);
    expect(r.state.direction).toBe(-1);
    expect(r.state.current).toBe(3);
    expect(r.state.phase).toBe('DRAW_PENALTY');
    expect(r.state.pendingPenalty!.amount).toBe(4);
  });

  it('wild reverse draw four on a stack sends it back to the stacker', () => {
    const s = rig(nmStack(4), { hands: { 0: ['r+4', 'g1'], 1: ['WR+4', 'g2'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r+4')]);
    r = run(r.state, [play(r.state, 1, 'WR+4'), { type: 'choose-color', seat: 1, color: 'red' }]);
    expect(r.state.current).toBe(0);
    expect(r.state.pendingPenalty!.amount).toBe(8);
  });

  it('with two players wild reverse draw four makes its player draw (or stack it back)', () => {
    const s = rig(nmStack(2), { hands: { 0: ['WR+4', 'W+6', 'g1'], 1: ['g2', 'g3'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'WR+4'), { type: 'choose-color', seat: 0, color: 'blue' }]);
    expect(r.state.current).toBe(0);
    expect(r.state.phase).toBe('DRAW_PENALTY');
    r = run(r.state, [play(r.state, 0, 'W+6'), { type: 'choose-color', seat: 0, color: 'red' }]);
    expect(r.state.current).toBe(1);
    expect(r.state.pendingPenalty!.amount).toBe(10);
  });
});

describe('No Mercy action cards', () => {
  it('skip everyone gives the same player another turn', () => {
    const s = rig(nm(4), { hands: { 0: ['rSA', 'g1'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'rSA')]);
    expect(r.state.current).toBe(0);
    expect(r.state.phase).toBe('PLAYER_TURN');
  });

  it('discard all discards every card of that colour under it', () => {
    const s = rig(nm(3), { hands: { 0: ['rDA', 'r1', 'r9', 'rS', 'g2', 'W+6'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'rDA')]);
    expect(hand(r.state, 0).sort()).toEqual(['W+6', 'g2']);
    const top = r.state.discardPile[r.state.discardPile.length - 1]!;
    expect(top.kind).toBe('discard_all');
    expect(r.state.discardPile).toHaveLength(5);
    expect(r.state.current).toBe(1);
  });

  it('discard all can empty your hand and win', () => {
    const s = rig(nm(3), { hands: { 0: ['rDA', 'r1', 'r9'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'rDA')]);
    expect(r.state.phase).toBe('MATCH_FINISHED');
    expect(r.state.matchWinner).toBe(0);
  });

  it('colour roulette: the victim chooses a colour and takes every revealed card', () => {
    const s = rig(nm(3), {
      hands: { 0: ['WRL', 'g1'], 1: ['b1', 'b2'] },
      top: 'r5',
      drawTop: ['y3', 'W+6', 'b4', 'g7', 'r8'],
    });
    let r = run(s, [play(s, 0, 'WRL')]);
    expect(r.state.phase).toBe('AWAITING_ROULETTE');
    expect(r.state.current).toBe(1);
    r = run(r.state, [{ type: 'choose-color', seat: 1, color: 'green' }]);
    expect(hand(r.state, 1).sort()).toEqual(['W+6', 'b1', 'b2', 'b4', 'g7', 'y3'].sort());
    expect(r.state.activeColor).toBe('green');
    expect(r.state.current).toBe(2);
    expect(r.events.some((e) => e.type === 'cards-revealed')).toBe(true);
  });

  it('draws until a playable card and must play it', () => {
    const s = rig(nm(3), { hands: { 0: ['g1', 'g2'] }, top: 'r5', drawTop: ['b1', 'y9', 'r8', 'g3'] });
    expect(getLegalSummary(s, 0).canDraw).toBe(true);
    const r = run(s, [{ type: 'draw', seat: 0 }]);
    // b1, y9 drawn, then r8 is playable and auto-played.
    expect(hand(r.state, 0).sort()).toEqual(['b1', 'g1', 'g2', 'y9']);
    expect(r.state.discardPile[r.state.discardPile.length - 1]!.color).toBe('red');
    expect(r.state.current).toBe(1);
  });

  it('forced play forbids drawing while holding a playable card', () => {
    const s = rig(nm(3), { hands: { 0: ['r1', 'g2'] }, top: 'r5' });
    expect(getLegalSummary(s, 0).canDraw).toBe(false);
    expect(() => run(s, [{ type: 'draw', seat: 0 }])).toThrow(/must play/);
  });
});

describe('No Mercy 0 and 7', () => {
  it('0 rotates every hand clockwise', () => {
    const s = rig(nm(4), {
      hands: { 0: ['r0', 'r1'], 1: ['b1', 'b2'], 2: ['g1', 'g2', 'g3'], 3: ['y1'] },
      top: 'r5',
    });
    const r = run(s, [play(s, 0, 'r0')]);
    expect(hand(r.state, 1)).toEqual(['r1']);
    expect(hand(r.state, 2)).toEqual(['b1', 'b2']);
    expect(hand(r.state, 3)).toEqual(['g1', 'g2', 'g3']);
    expect(hand(r.state, 0)).toEqual(['y1']);
    expect(r.state.current).toBe(1);
  });

  it('0 rotates counter-clockwise when play is reversed', () => {
    const s = rig(nm(4), {
      hands: { 0: ['r0', 'r1'], 1: ['b1', 'b2'], 2: ['g1', 'g2', 'g3'], 3: ['y1'] },
      top: 'r5',
      direction: -1,
    });
    const r = run(s, [play(s, 0, 'r0')]);
    expect(hand(r.state, 3)).toEqual(['r1']);
    expect(hand(r.state, 2)).toEqual(['y1']);
    expect(hand(r.state, 1)).toEqual(['g1', 'g2', 'g3']);
    expect(hand(r.state, 0)).toEqual(['b1', 'b2']);
    expect(r.state.current).toBe(3);
  });

  it('0 rotation skips eliminated players', () => {
    let s = rig(nm(4), { hands: { 0: ['r0', 'r1'], 1: ['b1'], 2: [], 3: ['y1', 'y2'] }, top: 'r5' });
    s = structuredClone(s);
    s.players[2]!.eliminated = true;
    const r = run(s, [play(s, 0, 'r0')]);
    expect(hand(r.state, 1)).toEqual(['r1']);
    expect(hand(r.state, 3)).toEqual(['b1']);
    expect(hand(r.state, 0)).toEqual(['y1', 'y2']);
    expect(hand(r.state, 2)).toEqual([]);
  });

  it('7 asks for a target and swaps hands atomically', () => {
    const s = rig(nm(4), { hands: { 0: ['r7', 'r1'], 2: ['g1', 'g2', 'g3'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r7')]);
    expect(r.state.phase).toBe('AWAITING_SWAP');
    expect(getLegalSummary(r.state, 0).swapTargets).toEqual([1, 2, 3]);
    expect(() => run(r.state, [{ type: 'swap', seat: 0, target: 0 }])).toThrow();
    r = run(r.state, [{ type: 'swap', seat: 0, target: 2 }]);
    expect(hand(r.state, 0)).toEqual(['g1', 'g2', 'g3']);
    expect(hand(r.state, 2)).toEqual(['r1']);
    expect(r.state.current).toBe(1);
  });

  it('7 with two players swaps automatically; two-player 0 exchanges hands', () => {
    let s = rig(nm(2), { hands: { 0: ['r7', 'r1'], 1: ['g1', 'g2', 'g3'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r7')]);
    expect(hand(r.state, 0)).toEqual(['g1', 'g2', 'g3']);
    expect(hand(r.state, 1)).toEqual(['r1']);
    s = rig(nm(2), { hands: { 0: ['r0', 'r1'], 1: ['g1', 'g2', 'g3'] }, top: 'r5' });
    r = run(s, [play(s, 0, 'r0')]);
    expect(hand(r.state, 0)).toEqual(['g1', 'g2', 'g3']);
    expect(hand(r.state, 1)).toEqual(['r1']);
  });

  it('7 swap times out to the opponent with the fewest cards', () => {
    const s = rig(nm(4), { hands: { 0: ['r7', 'r1', 'r2'], 1: ['b1', 'b2', 'b3'], 2: ['g1'], 3: ['y1', 'y2'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r7')]);
    r = run(r.state, [{ type: 'timeout' }], undefined, r.state.deadline!);
    expect(hand(r.state, 0)).toEqual(['g1']);
    expect(hand(r.state, 2)).toEqual(['r1', 'r2']);
  });

  it('a final 7 or 0 wins immediately without swapping', () => {
    const s = rig(nm(3), { hands: { 0: ['r7'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r7')]);
    expect(r.state.phase).toBe('MATCH_FINISHED');
    expect(r.state.matchWinner).toBe(0);
  });
});

describe('Mercy elimination', () => {
  it('a player reaching 25 cards is knocked out and their hand is set aside', () => {
    const big = bigHand(20);
    const s = rig(nm(3), { hands: { 0: ['W+6', 'g4'], 1: big }, top: 'r5' });
    // No stacking in No Mercy: the +6 lands straight away and takes seat 1 past 25.
    const r = run(s, [play(s, 0, 'W+6'), { type: 'choose-color', seat: 0, color: 'red' }]);
    expect(r.state.players[1]!.eliminated).toBe(true);
    expect(r.state.players[1]!.hand).toHaveLength(0);
    expect(r.state.setAside).toHaveLength(26);
    expect(r.state.current).toBe(2);
    expect(r.events.some((e) => e.type === 'player-eliminated')).toBe(true);
    // Eliminated players are skipped in turn order and cannot act.
    expect(() => run(r.state, [{ type: 'draw', seat: 1 }])).toThrow(/Eliminated/);
  });

  it('the last player standing wins the round, earning 250 per knocked-out player', () => {
    const big = bigHand(20);
    const { state } = newMatch('no_mercy', 2, { matchFormat: 'points' });
    const s = rig(state, { hands: { 0: ['W+10', 'g4'], 1: big }, top: 'r5' });
    const r = run(s, [play(s, 0, 'W+10'), { type: 'choose-color', seat: 0, color: 'red' }]);
    expect(r.state.roundWinner).toBe(0);
    expect(r.state.history[0]!.reason).toBe('last_standing');
    expect(r.state.players[0]!.points).toBe(250);
  });

  it('set-aside cards return to play at the next reshuffle', () => {
    const s = rig(nm(3), { hands: { 0: ['g9'], 1: ['b1', 'b2'], 2: ['y1', 'y2'] }, top: 'r5', drawTop: ['g1'] });
    const st = structuredClone(s);
    const moved = st.drawPile.splice(0, st.drawPile.length - 1);
    st.setAside = moved;
    const top = st.discardPile.pop()!;
    st.discardPile = [top];
    // draw g1 (playable? no: g1 on r5 — not playable) then reshuffle includes set-aside cards
    const r = run(st, [{ type: 'draw', seat: 0 }]);
    expect(r.events.some((e) => e.type === 'deck-reshuffled')).toBe(true);
    expect(r.state.setAside).toHaveLength(0);
  });

  it('a 7 swap that gives a player 24 cards keeps them in', () => {
    const s = rig(nm(3), { hands: { 0: ['r7', 'r1'], 1: bigHand(24), 2: ['y1', 'y2'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r7'), { type: 'swap', seat: 0, target: 1 }]);
    expect(r.state.players[0]!.hand).toHaveLength(24);
    expect(r.state.players[0]!.eliminated).toBe(false);
    expect(hand(r.state, 1)).toEqual(['r1']);
  });

  it('a 7 swap that hands someone 25+ cards eliminates them', () => {
    // Seat 0 plays a 7 while holding 25 other cards and swaps them onto seat 2.
    const s = rig(nm(3), { hands: { 0: ['r7', ...bigHand(25)], 1: ['y3', 'y4'], 2: ['y1', 'y2'] }, top: 'r5' });
    const r = run(s, [play(s, 0, 'r7'), { type: 'swap', seat: 0, target: 2 }]);
    expect(r.state.players[2]!.eliminated).toBe(true);
    expect(hand(r.state, 0)).toEqual(['y1', 'y2']);
    expect(r.state.setAside).toHaveLength(25);
    expect(r.state.current).toBe(1);
  });
});

describe('No Mercy CLASH! call', () => {
  it('caught players draw 2', () => {
    const s = rig(nm(3), { hands: { 0: ['r1', 'g2'] }, top: 'r5' });
    let r = run(s, [play(s, 0, 'r1')]);
    r = run(r.state, [{ type: 'catch-clash', seat: 1, target: 0 }]);
    expect(r.state.players[0]!.hand).toHaveLength(3);
  });
});
