'use client';

import { BotBrain, CATCH_GRACE_MS, botThinkDelay, eventAnimationMs } from '@card-clash/ai-engine';
import {
  EngineError,
  applyAction,
  autoResolveSeat,
  computeStandings,
  cryptoRng,
  projectEvent,
  seededRng,
  toPlayerView,
  toPublicView,
  type Action,
  type ApplyResult,
  type GameEvent,
  type GameState,
} from '@card-clash/game-engine';
import { recordOfflineResult, saveGame, type OfflineSave } from '@/lib/offline-db';
import type { GameController, Intent, IntentResult, TableSnapshot } from './types';

const HUMAN = 0;

export function intentToAction(intent: Intent, seat: number): Action {
  switch (intent.type) {
    case 'play':
      return { type: 'play', seat, cardIds: intent.cardIds, color: intent.color, swapTarget: intent.swapTarget };
    case 'choose-color':
      return { type: 'choose-color', seat, color: intent.color };
    case 'swap':
      return { type: 'swap', seat, target: intent.target };
    case 'catch-clash':
      return { type: 'catch-clash', seat, target: intent.target };
    default:
      return { type: intent.type, seat } as Action;
  }
}

/**
 * Runs a whole match locally: the same pure engine as the server, bots that only see their own view,
 * timers, and an IndexedDB save after every move so the match survives reloads and works offline.
 */
export class OfflineController implements GameController {
  readonly kind = 'offline' as const;
  private state: GameState;
  private brains = new Map<number, BotBrain>();
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(e: GameEvent) => void>();
  private snapshot: TableSnapshot | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  /** When the table finishes animating the latest moves (bots wait for it). */
  private animUntil = 0;
  private readonly rng = cryptoRng();
  private disposed = false;
  private saving: Promise<void> = Promise.resolve();

  constructor(private save: OfflineSave) {
    let s = save.state;
    // A resumed save gets a fresh deadline instead of timing out immediately.
    if (s.deadline !== null && s.rules.turnTimerSec > 0) s = { ...s, deadline: Date.now() + s.rules.turnTimerSec * 1000 };
    else if (s.deadline !== null) s = { ...s, deadline: Date.now() + 15_000 };
    this.state = s;
    for (const p of s.players) {
      if (p.seat !== HUMAN) this.brains.set(p.seat, new BotBrain(p.seat, save.difficulty, seededRng(`${save.id}:${p.seat}:${Date.now()}`)));
    }
    this.rebuild();
    this.schedule();
  }

  get id() {
    return this.save.id;
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onEvent(listener: (e: GameEvent) => void) {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  getSnapshot() {
    return this.snapshot;
  }

  private rebuild() {
    const pv = toPlayerView(this.state, HUMAN);
    const result =
      this.state.phase === 'MATCH_FINISHED' && this.state.matchWinner !== null
        ? {
            matchId: this.state.matchId,
            winnerSeat: this.state.matchWinner,
            standings: computeStandings(this.state).map((seat) => {
              const p = this.state.players[seat]!;
              return { seat, name: p.name, avatar: p.avatar, roundWins: p.roundWins, points: p.points, isBot: p.isBot };
            }),
            rounds: this.state.history.length,
            durationMs: (this.state.finishedAt ?? Date.now()) - this.state.startedAt,
          }
        : null;
    this.snapshot = {
      view: toPublicView(this.state),
      me: { seat: HUMAN, hand: pv.hand, legal: pv.legal, drawnCardId: pv.drawnCardId, stale: false },
      connection: null,
      spectatorCount: 0,
      clockOffset: 0,
      result,
    };
    for (const l of this.listeners) l();
  }

  async send(intent: Intent): Promise<IntentResult> {
    if (this.disposed) return { ok: false, message: 'This game is closed.' };
    try {
      const res = applyAction(this.state, intentToAction(intent, HUMAN), { rng: this.rng, now: Date.now() });
      this.commit(res);
      return { ok: true };
    } catch (err) {
      if (err instanceof EngineError) return { ok: false, message: err.message, code: err.code };
      throw err;
    }
  }

  private commit(res: ApplyResult) {
    this.state = res.state;
    this.animUntil = Math.max(this.animUntil, Date.now() + eventAnimationMs(res.events));
    const mine = res.events.map((e) => projectEvent(e, HUMAN)).filter((e): e is GameEvent => e !== null);
    for (const [seat, brain] of this.brains) {
      brain.observe(res.events.map((e) => projectEvent(e, seat)).filter((e): e is GameEvent => e !== null));
    }
    this.rebuild();
    for (const e of mine) for (const l of this.eventListeners) l(e);
    this.persist();
    this.schedule();
  }

  private persist() {
    this.save = { ...this.save, state: this.state };
    const snapshot = this.save;
    this.saving = this.saving
      .then(() => saveGame(snapshot))
      .then(() => (snapshot.state.phase === 'MATCH_FINISHED' ? recordOfflineResult(snapshot) : undefined))
      .catch((err) => console.warn('offline save failed', err));
  }

  private clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  private later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(() => !this.disposed && fn(), ms));
  }

