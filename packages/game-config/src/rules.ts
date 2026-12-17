import { z } from 'zod';

export const GAME_MODES = ['classic', 'no_mercy', 'custom'] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const MATCH_FORMATS = ['single', 'first_to_2', 'first_to_3', 'points'] as const;
export type MatchFormat = (typeof MATCH_FORMATS)[number];

export const TURN_TIMERS = [5, 10, 15, 20, 25, 30, 45, 60, 0] as const;
export type TurnTimer = (typeof TURN_TIMERS)[number];
export const turnTimerSchema = z
  .number()
  .int()
  .refine((n): n is TurnTimer => (TURN_TIMERS as readonly number[]).includes(n), { message: 'Unsupported turn timer' });

export const AI_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type AiDifficulty = (typeof AI_DIFFICULTIES)[number];

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export const ruleSetSchema = z.object({
  mode: z.enum(GAME_MODES),
  deck: z.enum(['classic', 'no_mercy']),
  startingHandSize: z.number().int().min(3).max(12),
  /** Draw Two cards may be stacked on Draw Two cards. */
  stackDrawTwo: z.boolean(),
  /** Draw Four (and higher) cards may be stacked on Draw Four (and higher) cards. */
  stackDrawFour: z.boolean(),
  /** Draw cards of different values may be stacked on each other. */
  stackMixed: z.boolean(),
  /** A stacked card must have an equal or higher draw value than the last draw card played. */
  stackEqualOrHigher: z.boolean(),
  zeroRotate: z.boolean(),
  sevenSwap: z.boolean(),
  jumpIn: z.boolean(),
  multiPlay: z.boolean(),
  drawUntilPlayable: z.boolean(),
  /** You must play when able: no voluntary draw while holding a playable card, and a playable drawn card is played. */
  forcedPlay: z.boolean(),
  mercyElimination: z.boolean(),
  mercyThreshold: z.number().int().min(10).max(60),
  clashPenalty: z.number().int().min(1).max(6),
  wildDrawFourChallenge: z.boolean(),
  /** If the round's final card is a draw card, the next player still draws (Classic). */
  finalDrawCardCounts: z.boolean(),
  turnTimerSec: turnTimerSchema,
  matchFormat: z.enum(MATCH_FORMATS),
  pointsTarget: z.number().int().min(100).max(5000),
});

export type RuleSet = z.infer<typeof ruleSetSchema>;

const CLASSIC_RULES: RuleSet = Object.freeze({
  mode: 'classic',
  deck: 'classic',
  startingHandSize: 7,
  stackDrawTwo: false,
  stackDrawFour: false,
  stackMixed: false,
  stackEqualOrHigher: false,
  zeroRotate: false,
  sevenSwap: false,
  jumpIn: false,
  multiPlay: false,
  drawUntilPlayable: false,
  forcedPlay: false,
  mercyElimination: false,
  mercyThreshold: 25,
  clashPenalty: 2,
  wildDrawFourChallenge: true,
  finalDrawCardCounts: true,
  turnTimerSec: 20,
  matchFormat: 'single',
  pointsTarget: 500,
}) as RuleSet;

const NO_MERCY_RULES: RuleSet = Object.freeze({
  mode: 'no_mercy',
  deck: 'no_mercy',
  startingHandSize: 7,
  // Product decision: draw cards are never answered with another draw card in the preset modes — the
  // player hit by a draw card takes the cards. (The official No Mercy sheet allows stacking; Custom
  // rooms can still switch it on.)
  stackDrawTwo: false,
  stackDrawFour: false,
  stackMixed: false,
  stackEqualOrHigher: false,
  zeroRotate: true,
  sevenSwap: true,
  jumpIn: false,
  multiPlay: false,
  drawUntilPlayable: true,
  forcedPlay: true,
  mercyElimination: true,
  mercyThreshold: 25,
  clashPenalty: 2,
  wildDrawFourChallenge: false,
  finalDrawCardCounts: false,
  turnTimerSec: 20,
  matchFormat: 'single',
  pointsTarget: 1000,
}) as RuleSet;

