import { COLOR_LABELS, describeCard } from '@card-clash/game-config';
import type { GameEvent, PublicGameView } from '@card-clash/game-engine';

export const AVATAR_EMOJI: Record<string, string> = {
  fox: '🦊',
  owl: '🦉',
  cat: '🐱',
  panda: '🐼',
  tiger: '🐯',
  frog: '🐸',
  bear: '🐻',
  koala: '🐨',
  penguin: '🐧',
  shark: '🦈',
  dragon: '🐲',
  robot: '🤖',
};

/** Human-readable text for notable events (event feed + screen-reader announcements). Null = not worth showing. */
export function describeEvent(e: GameEvent, view: PublicGameView, mySeat: number | null): string | null {
  const name = (seat: number) => (seat === mySeat ? 'You' : (view.players[seat]?.name ?? `Seat ${seat + 1}`));
  const verb = (seat: number, you: string, them: string) => (seat === mySeat ? you : them);
  switch (e.type) {
    case 'round-started':
      return `Round ${e.round} — ${name(e.first)} ${verb(e.first, 'go', 'goes')} first`;
    case 'card-played':
      return `${name(e.seat)} played ${e.cards.map(describeCard).join(' + ')}${e.jumpIn ? ' (jump-in!)' : ''}`;
    case 'cards-drawn':
      if (e.reason === 'draw' && e.count === 1) return null;
      return `${name(e.seat)} ${verb(e.seat, 'draw', 'draws')} ${e.count} card${e.count === 1 ? '' : 's'}${
        e.reason === 'penalty' ? '' : e.reason === 'clash' ? ' (CLASH! penalty)' : e.reason === 'challenge' ? ' (challenge)' : ''
      }`;
    case 'cards-revealed':
      return `${name(e.seat)} revealed ${e.cards.length} card${e.cards.length === 1 ? '' : 's'} hunting for ${COLOR_LABELS[e.color]}`;
    case 'color-chosen':
      return `${name(e.seat)} chose ${COLOR_LABELS[e.color]}`;
    case 'skipped':
      return e.seats.length > 1 ? 'Everyone is skipped!' : `${name(e.seats[0]!)} ${verb(e.seats[0]!, 'are', 'is')} skipped`;
    case 'direction-changed':
      return `Direction reversed ${e.direction === 1 ? '↻' : '↺'}`;
    case 'penalty-stacked':
      return `${name(e.seat)} stacked — penalty is now +${e.amount}`;
    case 'penalty-applied':
      return `${name(e.seat)} ${verb(e.seat, 'take', 'takes')} +${e.amount}`;
    case 'hands-rotated':
      return 'Everyone passes their hand!';
    case 'swap-pending':
      return `${name(e.seat)} ${verb(e.seat, 'choose', 'chooses')} someone to swap hands with`;
    case 'hands-swapped':
      return `${name(e.a)} swapped hands with ${name(e.b)}`;
    case 'discarded-all':
      return `${name(e.seat)} discarded ${e.cards.length} extra card${e.cards.length === 1 ? '' : 's'}`;
    case 'challenge-issued':
      return `${name(e.challenger)} challenged ${name(e.offender)}!`;
    case 'challenge-result':
      return e.guilty ? `Challenge succeeded — ${name(e.offender)} was bluffing` : `Challenge failed — ${name(e.offender)} played fair`;
    case 'player-eliminated':
      return `${name(e.seat)} ${verb(e.seat, 'were', 'was')} knocked out with ${e.cardCount} cards (No Mercy!)`;
    case 'clash-declared':
      return `${name(e.seat)}: CLASH!`;
    case 'clash-caught':
      return `${name(e.by)} caught ${name(e.seat)} — +${e.penalty}!`;
    case 'deck-reshuffled':
      return 'Discard pile shuffled into a new deck';
    case 'timeout':
      return `${name(e.seat)} ran out of time`;
    case 'round-finished':
      return `${name(e.summary.winner)} won round ${e.summary.round}!`;
    case 'match-finished':
      return `${name(e.winner)} won the match!`;
    case 'turn-changed':
    case 'hand-revealed':
      return null;
  }
}

export function phasePrompt(view: PublicGameView, mySeat: number | null): string {
  const cur = view.players[view.current];
  const mine = view.current === mySeat;
  const who = mine ? 'Your' : `${cur?.name ?? '…'}’s`;
  switch (view.phase) {
    case 'PLAYER_TURN':
      return `${who} turn`;
    case 'AFTER_DRAW':
      return mine ? 'Play the card you drew, or pass' : `${cur?.name} drew a card`;
    case 'DRAW_PENALTY':
      return mine ? `Stack a draw card or take +${view.pendingPenalty?.amount ?? 0}` : `${cur?.name} faces +${view.pendingPenalty?.amount ?? 0}`;
    case 'AWAITING_COLOR':
      return mine ? 'Choose a colour' : `${cur?.name} is choosing a colour`;
    case 'AWAITING_SWAP':
      return mine ? 'Choose a hand to swap with' : `${cur?.name} is choosing who to swap with`;
    case 'AWAITING_CHALLENGE':
      return mine ? 'Challenge the Wild Draw Four?' : `${cur?.name} is deciding whether to challenge`;
    case 'AWAITING_ROULETTE':
      return mine ? 'Colour Roulette — pick a colour' : `${cur?.name} is spinning the roulette`;
    case 'ROUND_FINISHED':
      return 'Round over';
    case 'MATCH_FINISHED':
      return 'Match over';
  }
}
