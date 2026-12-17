'use client';

import {
  AI_DIFFICULTIES,
  FORMAT_LABELS,
  GAME_MODES,
  MATCH_FORMATS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  MODE_LABELS,
  RULE_DESCRIPTIONS,
  TURN_TIMERS,
  buildRules,
  summarizeRules,
  validateRuleSet,
  type AiDifficulty,
  type GameMode,
  type MatchFormat,
  type RuleSet,
  type TurnTimer,
} from '@card-clash/game-config';
import { Minus, Plus } from 'lucide-react';
import { useMemo } from 'react';
import { Field, Segmented, Switch } from '@/components/ui/controls';

export interface MatchSettingsValue {
  mode: GameMode;
  matchFormat: MatchFormat;
  turnTimerSec: TurnTimer;
  aiDifficulty: AiDifficulty;
  /** Total seats (including you). */
  players: number;
  allowSpectators: boolean;
  /** Online create only: AI players to seat right away. */
  bots: number;
  rules: Partial<RuleSet>;
}

export const DEFAULT_MATCH: MatchSettingsValue = {
  mode: 'classic',
  matchFormat: 'single',
  turnTimerSec: 30,
  aiDifficulty: 'medium',
  players: 4,
  allowSpectators: true,
  bots: 0,
  rules: {},
};

const BOOL_FIELDS = [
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
  'wildDrawFourChallenge',
  'finalDrawCardCounts',
] as const;

export function effectiveRules(v: MatchSettingsValue): RuleSet {
  return buildRules(v.mode, { ...v.rules, matchFormat: v.matchFormat, turnTimerSec: v.turnTimerSec });
}

function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  label,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <button
        type="button"
        className="grid size-10 place-items-center rounded-xl bg-white/10 disabled:opacity-40"
        onClick={() => onChange(Math.max(min, value - step))}
        disabled={disabled || value <= min}
        aria-label={`Decrease ${label}`}
      >
        <Minus className="size-4" />
      </button>
      <output className="w-14 text-center text-lg font-bold tabular-nums" aria-live="polite">
        {value}
      </output>
      <button
        type="button"
        className="grid size-10 place-items-center rounded-xl bg-white/10 disabled:opacity-40"
        onClick={() => onChange(Math.min(max, value + step))}
        disabled={disabled || value >= max}
        aria-label={`Increase ${label}`}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

