import type { GameEvent } from '@card-clash/game-engine';

/**
 * How long (ms) the table animates the effects of one move: cards flying, a wild's colour filling in, the
 * hammer on a missed CLASH!, the deal. Bots wait for this before their next move, so every play can be
 * followed one at a time. The effects of a single move run side by side, so the longest one counts.
 */
export function eventAnimationMs(events: readonly GameEvent[]): number {
  let ms = 0;
  for (const e of events) {
    switch (e.type) {
      case 'round-started':
        ms = Math.max(ms, 2800);
        break;
      case 'card-played':
        ms = Math.max(ms, 1100);
        break;
      case 'cards-drawn':
        ms = Math.max(ms, 1000 + Math.min(e.count, 6) * 300);
        break;
      case 'color-chosen':
        ms = Math.max(ms, 1600);
        break;
      case 'hands-rotated':
      case 'hands-swapped':
        ms = Math.max(ms, 1000);
        break;
      case 'clash-caught':
        ms = Math.max(ms, 1900);
        break;
      default:
        break;
    }
  }
  return ms;
}

/** Extra time a human gets, after the animation, to call CLASH! before a bot may catch them. */
export const CATCH_GRACE_MS = 2200;
