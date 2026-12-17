import {
  COLORS,
  buildDeck,
  drawValue,
  isDrawCard,
  isSameRank,
  isWild,
  type AiDifficulty,
  type Card,
  type CardFace,
  type Color,
} from '@card-clash/game-config';
import { nextSeatOf, type Action, type GameEvent, type PlayerView, type Rng } from './deps';
import { BotMemory } from './memory';
import { evaluateCandidates, mostCommonColor } from './search';

export interface BotProfile {
  /** Probability of remembering to call CLASH! before playing the second-to-last card. */
  clashCallRate: number;
  /** Probability of catching an opponent who forgot to call CLASH! */
  catchRate: number;
  /** Rollout samples for Monte Carlo search (0 = heuristics only). */
  samples: number;
  depth: number;
}

export const BOT_PROFILES: Record<AiDifficulty, BotProfile> = {
  easy: { clashCallRate: 0.7, catchRate: 0.25, samples: 0, depth: 0 },
  medium: { clashCallRate: 0.93, catchRate: 0.6, samples: 0, depth: 0 },
  hard: { clashCallRate: 1, catchRate: 0.92, samples: 10, depth: 24 },
};

/**
 * Suggested human-like thinking delay (ms) before a bot acts. Long enough for the previous move's card
 * animation to finish, so a human can follow every play.
 */
export function botThinkDelay(difficulty: AiDifficulty, rng: Rng): number {
  const base = difficulty === 'hard' ? 1700 : difficulty === 'medium' ? 1600 : 1500;
  return base + rng.int(800);
}

/**
 * A bot player. It only ever sees its own PlayerView and events projected for its seat, so it can never
 * inspect hidden opponent hands.
 */
export class BotBrain {
  readonly memory: BotMemory;
  readonly profile: BotProfile;

  constructor(
    public readonly seat: number,
    public readonly difficulty: AiDifficulty,
    private readonly rng: Rng,
  ) {
    this.memory = new BotMemory(seat);
    this.profile = BOT_PROFILES[difficulty];
  }

  /** Feed events (already projected for this seat). */
  observe(events: GameEvent[]) {
    this.memory.observe(events);
  }

  /** Decide the bot's next action when the game is waiting on it, or null if there is nothing to do. */
  decide(view: PlayerView): Action | null {
    const seat = view.mySeat;
    const legal = view.legal;
    this.memory.setContext(view.activeColor, !!view.pendingPenalty);

    if (legal.canReady) return { type: 'round-ready', seat };
    if (!legal.isActing) return null;

    if (legal.chooseColor) return { type: 'choose-color', seat, color: this.pickColor(view) };
    if (legal.chooseRouletteColor) return { type: 'choose-color', seat, color: this.pickRouletteColor(view) };
    if (legal.swapTargets.length) return { type: 'swap', seat, target: this.pickSwapTarget(view) };
    if (legal.canChallenge) return this.shouldChallenge(view) ? { type: 'challenge', seat } : { type: 'accept', seat };

    // Call CLASH! before playing the second-to-last card (sometimes forgetting at lower difficulty).
    if (legal.canDeclareClash && view.hand.length === 2 && legal.playable.length > 0) {
      if (this.rng.int(1000) < this.profile.clashCallRate * 1000) return { type: 'declare-clash', seat };
    }

    if (legal.canAcceptPenalty) {
      const stack = this.pickStack(view);
      return stack ?? { type: 'accept', seat };
    }

    if (legal.playable.length) {
      const play = this.pickPlay(view);
      if (play) return play;
    }
    if (legal.canDraw) return { type: 'draw', seat };
    if (legal.canPass) return { type: 'pass', seat };
    return null;
  }

  /** Out-of-turn reaction: catch an opponent who forgot to call CLASH!, or call it for ourselves. */
  react(view: PlayerView): Action | null {
    const seat = view.mySeat;
    if (view.legal.canDeclareClash && view.hand.length === 1) return { type: 'declare-clash', seat };
    const target = view.legal.catchTargets[0];
    if (target !== undefined && this.rng.int(1000) < this.profile.catchRate * 1000) {
      return { type: 'catch-clash', seat, target };
    }
    // Jump-in when holding an identical card (medium/hard only, never with the last two cards unannounced).
    if (this.difficulty !== 'easy' && view.legal.jumpIn.length && view.hand.length > 2) {
      return { type: 'play', seat, cardIds: [view.legal.jumpIn[0]!] };
    }
    return null;
  }

