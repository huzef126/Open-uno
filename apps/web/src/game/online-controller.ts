'use client';

import type { GameEvent } from '@card-clash/game-engine';
import {
  EVENT_CHANNEL,
  type GameEventDto,
  type GameStateDto,
  type MatchResultDto,
  type PrivateHandDto,
} from '@card-clash/shared-types';
import { emitAck, type GameSocket } from '@/lib/socket';
import { newId } from '@/lib/utils';
import type { GameController, Intent, IntentResult, TableSnapshot } from './types';

const CHANNELS = [...new Set(Object.values(EVENT_CHANNEL))];

/** Thin client over the authoritative server: it renders what the server sends and submits intents. */
export class OnlineController implements GameController {
  readonly kind = 'online' as const;
  private state: GameStateDto | null = null;
  private hand: PrivateHandDto | null = null;
  private result: MatchResultDto | null = null;
  private snapshot: TableSnapshot | null = null;
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(e: GameEvent) => void>();
  private offs: (() => void)[] = [];

  constructor(
    private readonly socket: GameSocket,
    public clockOffset = 0,
  ) {
    const on = <T>(ev: string, fn: (p: T) => void) => {
      const s = socket as unknown as { on(ev: string, fn: (p: T) => void): void; off(ev: string, fn: (p: T) => void): void };
      s.on(ev, fn);
      this.offs.push(() => s.off(ev, fn));
    };
    on<GameStateDto>('game:state', (p) => {
      if (this.state && p.view.matchId !== this.state.view.matchId) {
        this.hand = null;
        this.result = null;
      }
      if (p.view.phase !== 'MATCH_FINISHED') this.result = null;
      this.state = p;
      this.rebuild();
    });
    on<PrivateHandDto>('game:private-hand', (p) => {
      this.hand = p;
      this.rebuild();
    });
    on<MatchResultDto & { version: number }>('game:finished', (p) => {
      this.result = p;
      this.rebuild();
    });
    // Spectators come and go between moves; keep the "watching" badge current without waiting for the next state.
    on<{ spectatorCount: number }>('room:updated', (r) => {
      if (!this.state || this.state.spectatorCount === r.spectatorCount) return;
      this.state = { ...this.state, spectatorCount: r.spectatorCount };
      this.rebuild();
    });
    on<{ matchId: string }>('game:started', () => {
      this.result = null;
      this.hand = null;
    });
    for (const ch of CHANNELS) {
      on<GameEventDto>(ch, (p) => {
        const { version: _v, ...event } = p;
        for (const l of this.eventListeners) l(event as GameEvent);
      });
    }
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
    if (!this.state) {
      this.snapshot = null;
    } else {
      const v = this.state.view;
      const hand = this.hand && this.hand.seat < v.players.length ? this.hand : null;
      this.snapshot = {
        view: v,
        me: hand
          ? {
              seat: hand.seat,
              hand: hand.hand,
              legal: hand.legal,
              drawnCardId: hand.drawnCardId,
              stale: hand.version !== v.version,
            }
          : null,
        connection: this.state.connection,
        spectatorCount: this.state.spectatorCount,
        clockOffset: this.clockOffset,
        result: this.result,
      };
    }
    for (const l of this.listeners) l();
  }

  async send(intent: Intent): Promise<IntentResult> {
    const version = this.state?.view.version;
    const base = { actionId: newId(), expectedVersion: version };
    let r;
    switch (intent.type) {
      case 'play':
        r = await emitAck('game:play-card', {
          ...base,
          cardIds: intent.cardIds,
          ...(intent.color ? { color: intent.color } : {}),
          ...(intent.swapTarget !== undefined ? { swapTarget: intent.swapTarget } : {}),
        });
        break;
      case 'draw':
        r = await emitAck('game:draw-card', base);
        break;
      case 'pass':
        r = await emitAck('game:pass', base);
        break;
      case 'choose-color':
        r = await emitAck('game:choose-color', { ...base, color: intent.color });
        break;
      case 'swap':
        r = await emitAck('game:swap-hand', { ...base, target: intent.target });
        break;
      case 'challenge':
        r = await emitAck('game:challenge-draw-four', base);
        break;
      case 'accept':
        r = await emitAck('game:accept-penalty', base);
        break;
      case 'declare-clash':
        r = await emitAck('game:declare-clash', { actionId: base.actionId });
        break;
      case 'catch-clash':
        r = await emitAck('game:catch-clash', { actionId: base.actionId, target: intent.target });
        break;
      case 'round-ready':
        r = await emitAck('round:ready', {});
        break;
    }
    return r.ok ? { ok: true } : { ok: false, message: r.error.message, code: r.error.code };
  }

  dispose() {
    for (const off of this.offs) off();
    this.offs = [];
    this.listeners.clear();
    this.eventListeners.clear();
  }
}
