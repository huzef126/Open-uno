/* Test helpers: build matches and rig exact table situations using short card codes. */
import { buildRules, type Card, type CardFace, type Color, type GameMode, type RuleSet } from '@card-clash/game-config';
import { applyAction, createMatch } from './engine';
import { checkInvariants } from './invariants';
import { seededRng, type Rng } from './rng';
import type { Action, ApplyResult, GameState } from './types';

const COLOR_CODES: Record<string, Color> = { r: 'red', b: 'blue', g: 'green', y: 'yellow' };

/**
 * Card codes: r5 (red 5), bS (skip), gR (reverse), y+2, r+4 (coloured draw four), rSA (skip everyone),
 * rDA (discard all), W (wild), W+4 (wild draw four), WR+4, W+6, W+10, WRL (colour roulette).
 */
export function parseCode(code: string): CardFace {
  switch (code) {
    case 'W':
      return { kind: 'wild', color: null, value: null };
    case 'W+4':
      return { kind: 'wild_draw4', color: null, value: null };
    case 'WR+4':
      return { kind: 'wild_reverse_draw4', color: null, value: null };
    case 'W+6':
      return { kind: 'wild_draw6', color: null, value: null };
    case 'W+10':
      return { kind: 'wild_draw10', color: null, value: null };
    case 'WRL':
      return { kind: 'wild_roulette', color: null, value: null };
  }
  const color = COLOR_CODES[code[0]!];
  if (!color) throw new Error(`bad card code ${code}`);
  const rest = code.slice(1);
  if (/^\d$/.test(rest)) return { kind: 'number', color, value: Number(rest) };
  const kinds: Record<string, CardFace['kind']> = {
    S: 'skip',
    R: 'reverse',
    '+2': 'draw2',
    '+4': 'draw4',
    SA: 'skip_all',
    DA: 'discard_all',
  };
  const kind = kinds[rest];
  if (!kind) throw new Error(`bad card code ${code}`);
  return { kind, color, value: null };
}

export function codeOf(c: CardFace): string {
  const col = c.color ? c.color[0] : '';
  switch (c.kind) {
    case 'number':
      return `${col}${c.value}`;
    case 'skip':
      return `${col}S`;
    case 'reverse':
      return `${col}R`;
    case 'draw2':
      return `${col}+2`;
    case 'draw4':
      return `${col}+4`;
    case 'skip_all':
      return `${col}SA`;
    case 'discard_all':
      return `${col}DA`;
    case 'wild':
      return 'W';
    case 'wild_draw4':
      return 'W+4';
    case 'wild_reverse_draw4':
      return 'WR+4';
    case 'wild_draw6':
      return 'W+6';
    case 'wild_draw10':
      return 'W+10';
    case 'wild_roulette':
      return 'WRL';
  }
}

export const T0 = 1_700_000_000_000;

export function newMatch(
  mode: GameMode,
  players: number,
  overrides: Partial<RuleSet> = {},
  seed: number | string = 1,
): { state: GameState; rng: Rng } {
  const rng = seededRng(seed);
  const rules = buildRules(mode, overrides);
  const { state } = createMatch(
    {
      matchId: 'm1',
      rules,
      participants: Array.from({ length: players }, (_, i) => ({
        id: `p${i}`,
        name: `P${i}`,
        avatar: 'fox',
        color: 'sky',
        isBot: false,
      })),
    },
    { rng, now: T0 },
  );
  return { state, rng };
}

export interface RigSpec {
  hands: Record<number, string[]>;
  top: string;
  /** Active colour (defaults to the top card's colour). */
  color?: Color;
  current?: number;
  direction?: 1 | -1;
  /** Cards placed on top of the draw pile, first = drawn first. */
  drawTop?: string[];
}

/** Rearrange a fresh match's cards into an exact situation, keeping card conservation intact. */
export function rig(state: GameState, spec: RigSpec): GameState {
  const s = structuredClone(state);
  const pool: Card[] = [...s.drawPile, ...s.discardPile, ...s.setAside, ...s.players.flatMap((p) => p.hand)];
  const take = (code: string): Card => {
    const face = parseCode(code);
    const i = pool.findIndex((c) => c.kind === face.kind && c.color === face.color && c.value === face.value);
    if (i < 0) throw new Error(`no card ${code} left in deck`);
    return pool.splice(i, 1)[0]!;
  };
  for (const p of s.players) p.hand = [];
  for (const [seat, codes] of Object.entries(spec.hands)) s.players[Number(seat)]!.hand = codes.map(take);
  const top = take(spec.top);
  const drawTop = (spec.drawTop ?? []).map(take);
  // Any seat not specified keeps a filler hand of 5 number cards so it stays in the game.
  for (const p of s.players) {
    if (spec.hands[p.seat] === undefined) {
      for (let i = 0; i < 5; i++) {
        const idx = pool.findIndex((c) => c.kind === 'number');
        p.hand.push(pool.splice(idx, 1)[0]!);
      }
    }
  }
  s.discardPile = [top];
  s.setAside = [];
  s.drawPile = [...pool, ...drawTop.reverse()];
  s.activeColor = spec.color ?? top.color;
  s.current = spec.current ?? 0;
  s.direction = spec.direction ?? 1;
  s.phase = 'PLAYER_TURN';
  s.pendingPenalty = null;
  s.pendingColor = null;
  s.pendingSwap = null;
  s.pendingChallenge = null;
  s.pendingRoulette = null;
  s.drawnCardId = null;
  s.clashVulnerable = null;
  for (const p of s.players) {
    p.eliminated = false;
    p.clashDeclared = false;
  }
  return s;
}

/** Find a card id in a seat's hand by code. */
export function id(state: GameState, seat: number, code: string): string {
  const face = parseCode(code);
  const c = state.players[seat]!.hand.find(
    (x) => x.kind === face.kind && x.color === face.color && x.value === face.value,
  );
  if (!c) throw new Error(`seat ${seat} has no ${code}: ${state.players[seat]!.hand.map(codeOf).join(',')}`);
  return c.id;
}

export function hand(state: GameState, seat: number): string[] {
  return state.players[seat]!.hand.map(codeOf);
}

/** Apply actions in order, asserting invariants after each. */
export function run(state: GameState, actions: Action[], rng: Rng = seededRng(99), now = T0): ApplyResult {
  let res: ApplyResult = { state, events: [] };
  const events: ApplyResult['events'] = [];
  for (const a of actions) {
    res = applyAction(res.state, a, { rng, now });
    events.push(...res.events);
    const errs = checkInvariants(res.state);
    if (errs.length) throw new Error(`invariants broken after ${JSON.stringify(a)}: ${errs.join('; ')}`);
  }
  return { state: res.state, events };
}

export function play(state: GameState, seat: number, code: string, extra: Partial<Action> = {}): Action {
  return { type: 'play', seat, cardIds: [id(state, seat, code)], ...extra } as Action;
}