  // ─────────────────────────────────────────────── choices

  private cards(view: PlayerView, ids: string[]): Card[] {
    return ids.map((id) => view.hand.find((c) => c.id === id)!).filter(Boolean);
  }

  private pickColor(view: PlayerView): Color {
    if (this.difficulty === 'easy') return COLORS[this.rng.int(4)]!;
    const counts: Record<Color, number> = { red: 0, blue: 0, green: 0, yellow: 0 };
    for (const c of view.hand) if (c.color) counts[c.color] += 1 + (c.kind === 'number' ? 0 : 0.5);
    if (this.difficulty === 'hard') {
      // Prefer colours the next opponent seems to lack.
      const next = nextSeatOf(view, view.mySeat);
      for (const col of COLORS) if (this.memory.lacks(next, col)) counts[col] += 1.5;
    }
    let best: Color = mostCommonColor(view.hand);
    for (const col of COLORS) if (counts[col] > counts[best]) best = col;
    return best;
  }

  /** Roulette victim: pick the colour most likely to turn up quickly (most unseen cards of that colour). */
  private pickRouletteColor(view: PlayerView): Color {
    if (this.difficulty === 'easy') return COLORS[this.rng.int(4)]!;
    const unseen = this.unseenFaces(view);
    const counts: Record<Color, number> = { red: 0, blue: 0, green: 0, yellow: 0 };
    for (const c of unseen) if (c.color && !isWild(c)) counts[c.color]++;
    let best: Color = 'red';
    for (const col of COLORS) if (counts[col] > counts[best]) best = col;
    return best;
  }

  private pickSwapTarget(view: PlayerView): number {
    const targets = view.legal.swapTargets;
    if (this.difficulty === 'easy') return targets[this.rng.int(targets.length)]!;
    return [...targets].sort((a, b) => view.players[a]!.cardCount - view.players[b]!.cardCount)[0]!;
  }

  private shouldChallenge(view: PlayerView): boolean {
    if (this.difficulty === 'easy') return this.rng.int(100) < 20;
    const pending = view.pending;
    if (!pending || pending.kind !== 'challenge') return false;
    const offender = view.players[pending.offender]!;
    // The colour that was active before the Wild Draw Four is the second card from the top of the discard pile.
    const prev = view.discardTop[view.discardTop.length - 2];
    const prevColor = prev?.color ?? null;
    if (!prevColor) return false;
    if (this.memory.lacks(offender.seat, prevColor)) return false;
    // Probability the offender held at least one card of that colour, from the unseen card distribution.
    const unseen = this.unseenFaces(view);
    const share = unseen.length ? unseen.filter((c) => c.color === prevColor).length / unseen.length : 0.25;
    const pHas = 1 - Math.pow(1 - share, offender.cardCount);
    // Challenge EV: success saves us 4 and costs them 4; failure costs us 2 extra.
    return pHas > (this.difficulty === 'hard' ? 0.34 : 0.55);
  }

  private pickStack(view: PlayerView): Action | null {
    const seat = view.mySeat;
    const stackable = this.cards(view, view.legal.playable).filter(isDrawCard);
    if (!stackable.length) return null;
    // Easy stacks half the time; medium/hard always stack, using the smallest card that is legal.
    if (this.difficulty === 'easy' && this.rng.int(2) === 0) return null;
    stackable.sort((a, b) => drawValue(a) - drawValue(b));
    const card = stackable[0]!;
    return this.withColor(view, { type: 'play', seat, cardIds: [card.id] }, card);
  }

  private withColor(view: PlayerView, action: Extract<Action, { type: 'play' }>, card: CardFace): Action {
    if (isWild(card) && card.kind !== 'wild_roulette') {
      const rest = view.hand.filter((c) => !action.cardIds.includes(c.id));
      action.color = this.difficulty === 'easy' ? COLORS[this.rng.int(4)]! : (mostCommonColor(rest) as Color);
    }
    if (card.kind === 'number' && card.value === 7 && view.rules.sevenSwap && this.difficulty !== 'easy') {
      const others = view.players.filter((p) => p.seat !== view.mySeat && !p.eliminated);
      const best = others.sort((a, b) => a.cardCount - b.cardCount)[0];
      if (best) action.swapTarget = best.seat;
    }
    return action;
  }

