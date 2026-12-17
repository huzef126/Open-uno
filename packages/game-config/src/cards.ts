/**
 * Card model, card metadata and deck builders.
 *
 * Deck compositions follow the published instruction sheets (see docs/RULES.md):
 *  - Classic: 108 cards.
 *  - No Mercy: 168 cards.
 */

export const COLORS = ['red', 'blue', 'green', 'yellow'] as const;
export type Color = (typeof COLORS)[number];

export const CARD_KINDS = [
  'number',
  'skip',
  'reverse',
  'draw2',
  'wild',
  'wild_draw4',
  // No Mercy cards
  'draw4',
  'skip_all',
  'discard_all',
  'wild_reverse_draw4',
  'wild_draw6',
  'wild_draw10',
  'wild_roulette',
] as const;
export type CardKind = (typeof CARD_KINDS)[number];

export interface Card {
  /** Opaque per-round identifier. Never derived from the card face, so it leaks nothing. */
  id: string;
  kind: CardKind;
  /** null for wild cards */
  color: Color | null;
  /** 0–9 for number cards, otherwise null */
  value: number | null;
}

/** A card face without identity (used by deck definitions and tests). */
export type CardFace = Omit<Card, 'id'>;

export type DeckType = 'classic' | 'no_mercy';

const WILD_KINDS: ReadonlySet<CardKind> = new Set([
  'wild',
  'wild_draw4',
  'wild_reverse_draw4',
  'wild_draw6',
  'wild_draw10',
  'wild_roulette',
]);

const DRAW_VALUES: Partial<Record<CardKind, number>> = {
  draw2: 2,
  draw4: 4,
  wild_draw4: 4,
  wild_reverse_draw4: 4,
  wild_draw6: 6,
  wild_draw10: 10,
};

export function isWild(card: Pick<Card, 'kind'>): boolean {
  return WILD_KINDS.has(card.kind);
}

/** Penalty size of a draw card, or 0 when the card is not a draw card. */
export function drawValue(card: Pick<Card, 'kind'>): number {
  return DRAW_VALUES[card.kind] ?? 0;
}

export function isDrawCard(card: Pick<Card, 'kind'>): boolean {
  return drawValue(card) > 0;
}

export function isActionCard(card: Pick<Card, 'kind'>): boolean {
  return card.kind !== 'number';
}

/** Stacking family used when mixed stacking is disabled ("Progressive" house rule). */
export function drawFamily(card: Pick<Card, 'kind'>): 'two' | 'four_plus' | null {
  const v = drawValue(card);
  if (v === 0) return null;
  return v === 2 ? 'two' : 'four_plus';
}

/**
 * Official point values: number cards = face value, coloured action cards = 20, wild cards = 50.
 * (Classic sheet and No Mercy "Optional Victory Method".)
 */
export function cardPoints(card: Pick<Card, 'kind' | 'value'>): number {
  if (card.kind === 'number') return card.value ?? 0;
  if (WILD_KINDS.has(card.kind)) return 50;
  return 20;
}

/** Two cards are "identical" (for jump-in) when colour, kind and number all match. Wilds never are. */
export function isIdentical(a: CardFace, b: CardFace): boolean {
  return !isWild(a) && a.kind === b.kind && a.color === b.color && a.value === b.value;
}

/** Same rank (kind and number) regardless of colour — used for multi-card plays. */
export function isSameRank(a: CardFace, b: CardFace): boolean {
  return a.kind === b.kind && a.value === b.value;
}

function pushN(out: CardFace[], n: number, face: CardFace) {
  for (let i = 0; i < n; i++) out.push({ ...face });
}

/** Classic 108-card deck: per colour one 0, two each of 1–9, two Skip/Reverse/Draw Two; 4 Wild; 4 Wild Draw Four. */
export function buildClassicDeck(): CardFace[] {
  const out: CardFace[] = [];
  for (const color of COLORS) {
    pushN(out, 1, { kind: 'number', color, value: 0 });
    for (let v = 1; v <= 9; v++) pushN(out, 2, { kind: 'number', color, value: v });
    pushN(out, 2, { kind: 'skip', color, value: null });
    pushN(out, 2, { kind: 'reverse', color, value: null });
    pushN(out, 2, { kind: 'draw2', color, value: null });
  }
  pushN(out, 4, { kind: 'wild', color: null, value: null });
  pushN(out, 4, { kind: 'wild_draw4', color: null, value: null });
  return out;
}

/**
 * No Mercy 168-card deck.
 * Per colour: two each of 0–9 (80), Skip ×3, Reverse ×3, Draw Two ×3, Discard All ×3,
 * Draw Four ×2, Skip Everyone ×2. Wilds: Reverse Draw Four ×8, Draw Six ×4, Draw Ten ×4, Colour Roulette ×8.
 */
export function buildNoMercyDeck(): CardFace[] {
  const out: CardFace[] = [];
  for (const color of COLORS) {
    for (let v = 0; v <= 9; v++) pushN(out, 2, { kind: 'number', color, value: v });
    pushN(out, 3, { kind: 'skip', color, value: null });
    pushN(out, 3, { kind: 'reverse', color, value: null });
    pushN(out, 3, { kind: 'draw2', color, value: null });
    pushN(out, 3, { kind: 'discard_all', color, value: null });
    pushN(out, 2, { kind: 'draw4', color, value: null });
    pushN(out, 2, { kind: 'skip_all', color, value: null });
  }
  pushN(out, 8, { kind: 'wild_reverse_draw4', color: null, value: null });
  pushN(out, 4, { kind: 'wild_draw6', color: null, value: null });
  pushN(out, 4, { kind: 'wild_draw10', color: null, value: null });
  pushN(out, 8, { kind: 'wild_roulette', color: null, value: null });
  return out;
}

export function buildDeck(type: DeckType): CardFace[] {
  return type === 'classic' ? buildClassicDeck() : buildNoMercyDeck();
}

export const DECK_SIZES: Record<DeckType, number> = { classic: 108, no_mercy: 168 };

export const CARD_LABELS: Record<CardKind, string> = {
  number: 'Number',
  skip: 'Skip',
  reverse: 'Reverse',
  draw2: 'Draw Two',
  wild: 'Wild',
  wild_draw4: 'Wild Draw Four',
  draw4: 'Draw Four',
  skip_all: 'Skip Everyone',
  discard_all: 'Discard All',
  wild_reverse_draw4: 'Wild Reverse Draw Four',
  wild_draw6: 'Wild Draw Six',
  wild_draw10: 'Wild Draw Ten',
  wild_roulette: 'Wild Colour Roulette',
};

export const COLOR_LABELS: Record<Color, string> = {
  red: 'Red',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
};

export function describeCard(card: CardFace): string {
  if (card.kind === 'number') return `${card.color ? COLOR_LABELS[card.color] : ''} ${card.value}`.trim();
  const label = CARD_LABELS[card.kind];
  return card.color ? `${COLOR_LABELS[card.color]} ${label}` : label;
}