const CUSTOM_DEFAULT_RULES: RuleSet = Object.freeze({
  ...CLASSIC_RULES,
  mode: 'custom',
  // Stacking is opt-in: a Custom room starts like the preset modes and the host may switch it on.
  stackDrawTwo: false,
  stackDrawFour: false,
  stackMixed: false,
  stackEqualOrHigher: false,
  wildDrawFourChallenge: false,
  zeroRotate: true,
  sevenSwap: true,
}) as RuleSet;

/** Rule fields a Custom room may change. Classic and No Mercy rule sets are fixed except timer and format. */
export const CUSTOMIZABLE_FIELDS = [
  'deck',
  'startingHandSize',
  'stackDrawTwo',
  'stackDrawFour',
  'stackMixed',
  'stackEqualOrHigher',
  'zeroRotate',
  'sevenSwap',
  'jumpIn',
  'multiPlay',
  'drawUntilPlayable',
  'forcedPlay',
  'mercyElimination',
  'mercyThreshold',
  'clashPenalty',
  'wildDrawFourChallenge',
  'finalDrawCardCounts',
  'turnTimerSec',
  'matchFormat',
  'pointsTarget',
] as const satisfies readonly (keyof RuleSet)[];

/** Fields any mode may change. */
export const ALWAYS_CONFIGURABLE = ['turnTimerSec', 'matchFormat'] as const satisfies readonly (keyof RuleSet)[];

export function presetRules(mode: GameMode): RuleSet {
  switch (mode) {
    case 'classic':
      return { ...CLASSIC_RULES };
    case 'no_mercy':
      return { ...NO_MERCY_RULES };
    case 'custom':
      return { ...CUSTOM_DEFAULT_RULES };
  }
}

/**
 * Build the effective rule set for a room. For Classic and No Mercy only the timer and match format may be
 * overridden — all other fields are forced to the official preset, so house rules can never leak in.
 */
export function buildRules(mode: GameMode, overrides: Partial<RuleSet> = {}): RuleSet {
  const base = presetRules(mode);
  const allowed: readonly (keyof RuleSet)[] = mode === 'custom' ? CUSTOMIZABLE_FIELDS : ALWAYS_CONFIGURABLE;
  const merged: Record<string, unknown> = { ...base };
  for (const key of allowed) {
    if (overrides[key] !== undefined) merged[key] = overrides[key];
  }
  merged.mode = mode;
  // Classic points matches always use the official 500 target; No Mercy uses 1000.
  if (mode === 'classic') merged.pointsTarget = 500;
  if (mode === 'no_mercy') merged.pointsTarget = 1000;
  return ruleSetSchema.parse(merged);
}

export interface RuleIssue {
  field: keyof RuleSet | 'general';
  message: string;
}

