import type { CardFace, Color } from '@card-clash/game-config';
import type { GameEvent } from '@card-clash/game-engine';

const face = (c: CardFace): CardFace => ({ kind: c.kind, color: c.color, value: c.value });

/**
 * What a bot remembers from PUBLIC events (projected for its own seat). Never contains hidden information
 * beyond what a human at the same seat could have observed.
 */
export class BotMemory {
  /** Faces known to be in the discard pile since the last reshuffle (bottom → top). */
  discard: CardFace[] = [];
  /** Is `discard` complete (observed from the start of the round)? */
  discardComplete = false;
  /** Colours each opponent has shown they probably lack (drew voluntarily while that colour was active). */
  voids = new Map<number, Set<Color>>();
  /** Last active colour seen, used to interpret voluntary draws. */
  private lastColor: Color | null = null;
  private penaltyPending = false;

  constructor(public readonly seat: number) {}

  reset() {
    this.discard = [];
    this.discardComplete = false;
    this.voids.clear();
  }

  setContext(activeColor: Color | null, penaltyPending: boolean) {
    this.lastColor = activeColor;
    this.penaltyPending = penaltyPending;
  }

  lacks(seat: number, color: Color): boolean {
    return this.voids.get(seat)?.has(color) ?? false;
  }

  private clearVoids(seat: number) {
    this.voids.delete(seat);
  }

  observe(events: GameEvent[]) {
    for (const e of events) {
      switch (e.type) {
        case 'round-started':
          this.reset();
          this.discard = [face(e.startCard)];
          this.discardComplete = true;
          this.lastColor = e.startCard.color;
          break;
        case 'card-played':
          for (const c of e.cards) this.discard.push(face(c));
          for (const c of e.cards) if (c.color) this.voids.get(e.seat)?.delete(c.color);
          if (e.cards[e.cards.length - 1]?.color) this.lastColor = e.cards[e.cards.length - 1]!.color;
          break;
        case 'discarded-all': {
          const top = this.discard.pop();
          for (const c of e.cards) this.discard.push(face(c));
          if (top) this.discard.push(top);
          break;
        }
        case 'color-chosen':
          this.lastColor = e.color;
          break;
        case 'cards-drawn':
          // A voluntary draw while not facing a penalty suggests the player lacks the active colour.
          if (e.reason === 'draw' && e.seat !== this.seat && this.lastColor && !this.penaltyPending) {
            const set = this.voids.get(e.seat) ?? new Set<Color>();
            set.add(this.lastColor);
            this.voids.set(e.seat, set);
          }
          break;
        case 'deck-reshuffled': {
          const top = this.discard[this.discard.length - 1];
          this.discard = top ? [top] : [];
          break;
        }
        case 'hands-rotated':
          this.voids.clear();
          break;
        case 'hands-swapped':
          this.clearVoids(e.a);
          this.clearVoids(e.b);
          break;
        case 'penalty-stacked':
          this.penaltyPending = true;
          break;
        case 'penalty-applied':
          this.penaltyPending = false;
          break;
        default:
          break;
      }
    }
  }
}