export function MatchSettings({
  value,
  onChange,
  variant,
  disabled,
}: {
  value: MatchSettingsValue;
  onChange: (v: MatchSettingsValue) => void;
  variant: 'offline' | 'online' | 'lobby';
  disabled?: boolean;
}) {
  const rules = useMemo(() => effectiveRules(value), [value]);
  const issues = useMemo(() => validateRuleSet(rules), [rules]);
  const set = (patch: Partial<MatchSettingsValue>) => onChange({ ...value, ...patch });
  const setRule = (patch: Partial<RuleSet>) => onChange({ ...value, rules: { ...value.rules, ...patch } });
  const custom = value.mode === 'custom';

  return (
    <div className="space-y-5">
      <Field label="Mode">
        <Segmented
          label="Mode"
          value={value.mode}
          onChange={(mode) => set({ mode, rules: mode === 'custom' ? value.rules : {} })}
          options={GAME_MODES.map((m) => ({ value: m, label: MODE_LABELS[m], disabled }))}
        />
        <ul className="flex flex-wrap gap-1.5 pt-1">
          {summarizeRules(rules)
            .slice(0, 6)
            .map((s) => (
              <li key={s} className="rounded-full bg-black/30 px-2 py-0.5 text-xs text-white/80">
                {s}
              </li>
            ))}
        </ul>
      </Field>

      <Field label={variant === 'offline' ? 'Players (including you)' : 'Max players'}>
        <Stepper label="players" value={value.players} min={MIN_PLAYERS} max={MAX_PLAYERS} onChange={(players) => set({ players, bots: Math.min(value.bots, players - 1) })} disabled={disabled} />
      </Field>

      {variant === 'online' && (
        <Field label="AI players to add now" hint="You can also add or remove AI players in the lobby.">
          <Stepper label="AI players" value={value.bots} min={0} max={value.players - 1} onChange={(bots) => set({ bots })} />
        </Field>
      )}

      <Field label={variant === 'offline' ? 'Computer difficulty' : 'AI difficulty'}>
        <Segmented
          label="AI difficulty"
          value={value.aiDifficulty}
          onChange={(aiDifficulty) => set({ aiDifficulty })}
          options={AI_DIFFICULTIES.map((d) => ({ value: d, label: d[0]!.toUpperCase() + d.slice(1), disabled }))}
        />
      </Field>

      <Field label="Match length">
        <Segmented
          label="Match length"
          value={value.matchFormat}
          onChange={(matchFormat) => set({ matchFormat })}
          options={MATCH_FORMATS.map((f) => ({
            value: f,
            label: f === 'points' ? `${rules.pointsTarget} points` : FORMAT_LABELS[f],
            disabled,
          }))}
        />
      </Field>

      <Field label="Turn timer">
        <Segmented
          label="Turn timer"
          value={value.turnTimerSec}
          onChange={(turnTimerSec) => set({ turnTimerSec })}
          options={TURN_TIMERS.map((t) => ({ value: t, label: t === 0 ? 'Off' : `${t}s`, disabled }))}
        />
      </Field>

      {variant !== 'offline' && (
        <label className="flex items-center justify-between gap-3">
          <span>
            <span className="block text-sm font-semibold">Allow spectators</span>
            <span className="block text-xs text-[var(--color-muted)]">People with the code can watch without seeing any hand.</span>
          </span>
          <Switch checked={value.allowSpectators} onCheckedChange={(allowSpectators) => set({ allowSpectators })} disabled={disabled} />
        </label>
      )}

      {custom && (
        <section className="space-y-4 rounded-2xl bg-black/25 p-3 ring-1 ring-white/10" aria-label="House rules">
          <h3 className="font-bold">House rules</h3>
          <Field label={RULE_DESCRIPTIONS.deck.label} hint={RULE_DESCRIPTIONS.deck.tooltip}>
            <Segmented
              label="Base deck"
              value={rules.deck}
              onChange={(deck) => setRule({ deck })}
              options={[
                { value: 'classic', label: 'Classic (108)', disabled },
                { value: 'no_mercy', label: 'No Mercy (168)', disabled },
              ]}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={RULE_DESCRIPTIONS.startingHandSize.label}>
              <Stepper label="starting hand" value={rules.startingHandSize} min={3} max={12} onChange={(startingHandSize) => setRule({ startingHandSize })} disabled={disabled} />
            </Field>
            <Field label={RULE_DESCRIPTIONS.clashPenalty.label}>
              <Stepper label="CLASH! penalty" value={rules.clashPenalty} min={1} max={6} onChange={(clashPenalty) => setRule({ clashPenalty })} disabled={disabled} />
            </Field>
            {rules.mercyElimination && (
              <Field label={RULE_DESCRIPTIONS.mercyThreshold.label}>
                <Stepper label="mercy limit" value={rules.mercyThreshold} min={10} max={60} step={5} onChange={(mercyThreshold) => setRule({ mercyThreshold })} disabled={disabled} />
              </Field>
            )}
            {value.matchFormat === 'points' && (
              <Field label={RULE_DESCRIPTIONS.pointsTarget.label}>
                <Stepper label="points target" value={rules.pointsTarget} min={100} max={5000} step={100} onChange={(pointsTarget) => setRule({ pointsTarget })} disabled={disabled} />
              </Field>
            )}
          </div>
          <div className="divide-y divide-white/10">
            {BOOL_FIELDS.map((f) => (
              <label key={f} className="flex items-center justify-between gap-3 py-2.5">
                <span>
                  <span className="block text-sm font-semibold">{RULE_DESCRIPTIONS[f].label}</span>
                  <span className="block text-xs text-[var(--color-muted)]">{RULE_DESCRIPTIONS[f].tooltip}</span>
                </span>
                <Switch checked={rules[f]} onCheckedChange={(v) => setRule({ [f]: v } as Partial<RuleSet>)} disabled={disabled} />
              </label>
            ))}
          </div>
        </section>
      )}

      {issues.length > 0 && (
        <ul role="alert" className="space-y-1 rounded-xl bg-rose-950/60 p-3 text-sm text-rose-200 ring-1 ring-rose-500/40">
          {issues.map((i) => (
            <li key={i.message}>{i.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