/** Validate combinations of rules. Returns an empty array when the rule set can be played. */
export function validateRuleSet(rules: RuleSet, playerCount?: number): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const parsed = ruleSetSchema.safeParse(rules);
  if (!parsed.success) {
    for (const i of parsed.error.issues) {
      issues.push({ field: (i.path[0] as keyof RuleSet) ?? 'general', message: i.message });
    }
    return issues;
  }
  if (rules.stackMixed && !(rules.stackDrawTwo && rules.stackDrawFour)) {
    issues.push({
      field: 'stackMixed',
      message: 'Mixed stacking needs both Draw Two stacking and Draw Four stacking turned on.',
    });
  }
  if (rules.wildDrawFourChallenge && rules.deck !== 'classic') {
    issues.push({
      field: 'wildDrawFourChallenge',
      message: 'Wild Draw Four challenges need the Classic deck (the No Mercy deck has no Wild Draw Four).',
    });
  }
  if (rules.wildDrawFourChallenge && rules.stackDrawFour) {
    issues.push({
      field: 'wildDrawFourChallenge',
      message: 'Wild Draw Four challenges cannot be combined with Draw Four stacking.',
    });
  }
  if (rules.mercyElimination && rules.mercyThreshold <= rules.startingHandSize + 2) {
    issues.push({
      field: 'mercyThreshold',
      message: 'The elimination threshold must be at least 3 cards above the starting hand size.',
    });
  }
  if (rules.matchFormat === 'points' && rules.pointsTarget < 100) {
    issues.push({ field: 'pointsTarget', message: 'Points target must be at least 100.' });
  }
  if (playerCount !== undefined) {
    if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
      issues.push({ field: 'general', message: `A match needs ${MIN_PLAYERS}–${MAX_PLAYERS} players.` });
    }
    const deckSize = rules.deck === 'classic' ? 108 : 168;
    if (playerCount * rules.startingHandSize + 10 > deckSize) {
      issues.push({ field: 'startingHandSize', message: 'Starting hands are too large for this deck.' });
    }
  }
  return issues;
}

export function matchWinsNeeded(format: MatchFormat): number | null {
  switch (format) {
    case 'single':
      return 1;
    case 'first_to_2':
      return 2;
    case 'first_to_3':
      return 3;
    case 'points':
      return null;
  }
}

export const MODE_LABELS: Record<GameMode, string> = {
  classic: 'Classic',
  no_mercy: 'No Mercy',
  custom: 'Custom',
};

export const FORMAT_LABELS: Record<MatchFormat, string> = {
  single: 'Single round',
  first_to_2: 'Best of 3 · first to 2',
  first_to_3: 'Best of 5 · first to 3',
  points: 'Points match',
};

export interface RuleDescription {
  field: keyof RuleSet;
  label: string;
  tooltip: string;
}