  private schedule() {
    this.clearTimers();
    const s = this.state;
    if (this.disposed || s.phase === 'MATCH_FINISHED') return;
    const version = s.version;
    const still = () => this.state.version === version;

    if (s.deadline !== null) {
      this.later(Math.max(0, s.deadline - Date.now()) + 25, () => {
        if (!still()) return;
        try {
          this.commit(applyAction(this.state, { type: 'timeout' }, { rng: this.rng, now: Date.now() }));
        } catch {
          this.commit(autoResolveSeat(this.state, { rng: this.rng, now: Date.now() }));
        }
      });
    }

    if (s.phase === 'ROUND_FINISHED') {
      this.later(1200, () => {
        if (!still()) return;
        for (const p of this.state.players) {
          if (p.seat === HUMAN || this.state.phase !== 'ROUND_FINISHED' || this.state.readySeats.includes(p.seat)) continue;
          this.commit(applyAction(this.state, { type: 'round-ready', seat: p.seat }, { rng: this.rng, now: Date.now() }));
        }
      });
      return;
    }

    const brain = this.brains.get(s.current);
    if (brain) {
      // Never before the previous move has finished animating.
      const animLeft = Math.max(0, this.animUntil - Date.now());
      this.later(Math.max(botThinkDelay(this.save.difficulty, this.rng), animLeft + 700), () => {
        if (!still()) return;
        const action = brain.decide(toPlayerView(this.state, brain.seat));
        try {
          if (!action) throw new EngineError('INVALID_ACTION', 'no move');
          this.commit(applyAction(this.state, action, { rng: this.rng, now: Date.now() }));
        } catch {
          this.commit(autoResolveSeat(this.state, { rng: this.rng, now: Date.now() }));
        }
      });
    }

    for (const [seat, b] of this.brains) {
      if (seat === s.current || s.players[seat]?.eliminated) continue;
      const intent = b.react(toPlayerView(s, seat));
      if (!intent) continue;
      // A catch waits for the animation plus a grace period, so a human has time to call CLASH! themselves.
      const animLeft = Math.max(0, this.animUntil - Date.now());
      const wait = intent.type === 'catch-clash' ? animLeft + CATCH_GRACE_MS + this.rng.int(1200) : animLeft + 700 + this.rng.int(900);
      this.later(wait, () => {
        if (!still()) return;
        try {
          this.commit(applyAction(this.state, intent, { rng: this.rng, now: Date.now() }));
        } catch {
          /* too late */
        }
      });
    }
  }

  /** Wait for pending IndexedDB writes (e.g. before navigating away). */
  flush() {
    return this.saving;
  }

  dispose() {
    this.disposed = true;
    this.clearTimers();
    this.listeners.clear();
    this.eventListeners.clear();
  }
}