  private pickPlay(view: PlayerView): Action | null {
    const seat = view.mySeat;
    const playable = this.cards(view, view.legal.playable);
    if (!playable.length) return null;

    if (this.difficulty === 'easy') {
      const numbers = playable.filter((c) => c.kind === 'number');
      const pool = numbers.length && this.rng.int(100) < 75 ? numbers : playable;
      const card = pool[this.rng.int(pool.length)]!;
      return this.withColor(view, { type: 'play', seat, cardIds: [card.id] }, card);
    }

    // Candidate plays: one per distinct face (identical cards are interchangeable).
    const seen = new Set<string>();
    const candidates: { card: Card; action: Action; score: number }[] = [];
    for (const card of playable) {
      const k = `${card.kind}|${card.color}|${card.value}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const ids = [card.id];
      if (view.rules.multiPlay && view.phase !== 'AFTER_DRAW') {
        for (const c of view.hand) if (c.id !== card.id && isSameRank(c, card)) ids.push(c.id);
      }
      const action = this.withColor(view, { type: 'play', seat, cardIds: ids }, card);
      candidates.push({ card, action, score: this.heuristic(view, card, ids.length) });
    }

    if (this.profile.samples > 0 && candidates.length > 1) {
      const actions = candidates.map((c) => c.action);
      if (view.legal.canDraw) actions.push({ type: 'draw', seat });
      const mc = evaluateCandidates(view, this.memory, actions, this.rng, {
        samples: this.profile.samples,
        depth: this.profile.depth,
      });
      if (mc) {
        candidates.forEach((c, i) => (c.score = c.score * 0.6 + mc[i]!));
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]!.action;
  }

  /** Heuristic value of playing `card` now (higher is better). */
  private heuristic(view: PlayerView, card: Card, count: number): number {
    const me = view.players[view.mySeat]!;
    const next = view.players[nextSeatOf(view, view.mySeat)]!;
    const threat = next.cardCount <= 2 ? 3 : next.cardCount <= 4 ? 1.5 : 0.5;
    let score = count * 1.2; // shedding more cards is good
    const sameColor = view.hand.filter((c) => c.color && c.color === card.color).length;
    score += sameColor * 0.35; // keep playing the colour we hold most
    if (isWild(card)) score -= me.cardCount > 3 ? 3 : 0.5; // save wilds for when they matter
    switch (card.kind) {
      case 'skip':
      case 'reverse':
        score += threat;
        break;
      case 'draw2':
      case 'draw4':
      case 'wild_draw4':
      case 'wild_draw6':
      case 'wild_draw10':
      case 'wild_reverse_draw4':
        score += threat + drawValue(card) * 0.25;
        break;
      case 'skip_all':
        score += 2.5;
        break;
      case 'discard_all':
        score += view.hand.filter((c) => c.color === card.color).length * 1.4;
        break;
      case 'wild_roulette':
        score += threat + 1;
        break;
      case 'number':
        score += (card.value ?? 0) * 0.08; // dump high numbers first
        if (card.value === 7 && view.rules.sevenSwap) {
          const minOther = Math.min(
            ...view.players.filter((p) => p.seat !== me.seat && !p.eliminated).map((p) => p.cardCount),
          );
          score += (me.cardCount - 1 - minOther) * 0.9;
        }
        if (card.value === 0 && view.rules.zeroRotate) {
          const prevSeat = nextSeatOf(view, me.seat, -view.direction as 1 | -1);
          score += (me.cardCount - 1 - view.players[prevSeat]!.cardCount) * 0.8;
        }
        break;
      default:
        break;
    }
    return score;
  }

  /** Faces not in our hand and not known to be in the discard pile. */
  private unseenFaces(view: PlayerView): CardFace[] {
    const pool = buildDeck(view.rules.deck);
    const known = [...view.hand, ...(this.memory.discardComplete ? this.memory.discard : view.discardTop)];
    for (const k of known) {
      const i = pool.findIndex((c) => c.kind === k.kind && c.color === k.color && c.value === k.value);
      if (i >= 0) pool.splice(i, 1);
    }
    return pool;
  }
}