/** Labels and tooltip text for every configurable rule (used by the Custom rule editor and lobby). */
export const RULE_DESCRIPTIONS: Record<(typeof CUSTOMIZABLE_FIELDS)[number], RuleDescription> = {
  deck: {
    field: 'deck',
    label: 'Base deck',
    tooltip: 'Classic uses 108 cards. No Mercy uses 168 cards with Skip Everyone, Discard All and huge wild draw cards.',
  },
  startingHandSize: {
    field: 'startingHandSize',
    label: 'Starting hand',
    tooltip: 'How many cards each player is dealt at the start of a round.',
  },
  stackDrawTwo: {
    field: 'stackDrawTwo',
    label: 'Stack Draw Two',
    tooltip: 'When a Draw Two hits you, you may answer with another Draw Two and pass the growing penalty on.',
  },
  stackDrawFour: {
    field: 'stackDrawFour',
    label: 'Stack Draw Four',
    tooltip: 'When a Draw Four (or bigger) hits you, you may answer with another Draw Four or bigger card.',
  },
  stackMixed: {
    field: 'stackMixed',
    label: 'Mixed stacking',
    tooltip: 'Draw cards of different sizes may be stacked on each other (for example a Draw Four on a Draw Two).',
  },
  stackEqualOrHigher: {
    field: 'stackEqualOrHigher',
    label: 'Equal or higher only',
    tooltip:
      'A stacked card must be worth at least as many cards as the last draw card played. No Draw Two on a Draw Four.',
  },
  zeroRotate: {
    field: 'zeroRotate',
    label: '0 rotates hands',
    tooltip: 'Playing a 0 makes every active player pass their hand to the next player in the direction of play.',
  },
  sevenSwap: {
    field: 'sevenSwap',
    label: '7 swaps hands',
    tooltip: 'Playing a 7 makes you swap your hand with an opponent of your choice.',
  },
  jumpIn: {
    field: 'jumpIn',
    label: 'Jump-in',
    tooltip: 'Anyone holding a card identical (same colour and symbol) to the top card may play it out of turn. Play continues from them.',
  },
  multiPlay: {
    field: 'multiPlay',
    label: 'Play multiples',
    tooltip: 'Play several cards of the same number or symbol in one turn. Their effects add up.',
  },
  drawUntilPlayable: {
    field: 'drawUntilPlayable',
    label: 'Draw until playable',
    tooltip: 'When you draw, keep drawing until you get a card you can play.',
  },
  forcedPlay: {
    field: 'forcedPlay',
    label: 'Forced play',
    tooltip: 'If you can play, you must. You cannot draw on purpose, and a playable drawn card is played automatically.',
  },
  mercyElimination: {
    field: 'mercyElimination',
    label: 'Mercy elimination',
    tooltip: 'A player who ever holds the threshold number of cards (or more) is knocked out of the round.',
  },
  mercyThreshold: {
    field: 'mercyThreshold',
    label: 'Elimination threshold',
    tooltip: 'Hand size that knocks a player out when mercy elimination is on.',
  },
  clashPenalty: {
    field: 'clashPenalty',
    label: 'CLASH! penalty',
    tooltip: 'Cards drawn if you are caught with one card left without calling CLASH!.',
  },
  wildDrawFourChallenge: {
    field: 'wildDrawFourChallenge',
    label: 'Wild Draw Four challenge',
    tooltip: 'The victim of a Wild Draw Four may challenge it. If it was played illegally the attacker draws 4; otherwise the challenger draws 6.',
  },
  finalDrawCardCounts: {
    field: 'finalDrawCardCounts',
    label: 'Final draw card counts',
    tooltip: 'If the winning card is a draw card, the next player still draws those cards before points are counted.',
  },
  turnTimerSec: {
    field: 'turnTimerSec',
    label: 'Turn timer',
    tooltip: 'Seconds per decision. When it runs out the game makes a safe legal move for you.',
  },
  matchFormat: {
    field: 'matchFormat',
    label: 'Match format',
    tooltip: 'Single round, first to 2 or 3 round wins, or first to a points target.',
  },
  pointsTarget: {
    field: 'pointsTarget',
    label: 'Points target',
    tooltip: 'Round winners score the cards left in opponents’ hands. First to this total wins the match.',
  },
};

/** Human-readable summary of the active rules for the lobby / in-game rules panel. */
export function summarizeRules(rules: RuleSet): string[] {
  const out: string[] = [];
  out.push(`${rules.deck === 'classic' ? 'Classic 108-card' : 'No Mercy 168-card'} deck`);
  out.push(`${rules.startingHandSize} cards each`);
  const stack: string[] = [];
  if (rules.stackDrawTwo) stack.push('+2');
  if (rules.stackDrawFour) stack.push('+4 and up');
  if (stack.length) {
    out.push(
      `Stacking ${stack.join(' & ')}${rules.stackMixed ? ', mixed' : ''}${rules.stackEqualOrHigher ? ', equal or higher' : ''}`,
    );
  } else out.push('No stacking');
  if (rules.zeroRotate) out.push('0 rotates all hands');
  if (rules.sevenSwap) out.push('7 swaps hands');
  if (rules.jumpIn) out.push('Jump-in');
  if (rules.multiPlay) out.push('Play multiples');
  if (rules.drawUntilPlayable) out.push('Draw until playable');
  if (rules.forcedPlay) out.push('Forced play');
  if (rules.mercyElimination) out.push(`Mercy: out at ${rules.mercyThreshold}+ cards`);
  if (rules.wildDrawFourChallenge) out.push('Wild Draw Four challenge');
  if (rules.finalDrawCardCounts) out.push('Final draw card counts');
  out.push(`CLASH! penalty: ${rules.clashPenalty} cards`);
  out.push(rules.turnTimerSec ? `${rules.turnTimerSec}s turns` : 'No turn timer');
  out.push(rules.matchFormat === 'points' ? `First to ${rules.pointsTarget} points` : FORMAT_LABELS[rules.matchFormat]);
  return out;
}
