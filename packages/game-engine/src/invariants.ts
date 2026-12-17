import { DECK_SIZES } from '@card-clash/game-config';
import type { GameState } from './types';

/**
 * Check structural invariants of a state. Returns a list of violations (empty when consistent).
 * Used by tests, simulations and (in development) by the server after every action.
 */
export function checkInvariants(s: GameState): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  let total = 0;
  const visit = (cards: { id: string }[], where: string) => {
    for (const c of cards) {
      total++;
      if (ids.has(c.id)) errors.push(`duplicate card ${c.id} (${where})`);
      ids.add(c.id);
    }
  };
  visit(s.drawPile, 'draw');
  visit(s.discardPile, 'discard');
  visit(s.setAside, 'set-aside');
  for (const p of s.players) visit(p.hand, `seat ${p.seat}`);
  const expected = DECK_SIZES[s.rules.deck];
  if (total !== expected) errors.push(`card conservation: ${total} cards, expected ${expected}`);
  for (const p of s.players) {
    if (p.eliminated && p.hand.length > 0) errors.push(`eliminated seat ${p.seat} still holds cards`);
  }
  const live = s.phase !== 'ROUND_FINISHED' && s.phase !== 'MATCH_FINISHED';
  if (live) {
    const cur = s.players[s.current];
    if (!cur) errors.push('current seat out of range');
    else if (cur.eliminated) errors.push('current seat is eliminated');
    if (s.discardPile.length === 0) errors.push('empty discard pile during play');
    if (s.phase === 'DRAW_PENALTY' && !s.pendingPenalty) errors.push('DRAW_PENALTY without a pending penalty');
    if (s.phase === 'AWAITING_COLOR' && !s.pendingColor) errors.push('AWAITING_COLOR without pendingColor');
    if (s.phase === 'AWAITING_SWAP' && !s.pendingSwap) errors.push('AWAITING_SWAP without pendingSwap');
    if (s.phase === 'AWAITING_CHALLENGE' && !s.pendingChallenge) errors.push('AWAITING_CHALLENGE without challenge');
    if (s.phase === 'AWAITING_ROULETTE' && !s.pendingRoulette) errors.push('AWAITING_ROULETTE without roulette');
    if (s.phase === 'AFTER_DRAW' && !s.drawnCardId) errors.push('AFTER_DRAW without a drawn card');
    if (s.phase !== 'DRAW_PENALTY' && s.phase !== 'AWAITING_COLOR' && s.pendingPenalty) {
      errors.push(`pending penalty during ${s.phase}`);
    }
    const active = s.players.filter((p) => !p.eliminated).length;
    if (active < 2) errors.push('fewer than two active players during play');
  }
  return errors;
}
