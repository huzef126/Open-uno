import { randomUUID } from 'node:crypto';
import { BotBrain, CATCH_GRACE_MS, botThinkDelay, eventAnimationMs } from '@card-clash/ai-engine';
import {
  BOT_NAMES,
  MAX_PLAYERS,
  buildRules,
  validateRuleSet,
  type AiDifficulty,
  type RuleSet,
} from '@card-clash/game-config';
import {
  EngineError,
  applyAction,
  autoResolveSeat,
  computeStandings,
  createMatch,
  cryptoRng,
  projectEvent,
  seededRng,
  toPlayerView,
  toPublicView,
  type Action,
  type ApplyResult,
  type GameEvent,
  type GameState,
  type Rng,
} from '@card-clash/game-engine';
import {
  EVENT_CHANNEL,
  type Ack,
  type ClientToServerEvents,
  type GameStateDto,
  type MatchResultDto,
  type PrivateHandDto,
  type RoomDto,
  type RoomJoinedDto,
  type RoomSettingsDto,
  type ServerToClientEvents,
  type SocketData,
} from '@card-clash/shared-types';
import type { Server, Socket } from 'socket.io';
import type { ServerConfig } from '../config';
import type { Logger } from '../logger';
import type { Store } from '../persistence/store';
import type { AuthedGuest } from '../sessions/session-service';
import { RoomError, channels, type Seat, type Spectator } from './types';

export type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type ClientSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const REMATCH_WINDOW_MS = 60_000;
const BOT_READY_DELAY_MS = 1_500;
const DEDUPE_LIMIT = 500;

const ok = <T>(data: T): Ack<T> => ({ ok: true, data });

export interface RoomDeps {
  io: IO;
  store: Store;
  log: Logger;
  config: ServerConfig;
  rng?: Rng;
  /** Called when the room closes so the manager can forget it. */
  onClosed: (room: RoomActor) => void;
}

/**
 * One private room. Every mutation runs through `enqueue`, so actions in a room are processed strictly
 * sequentially and simultaneous requests can never interleave or corrupt the authoritative state.
 */
export class RoomActor {
  status: 'waiting' | 'playing' | 'finished' = 'waiting';
  seats: (Seat | null)[] = Array.from({ length: MAX_PLAYERS }, () => null);
  spectators = new Map<string, Spectator>();
  match: GameState | null = null;
  rematch: { matchId: string; votes: Map<string, boolean>; deadline: number } | null = null;
  expiresAt: number;
  closed = false;

  private brains = new Map<number, BotBrain>();
  private queue: Promise<unknown> = Promise.resolve();
  private turnTimer: NodeJS.Timeout | null = null;
  private botTimer: NodeJS.Timeout | null = null;
  /** When players' screens finish animating the latest moves (bots wait for it). */
  private animUntil = 0;
  private reactionTimers = new Map<number, NodeJS.Timeout>();
  private graceTimers = new Map<string, NodeJS.Timeout>();
  private rematchTimer: NodeJS.Timeout | null = null;
  private dedupe = new Map<string, Ack>();
  private readonly rng: Rng;

  constructor(
    readonly id: string,
    readonly code: string,
    public hostId: string,
    public settings: RoomSettingsDto,
    public customRules: Partial<RuleSet>,
    private readonly deps: RoomDeps,
  ) {
    this.rng = deps.rng ?? cryptoRng();
    this.expiresAt = Date.now() + deps.config.ROOM_IDLE_TTL_MINUTES * 60_000;
  }

  // ───────────────────────────────────────────── infrastructure

  get rules(): RuleSet {
    return buildRules(this.settings.mode, {
      ...this.customRules,
      matchFormat: this.settings.matchFormat,
      turnTimerSec: this.settings.turnTimerSec,
    });
  }

  private get io() {
    return this.deps.io;
  }
  private get log() {
    return this.deps.log;
  }
  private get roomChannel() {
    return channels.room(this.id);
  }

  /** Run `fn` after every previously queued operation of this room. */
  enqueue<T>(fn: () => Promise<T> | T): Promise<T> {
    const run = this.queue.then(() => (this.closed ? Promise.reject(new RoomError('ROOM_CLOSED', 'Room closed.')) : fn()));
    this.queue = run.catch(() => undefined);
    return run;
  }

  touch() {
    this.expiresAt = Date.now() + this.deps.config.ROOM_IDLE_TTL_MINUTES * 60_000;
  }

  seatOf(guestId: string): number {
    return this.seats.findIndex((s) => s?.guestId === guestId);
  }

  humans(): Seat[] {
    return this.seats.filter((s): s is Seat => !!s && s.kind === 'human');
  }

  connectedHumans(): number {
    let n = 0;
    for (const s of this.seats) if (s?.kind === 'human' && s.sockets.size > 0) n++;
    for (const sp of this.spectators.values()) if (sp.sockets.size) n++;
    return n;
  }

  private occupied(): number {
    return this.seats.slice(0, this.settings.maxPlayers).filter(Boolean).length;
  }

  private isAutomated(seat: number): boolean {
    const s = this.seats[seat];
    return !!s && (s.kind === 'bot' || s.aiControlled);
  }

  private brain(seat: number): BotBrain {
    let b = this.brains.get(seat);
    if (!b) {
      const s = this.seats[seat];
      const diff: AiDifficulty = s?.kind === 'bot' ? (s.botDifficulty ?? 'medium') : 'medium';
      b = new BotBrain(seat, diff, seededRng(randomUUID()));
      this.brains.set(seat, b);
    }
    return b;
  }

  // ───────────────────────────────────────────── DTOs & broadcasting

  roomDto(): RoomDto {
    return {
      code: this.code,
      status: this.status,
      hostId: this.hostId,
      settings: { ...this.settings },
      rules: this.rules,
      seats: this.seats.slice(0, this.settings.maxPlayers).map((s, seat) =>
        s
          ? {
              seat,
              kind: s.kind,
              guestId: s.guestId,
              name: s.name,
              avatar: s.avatar,
              color: s.color,
              isHost: s.guestId === this.hostId,
              isReady: s.kind === 'bot' || s.isReady,
              connected: s.kind === 'bot' || s.sockets.size > 0,
              botDifficulty: s.botDifficulty,
              aiControlled: s.aiControlled,
            }
          : null,
      ),
      spectatorCount: this.spectators.size,
      expiresAt: new Date(this.expiresAt).toISOString(),
      matchId: this.match?.matchId ?? null,
      rematch: this.rematch
        ? { matchId: this.rematch.matchId, votes: Object.fromEntries(this.rematch.votes), deadline: this.rematch.deadline }
        : null,
    };
  }

  joinedDto(guestId: string): RoomJoinedDto {
    const seat = this.seatOf(guestId);
    return {
      room: this.roomDto(),
      me: { guestId, seat: seat >= 0 ? seat : null, spectator: this.spectators.has(guestId) },
      serverTime: Date.now(),
    };
  }

  emitRoom() {
    this.io.to(this.roomChannel).emit('room:updated', this.roomDto());
  }

  private stateDto(): GameStateDto {
    return {
      view: toPublicView(this.match!),
      serverTime: Date.now(),
      connection: this.match!.players.map((p) => {
        const s = this.seats[p.seat];
        return { connected: !s || s.kind === 'bot' || s.sockets.size > 0, aiControlled: !!s?.aiControlled };
      }),
      spectatorCount: this.spectators.size,
    };
  }

  private privateDto(seat: number): PrivateHandDto {
    const v = toPlayerView(this.match!, seat);
    return { seat, version: v.version, hand: v.hand, drawnCardId: v.drawnCardId, legal: v.legal };
  }

  /** Send the full current game state to everyone (public) and each player's private hand. */
  emitState() {
    if (!this.match) return;
    this.io.to(this.roomChannel).emit('game:state', this.stateDto());
    this.seats.forEach((s, seat) => {
      if (s?.kind === 'human' && s.guestId && this.match && seat < this.match.players.length) {
        this.io.to(channels.player(this.id, s.guestId)).emit('game:private-hand', this.privateDto(seat));
      }
    });
  }

  /** Send the current state to one socket (reconnect / late join). */
  sendStateTo(socket: ClientSocket, guestId: string) {
    if (!this.match) return;
    socket.emit('game:state', this.stateDto());
    const seat = this.seatOf(guestId);
    if (seat >= 0 && seat < this.match.players.length) socket.emit('game:private-hand', this.privateDto(seat));
  }

  private emitEvents(events: GameEvent[], version: number) {
    this.animUntil = Math.max(this.animUntil, Date.now() + eventAnimationMs(events));
    const emit = (target: ReturnType<IO['to']>, e: GameEvent) => {
      const channel = EVENT_CHANNEL[e.type];
      (target.emit as (ev: string, p: unknown) => void)(channel, { ...e, version });
    };
    for (const e of events) {
      if (e.type === 'cards-drawn') {
        const owner = this.seats[e.seat];
        const redacted = projectEvent(e, null)!;
        if (owner?.kind === 'human' && owner.guestId) {
          const priv = channels.player(this.id, owner.guestId);
          emit(this.io.to(priv), e);
          emit(this.io.to(this.roomChannel).except(priv), redacted);
        } else {
          emit(this.io.to(this.roomChannel), redacted);
        }
      } else if (e.type === 'hand-revealed') {
        const to = this.seats[e.to];
        if (to?.kind === 'human' && to.guestId) emit(this.io.to(channels.player(this.id, to.guestId)), e);
      } else {
        emit(this.io.to(this.roomChannel), e);
      }
    }
    // Bots learn only from events projected for their own seat.
    for (const [seat, brain] of this.brains) {
      brain.observe(events.map((e) => projectEvent(e, seat)).filter((e): e is GameEvent => e !== null));
    }
  }

  // ───────────────────────────────────────────── lobby

  private attach(socket: ClientSocket, guestId: string) {
    void socket.join(this.roomChannel);
    void socket.join(channels.player(this.id, guestId));
    socket.data.roomId = this.id;
  }

  private detach(socket: ClientSocket, guestId: string) {
    void socket.leave(this.roomChannel);
    void socket.leave(channels.player(this.id, guestId));
    if (socket.data.roomId === this.id) socket.data.roomId = null;
  }

  /** Join as a player (or reclaim an existing seat). */
  async joinAsPlayer(guest: AuthedGuest, socket: ClientSocket): Promise<RoomJoinedDto> {
    const existing = this.seatOf(guest.guestId);
    if (existing >= 0) return this.reconnect(guest, socket);
    if (this.spectators.has(guest.guestId)) this.spectators.delete(guest.guestId);
    if (this.status !== 'waiting') throw new RoomError('ROOM_IN_PROGRESS', 'This match has already started. You can watch as a spectator.');
    const seat = this.seats.findIndex((s, i) => i < this.settings.maxPlayers && s === null);
    if (seat < 0) throw new RoomError('ROOM_FULL', 'This room is full.');
    this.seats[seat] = {
      kind: 'human',
      guestId: guest.guestId,
      name: guest.profile.displayName,
      avatar: guest.profile.avatar,
      color: guest.profile.color,
      isReady: false,
      botDifficulty: null,
      sockets: new Set([socket.id]),
      disconnectedAt: null,
      aiControlled: false,
      left: false,
    };
    this.attach(socket, guest.guestId);
    this.touch();
    await this.persistLobby();
    this.io.to(this.roomChannel).emit('room:player-joined', { seat, name: guest.profile.displayName, spectator: false });
    this.emitRoom();
    return this.joinedDto(guest.guestId);
  }

  async joinAsSpectator(guest: AuthedGuest, socket: ClientSocket): Promise<RoomJoinedDto> {
    if (this.seatOf(guest.guestId) >= 0) return this.reconnect(guest, socket);
    if (!this.settings.allowSpectators) throw new RoomError('SPECTATORS_DISABLED', 'The host has turned off spectators.');
    let sp = this.spectators.get(guest.guestId);
    if (!sp) {
      if (this.spectators.size >= this.settings.spectatorLimit) {
        throw new RoomError('SPECTATOR_LIMIT', 'This room has reached its spectator limit.');
      }
      sp = { guestId: guest.guestId, name: guest.profile.displayName, sockets: new Set() };
      this.spectators.set(guest.guestId, sp);
      this.io.to(this.roomChannel).emit('room:player-joined', { seat: null, name: sp.name, spectator: true });
    }
    sp.sockets.add(socket.id);
    this.attach(socket, guest.guestId);
    this.emitRoom();
    this.sendStateTo(socket, guest.guestId);
    return this.joinedDto(guest.guestId);
  }

  /** Re-attach a seated player's socket (refresh, network drop, second tab). */
  async reconnect(guest: AuthedGuest, socket: ClientSocket): Promise<RoomJoinedDto> {
    const seatIdx = this.seatOf(guest.guestId);
    if (seatIdx < 0) {
      if (this.spectators.has(guest.guestId)) return this.joinAsSpectator(guest, socket);
      throw new RoomError('NOT_IN_ROOM', 'You are not in this room.');
    }
    const seat = this.seats[seatIdx]!;
    const wasDisconnected = seat.sockets.size === 0;
    seat.sockets.add(socket.id);
    seat.disconnectedAt = null;
    // Keep profile changes in sync.
    seat.name = guest.profile.displayName;
    seat.avatar = guest.profile.avatar;
    seat.color = guest.profile.color;
    const timer = this.graceTimers.get(guest.guestId);
    if (timer) clearTimeout(timer);
    this.graceTimers.delete(guest.guestId);
    if (seat.aiControlled) {
      // Control returns to the player; the takeover brain is discarded.
      seat.aiControlled = false;
      seat.left = false;
      this.brains.delete(seatIdx);
    }
    this.attach(socket, guest.guestId);
    void this.deps.store.markPlayerConnection(this.id, guest.guestId, true).catch(() => undefined);
    if (wasDisconnected && this.match) {
      this.io.to(this.roomChannel).emit('game:player-reconnected', { seat: seatIdx });
    }
    this.emitRoom();
    this.sendStateTo(socket, guest.guestId);
    if (this.match) this.schedule();
    return this.joinedDto(guest.guestId);
  }

  /** A socket disconnected (not an explicit leave). The seat is kept for the grace period. */
  onSocketGone(guestId: string, socketId: string) {
    const sp = this.spectators.get(guestId);
    if (sp) {
      sp.sockets.delete(socketId);
      if (sp.sockets.size === 0) {
        this.spectators.delete(guestId);
        this.emitRoom();
      }
      return;
    }
    const seatIdx = this.seatOf(guestId);
    if (seatIdx < 0) return;
    const seat = this.seats[seatIdx]!;
    seat.sockets.delete(socketId);
    if (seat.sockets.size > 0) return;
    seat.disconnectedAt = Date.now();
    void this.deps.store.markPlayerConnection(this.id, guestId, false).catch(() => undefined);
    if (this.match) this.io.to(this.roomChannel).emit('game:player-disconnected', { seat: seatIdx });
    this.emitRoom();
    if (this.match && this.status === 'playing') this.emitState();
    const grace = this.deps.config.DISCONNECT_GRACE_SECONDS * 1000;
    const timer = setTimeout(() => {
      void this.enqueue(() => this.onGraceExpired(guestId)).catch(() => undefined);
    }, grace);
    this.graceTimers.set(guestId, timer);
  }

  private async onGraceExpired(guestId: string) {
    this.graceTimers.delete(guestId);
    const seatIdx = this.seatOf(guestId);
    if (seatIdx < 0) return;
    const seat = this.seats[seatIdx]!;
    if (seat.sockets.size > 0) return;
    if (this.status === 'playing' && this.match) {
      // Temporary AI takeover until the player returns.
      seat.aiControlled = true;
      this.log.info({ room: this.code, seat: seatIdx }, 'AI takeover for disconnected player');
      this.emitRoom();
      this.emitState();
      this.schedule();
      return;
    }
    // Waiting lobby / results: free the seat.
    await this.removeSeat(seatIdx, false);
  }

  private async removeSeat(seatIdx: number, kicked: boolean) {
    const seat = this.seats[seatIdx];
    if (!seat) return;
    this.seats[seatIdx] = null;
    if (seat.guestId) {
      const t = this.graceTimers.get(seat.guestId);
      if (t) clearTimeout(t);
      this.graceTimers.delete(seat.guestId);
      for (const sid of seat.sockets) {
        const s = this.io.sockets.sockets.get(sid);
        if (s) {
          if (kicked) s.emit('room:closed', { reason: 'kicked' });
          this.detach(s, seat.guestId);
        }
      }
      if (this.rematch) this.rematch.votes.delete(seat.guestId);
    }
    this.io.to(this.roomChannel).emit('room:player-left', { seat: seatIdx, name: seat.name, spectator: false, kicked });
    if (seat.guestId === this.hostId) this.pickNewHost();
    if (!this.humans().length) {
      await this.close('empty');
      return;
    }
    await this.persistLobby();
    this.emitRoom();
  }

  private pickNewHost() {
    const next = this.humans().find((s) => s.sockets.size > 0 && !s.left) ?? this.humans().find((s) => !s.left);
    if (next?.guestId && next.guestId !== this.hostId) {
      this.hostId = next.guestId;
      this.io.to(this.roomChannel).emit('room:host-changed', { hostId: this.hostId });
    }
  }

  async leave(guestId: string, socket: ClientSocket | null): Promise<Ack> {
    const sp = this.spectators.get(guestId);
    if (sp) {
      this.spectators.delete(guestId);
      for (const sid of sp.sockets) {
        const s = this.io.sockets.sockets.get(sid);
        if (s) this.detach(s, guestId);
      }
      this.io.to(this.roomChannel).emit('room:player-left', { seat: null, name: sp.name, spectator: true, kicked: false });
      this.emitRoom();
      return ok(undefined);
    }
    const seatIdx = this.seatOf(guestId);
    if (seatIdx < 0) {
      if (socket) this.detach(socket, guestId);
      return ok(undefined);
    }
    if (this.status === 'playing' && this.match) {
      // Mid-match: the seat stays in the match, played by an AI; the result counts as a loss.
      const seat = this.seats[seatIdx]!;
      seat.left = true;
      seat.aiControlled = true;
      for (const sid of seat.sockets) {
        const s = this.io.sockets.sockets.get(sid);
        if (s) this.detach(s, guestId);
      }
      seat.sockets.clear();
      seat.disconnectedAt = Date.now();
      this.io.to(this.roomChannel).emit('room:player-left', { seat: seatIdx, name: seat.name, spectator: false, kicked: false });
      if (guestId === this.hostId) this.pickNewHost();
      if (this.humans().every((h) => h.left)) {
        await this.close('empty');
        return ok(undefined);
      }
      this.emitRoom();
      this.emitState();
      this.schedule();
      return ok(undefined);
    }
    await this.removeSeat(seatIdx, false);
    return ok(undefined);
  }

  private requireHost(guestId: string) {
    if (guestId !== this.hostId) throw new RoomError('NOT_HOST', 'Only the host can do that.');
  }

  private requireWaiting() {
    if (this.status !== 'waiting') throw new RoomError('ROOM_IN_PROGRESS', 'Not possible while a match is running.');
  }

  async setReady(guestId: string, ready: boolean): Promise<Ack> {
    const seat = this.seats[this.seatOf(guestId)];
    if (!seat) throw new RoomError('NOT_A_PLAYER', 'Only seated players can be ready.');
    this.requireWaiting();
    seat.isReady = ready;
    this.touch();
    await this.persistLobby();
    this.emitRoom();
    return ok(undefined);
  }

  async updateSettings(guestId: string, patch: Partial<RoomSettingsDto> & { rules?: Partial<RuleSet> }): Promise<Ack> {
    this.requireHost(guestId);
    this.requireWaiting();
    const next: RoomSettingsDto = { ...this.settings };
    if (patch.mode) next.mode = patch.mode;
    if (patch.matchFormat) next.matchFormat = patch.matchFormat;
    if (patch.turnTimerSec !== undefined) next.turnTimerSec = patch.turnTimerSec;
    if (patch.allowSpectators !== undefined) next.allowSpectators = patch.allowSpectators;
    if (patch.aiDifficulty) next.aiDifficulty = patch.aiDifficulty;
    if (patch.maxPlayers !== undefined) {
      if (patch.maxPlayers < this.occupied()) {
        throw new RoomError('VALIDATION', 'Remove players before lowering the player limit.');
      }
      // Seated players must fit under the new limit.
      const occupiedSeats = this.seats.filter(Boolean);
      this.seats = [...occupiedSeats, ...Array.from({ length: MAX_PLAYERS - occupiedSeats.length }, () => null)];
      next.maxPlayers = patch.maxPlayers;
    }
    const rules = patch.rules ? { ...this.customRules, ...patch.rules } : this.customRules;
    const effective = buildRules(next.mode, { ...rules, matchFormat: next.matchFormat, turnTimerSec: next.turnTimerSec });
    const issues = validateRuleSet(effective);
    if (issues.length) throw new RoomError('INVALID_RULES', issues.map((i) => i.message).join(' '));
    this.settings = next;
    this.customRules = rules;
    // Changing the rules un-readies everyone so nobody starts on rules they did not see.
    for (const s of this.seats) if (s?.kind === 'human' && s.guestId !== this.hostId) s.isReady = false;
    this.touch();
    await this.persistLobby();
    this.emitRoom();
    return ok(undefined);
  }

  async addBot(guestId: string, difficulty?: AiDifficulty): Promise<Ack> {
    this.requireHost(guestId);
    this.requireWaiting();
    const seat = this.seats.findIndex((s, i) => i < this.settings.maxPlayers && s === null);
    if (seat < 0) throw new RoomError('ROOM_FULL', 'No free seats.');
    this.seats[seat] = this.makeBot(difficulty ?? this.settings.aiDifficulty);
    this.touch();
    await this.persistLobby();
    this.emitRoom();
    return ok(undefined);
  }

  makeBot(difficulty: AiDifficulty): Seat {
    const used = new Set(this.seats.map((s) => s?.name));
    const free = BOT_NAMES.filter((n) => !used.has(n));
    const name = free[this.rng.int(free.length)] ?? `Bot ${this.rng.int(100)}`;
    return {
      kind: 'bot',
      guestId: null,
      name,
      avatar: 'robot',
      color: 'slate',
      isReady: true,
      botDifficulty: difficulty,
      sockets: new Set(),
      disconnectedAt: null,
      aiControlled: false,
      left: false,
    };
  }

  async removeBot(guestId: string, seatIdx: number): Promise<Ack> {
    this.requireHost(guestId);
    this.requireWaiting();
    if (this.seats[seatIdx]?.kind !== 'bot') throw new RoomError('VALIDATION', 'That seat is not an AI player.');
    this.seats[seatIdx] = null;
    await this.persistLobby();
    this.emitRoom();
    return ok(undefined);
  }

  async kick(guestId: string, target: string): Promise<Ack> {
    this.requireHost(guestId);
    this.requireWaiting();
    if (target === guestId) throw new RoomError('VALIDATION', 'You cannot kick yourself.');
    const seatIdx = this.seatOf(target);
    if (seatIdx >= 0) {
      await this.removeSeat(seatIdx, true);
      return ok(undefined);
    }
    const sp = this.spectators.get(target);
    if (!sp) throw new RoomError('NOT_FOUND', 'Player not found.');
    this.spectators.delete(target);
    for (const sid of sp.sockets) {
      const s = this.io.sockets.sockets.get(sid);
      if (s) {
        s.emit('room:closed', { reason: 'kicked' });
        this.detach(s, target);
      }
    }
    this.emitRoom();
    return ok(undefined);
  }

  async transferHost(guestId: string, target: string): Promise<Ack> {
    this.requireHost(guestId);
    const seat = this.seats[this.seatOf(target)];
    if (!seat || seat.kind !== 'human' || seat.left) throw new RoomError('VALIDATION', 'Choose a seated human player.');
    this.hostId = target;
    seat.isReady = true;
    await this.persistLobby();
    this.io.to(this.roomChannel).emit('room:host-changed', { hostId: target });
    this.emitRoom();
    return ok(undefined);
  }

  // ───────────────────────────────────────────── match lifecycle

  async start(guestId: string): Promise<Ack> {
    this.requireHost(guestId);
    this.requireWaiting();
    const players = this.seats.filter((s): s is Seat => !!s);
    if (players.length < 2) throw new RoomError('NOT_READY', 'You need at least 2 players (add an AI player).');
    const notReady = players.filter((s) => s.kind === 'human' && s.guestId !== this.hostId && !s.isReady);
    if (notReady.length) {
      throw new RoomError('NOT_READY', `Waiting for ${notReady.map((s) => s.name).join(', ')} to be ready.`);
    }
    const issues = validateRuleSet(this.rules, players.length);
    if (issues.length) throw new RoomError('INVALID_RULES', issues.map((i) => i.message).join(' '));
    await this.startMatch();
    return ok(undefined);
  }

  private async startMatch() {
    // Compact seats so engine seat numbers equal lobby seat numbers.
    const players = this.seats.filter((s): s is Seat => !!s && !(s.kind === 'human' && s.left));
    this.seats = [...players, ...Array.from({ length: MAX_PLAYERS - players.length }, () => null)];
    this.brains.clear();
    for (const s of players) {
      s.aiControlled = s.kind === 'human' && s.sockets.size === 0 && s.disconnectedAt !== null && s.aiControlled;
    }
    const rules = this.rules;
    const matchId = randomUUID();
    const participants = players.map((s, i) => ({
      id: s.guestId ?? `bot-${i}-${randomUUID().slice(0, 8)}`,
      name: s.name,
      avatar: s.avatar,
      color: s.color,
      isBot: s.kind === 'bot',
    }));
    const res = createMatch({ matchId, rules, participants }, { rng: this.rng, now: Date.now() });
    players.forEach((s, i) => {
      if (s.kind === 'bot') this.brain(i);
    });
    try {
      await this.deps.store.createMatch({
        roomId: this.id,
        rules,
        state: res.state,
        participants: players.map((s, i) => ({
          seat: i,
          guestId: s.guestId,
          isBot: s.kind === 'bot',
          displayName: s.name,
          avatar: s.avatar,
        })),
      });
    } catch (err) {
      this.log.error({ err, room: this.code }, 'failed to persist new match');
      throw new RoomError('INTERNAL', 'Could not start the match. Please try again.');
    }
    this.match = res.state;
    this.status = 'playing';
    this.rematch = null;
    this.touch();
    await this.persistLobby();
    this.io.to(this.roomChannel).emit('game:started', { matchId });
    this.emitEvents(res.events, res.state.version);
    this.emitRoom();
    this.emitState();
    this.schedule();
  }

  /** Apply an action from a human player. */
  async act(guestId: string, action: Action, actionId: string, expectedVersion?: number): Promise<Ack> {
    const key = `${guestId}:${actionId}`;
    const cached = this.dedupe.get(key);
    if (cached) return cached;
    const result = await this.actUncached(guestId, action, expectedVersion);
    this.dedupe.set(key, result);
    if (this.dedupe.size > DEDUPE_LIMIT) this.dedupe.delete(this.dedupe.keys().next().value!);
    return result;
  }

  private async actUncached(guestId: string, action: Action, expectedVersion?: number): Promise<Ack> {
    if (!this.match || this.status !== 'playing') throw new RoomError('NOT_READY', 'No match in progress.');
    const seatIdx = this.seatOf(guestId);
    if (seatIdx < 0 || seatIdx >= this.match.players.length) {
      throw new RoomError('NOT_A_PLAYER', 'Spectators cannot take game actions.');
    }
    const seat = this.seats[seatIdx]!;
    if (seat.left) throw new RoomError('NOT_A_PLAYER', 'You left this match.');
    const reactive = action.type === 'declare-clash' || action.type === 'catch-clash' || action.type === 'round-ready';
    if (!reactive && expectedVersion !== undefined && expectedVersion !== this.match.version) {
      throw new RoomError('STALE_VERSION', 'The game moved on — your view has been refreshed.');
    }
    const withSeat = action.type === 'timeout' ? action : ({ ...action, seat: seatIdx } as Action);
    let res: ApplyResult;
    try {
      res = applyAction(this.match, withSeat, { rng: this.rng, now: Date.now() });
    } catch (err) {
      if (err instanceof EngineError) throw new RoomError('ILLEGAL_MOVE', err.message, err.code);
      throw err;
    }
    await this.commit(res, seatIdx, withSeat);
    return ok(undefined);
  }

  private async commit(res: ApplyResult, actorSeat: number | null, action: Action) {
    const prevRound = this.match?.history.length ?? 0;
    this.match = res.state;
    this.touch();
    try {
      await this.deps.store.recordAction({
        state: res.state,
        actorSeat,
        type: action.type,
        payload: { action, events: res.events } as unknown,
      });
      if (res.state.history.length > prevRound) await this.deps.store.recordRound(res.state);
    } catch (err) {
      this.log.error({ err, room: this.code }, 'failed to persist action');
    }
    this.emitEvents(res.events, res.state.version);
    this.emitState();
    if (res.state.phase === 'MATCH_FINISHED') await this.onMatchFinished();
    else this.schedule();
  }

  private async onMatchFinished() {
    const s = this.match!;
    this.clearTimers();
    const standings = computeStandings(s);
    try {
      await this.deps.store.finalizeMatch(s, standings);
    } catch (err) {
      this.log.error({ err, room: this.code }, 'failed to finalise match');
    }
    this.status = 'finished';
    const result: MatchResultDto & { version: number } = {
      matchId: s.matchId,
      winnerSeat: s.matchWinner!,
      standings: standings.map((seat) => {
        const p = s.players[seat]!;
        return { seat, name: p.name, avatar: p.avatar, roundWins: p.roundWins, points: p.points, isBot: p.isBot };
      }),
      rounds: s.history.length,
      durationMs: (s.finishedAt ?? Date.now()) - s.startedAt,
      version: s.version,
    };
    this.io.to(this.roomChannel).emit('game:finished', result);
    this.rematch = { matchId: s.matchId, votes: new Map(), deadline: Date.now() + REMATCH_WINDOW_MS };
    this.rematchTimer = setTimeout(() => {
      void this.enqueue(() => this.returnToLobby()).catch(() => undefined);
    }, REMATCH_WINDOW_MS);
    await this.persistLobby();
    this.emitRoom();
    this.io.to(this.roomChannel).emit('rematch:updated', this.roomDto().rematch);
  }

  async rematchVote(guestId: string, accept: boolean): Promise<Ack> {
    if (this.status !== 'finished' || !this.rematch) throw new RoomError('NOT_READY', 'There is no rematch vote.');
    const seat = this.seats[this.seatOf(guestId)];
    if (!seat || seat.kind !== 'human') throw new RoomError('NOT_A_PLAYER', 'Only players can vote.');
    this.rematch.votes.set(guestId, accept);
    void this.deps.store.db.rematchVote
      .upsert({
        where: { matchId_guestId: { matchId: this.rematch.matchId, guestId } },
        create: { roomId: this.id, matchId: this.rematch.matchId, guestId, accept },
        update: { accept },
      })
      .catch((err: unknown) => this.log.warn({ err }, 'rematch vote not persisted'));
    if (!accept) {
      await this.returnToLobby();
      return ok(undefined);
    }
    const voters = this.humans().filter((h) => !h.left && h.sockets.size > 0);
    this.io.to(this.roomChannel).emit('rematch:updated', this.roomDto().rematch);
    if (voters.length && voters.every((h) => this.rematch!.votes.get(h.guestId!) === true)) {
      if (this.rematchTimer) clearTimeout(this.rematchTimer);
      // Players who left during the match do not come back for the rematch.
      for (let i = 0; i < this.seats.length; i++) if (this.seats[i]?.left) this.seats[i] = null;
      for (const s of this.seats) if (s) s.aiControlled = false;
      await this.startMatch();
    }
    return ok(undefined);
  }

  async returnToLobby() {
    if (this.status === 'playing') return;
    if (this.rematchTimer) clearTimeout(this.rematchTimer);
    this.rematchTimer = null;
    this.clearTimers();
    this.match = null;
    this.rematch = null;
    this.status = 'waiting';
    this.brains.clear();
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i];
      if (!s) continue;
      if (s.kind === 'human' && (s.left || s.sockets.size === 0)) {
        this.seats[i] = null;
        continue;
      }
      s.aiControlled = false;
      if (s.kind === 'human') s.isReady = s.guestId === this.hostId;
    }
    if (!this.humans().length) {
      await this.close('empty');
      return;
    }
    if (!this.seats.some((s) => s?.guestId === this.hostId)) this.pickNewHost();
    this.io.to(this.roomChannel).emit('rematch:updated', null);
    await this.persistLobby();
    this.emitRoom();
  }

  async roundReady(guestId: string): Promise<Ack> {
    return this.act(guestId, { type: 'round-ready', seat: 0 }, `ready-${this.match?.round ?? 0}-${guestId}`);
  }

  // ───────────────────────────────────────────── timers & automation

  private clearTimers() {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    if (this.botTimer) clearTimeout(this.botTimer);
    for (const t of this.reactionTimers.values()) clearTimeout(t);
    this.reactionTimers.clear();
    this.turnTimer = null;
    this.botTimer = null;
  }

  /** (Re)arm the authoritative turn deadline and any AI moves for the current state. */
  schedule() {
    this.clearTimers();
    const s = this.match;
    if (!s || this.closed || s.phase === 'MATCH_FINISHED') return;
    const version = s.version;

    if (s.deadline !== null) {
      const delay = Math.max(0, s.deadline - Date.now()) + 25;
      this.turnTimer = setTimeout(() => {
        void this.enqueue(() => this.fireTimeout(version)).catch((err) => this.log.error({ err }, 'timeout failed'));
      }, delay);
    }

    if (s.phase === 'ROUND_FINISHED') {
      const pending = s.players.filter((p) => !s.readySeats.includes(p.seat) && this.isAutomated(p.seat));
      if (pending.length) {
        this.botTimer = setTimeout(() => {
          void this.enqueue(() => this.readyAutomated(version)).catch(() => undefined);
        }, BOT_READY_DELAY_MS * this.deps.config.BOT_DELAY_SCALE);
      }
      return;
    }

    if (this.isAutomated(s.current)) {
      const seat = s.current;
      // Never before the previous move has finished animating on players' screens.
      const animLeft = Math.max(0, this.animUntil - Date.now());
      const delay =
        Math.max(botThinkDelay(this.seats[seat]?.botDifficulty ?? 'medium', this.rng), animLeft + 700) *
        this.deps.config.BOT_DELAY_SCALE;
      this.botTimer = setTimeout(() => {
        void this.enqueue(() => this.botAct(seat, version)).catch((err) => this.log.error({ err }, 'bot move failed'));
      }, delay);
    }

    // Out-of-turn reactions (catching a missed CLASH!, calling it, jump-ins).
    for (const p of s.players) {
      if (p.eliminated || p.seat === s.current || !this.isAutomated(p.seat)) continue;
      // Decide once per state version; the chosen reaction fires after a human-like delay if the state
      // has not moved on in the meantime.
      const intent = this.brain(p.seat).react(toPlayerView(s, p.seat));
      if (!intent) continue;
      // A catch waits for the animation plus a grace period, so a human has time to call CLASH! themselves.
      const animLeft = Math.max(0, this.animUntil - Date.now());
      const delay =
        (intent.type === 'catch-clash' ? animLeft + CATCH_GRACE_MS + this.rng.int(1200) : animLeft + 700 + this.rng.int(900)) *
        this.deps.config.BOT_DELAY_SCALE;
      this.reactionTimers.set(
        p.seat,
        setTimeout(() => {
          void this.enqueue(() => this.botReact(p.seat, version, intent)).catch(() => undefined);
        }, delay),
      );
    }
  }

  private async fireTimeout(version: number) {
    const s = this.match;
    if (!s || s.version !== version || s.deadline === null) return;
    if (Date.now() < s.deadline) {
      this.schedule();
      return;
    }
    let res: ApplyResult;
    try {
      res = applyAction(s, { type: 'timeout' }, { rng: this.rng, now: Date.now() });
    } catch (err) {
      this.log.warn({ err, room: this.code }, 'timeout rejected; auto-resolving');
      res = autoResolveSeat(s, { rng: this.rng, now: Date.now() });
    }
    await this.commit(res, null, { type: 'timeout' });
  }

  private async botAct(seat: number, version: number) {
    const s = this.match;
    if (!s || s.version !== version || s.current !== seat || !this.isAutomated(seat)) return;
    const view = toPlayerView(s, seat);
    const action = this.brain(seat).decide(view);
    let res: ApplyResult;
    try {
      if (!action) throw new EngineError('INVALID_ACTION', 'bot had no move');
      res = applyAction(s, action, { rng: this.rng, now: Date.now() });
    } catch (err) {
      this.log.warn({ err, seat }, 'bot move rejected; using default move');
      res = autoResolveSeat(s, { rng: this.rng, now: Date.now() });
    }
    await this.commit(res, seat, action ?? { type: 'timeout' });
  }

  private async botReact(seat: number, version: number, action: Action) {
    const s = this.match;
    if (!s || s.version !== version || !this.isAutomated(seat)) return;
    let res: ApplyResult;
    try {
      res = applyAction(s, action, { rng: this.rng, now: Date.now() });
    } catch {
      return; // the moment passed
    }
    await this.commit(res, seat, action);
  }

  private async readyAutomated(version: number) {
    let s = this.match;
    if (!s || s.version !== version || s.phase !== 'ROUND_FINISHED') return;
    for (const p of s.players) {
      if (s.phase !== 'ROUND_FINISHED') break;
      if (s.readySeats.includes(p.seat) || !this.isAutomated(p.seat)) continue;
      const res = applyAction(s, { type: 'round-ready', seat: p.seat }, { rng: this.rng, now: Date.now() });
      await this.commit(res, p.seat, { type: 'round-ready', seat: p.seat });
      s = this.match!;
    }
  }

  // ───────────────────────────────────────────── chat

  chat(guestId: string, messageId: Parameters<ServerToClientEvents['chat:message']>[0]['messageId']) {
    const seat = this.seatOf(guestId);
    const s = this.seats[seat];
    if (!s) throw new RoomError('NOT_A_PLAYER', 'Only players can use quick chat.');
    this.touch();
    this.io.to(this.roomChannel).emit('chat:message', { seat, guestId, name: s.name, messageId, at: Date.now() });
  }

  reaction(guestId: string, reactionId: Parameters<ServerToClientEvents['chat:reaction']>[0]['reactionId']) {
    const seat = this.seatOf(guestId);
    if (seat < 0 && !this.spectators.has(guestId)) throw new RoomError('NOT_IN_ROOM', 'Join the room first.');
    this.io
      .to(this.roomChannel)
      .emit('chat:reaction', { seat: seat >= 0 ? seat : null, guestId, reactionId, at: Date.now() });
  }

  // ───────────────────────────────────────────── persistence & lifecycle

  async persistLobby() {
    try {
      await this.deps.store.saveRoom({
        roomId: this.id,
        hostId: this.hostId,
        status: this.status === 'waiting' ? 'WAITING' : this.status === 'playing' ? 'PLAYING' : 'FINISHED',
        expiresAt: new Date(this.expiresAt),
        settings: { ...this.settings, rules: this.rules },
        seats: this.seats.flatMap((s, seat) =>
          s
            ? [
                {
                  seat,
                  kind: s.kind,
                  guestId: s.guestId,
                  botName: s.kind === 'bot' ? s.name : null,
                  botDifficulty: s.botDifficulty,
                  isReady: s.isReady,
                },
              ]
            : [],
        ),
      });
    } catch (err) {
      this.log.error({ err, room: this.code }, 'failed to persist lobby');
    }
  }

  /** Restore an in-progress match after a server restart. */
  restoreMatch(state: GameState) {
    this.match = state;
    this.status = 'playing';
    for (let i = 0; i < state.players.length; i++) if (this.seats[i]?.kind === 'bot') this.brain(i);
  }

  /** Start grace timers for players who have not reconnected yet (after a restart). */
  startRestoreGrace() {
    for (const s of this.humans()) {
      if (!s.guestId || s.sockets.size) continue;
      s.disconnectedAt = Date.now();
      const guestId = s.guestId;
      const timer = setTimeout(() => {
        void this.enqueue(() => this.onGraceExpired(guestId)).catch(() => undefined);
      }, this.deps.config.DISCONNECT_GRACE_SECONDS * 1000);
      this.graceTimers.set(guestId, timer);
    }
    this.schedule();
  }

  async close(reason: 'expired' | 'empty') {
    if (this.closed) return;
    this.clearTimers();
    for (const t of this.graceTimers.values()) clearTimeout(t);
    this.graceTimers.clear();
    if (this.rematchTimer) clearTimeout(this.rematchTimer);
    this.io.to(this.roomChannel).emit('room:closed', { reason });
    this.io.in(this.roomChannel).socketsLeave(this.roomChannel);
    for (const s of this.seats) if (s?.guestId) this.io.in(channels.player(this.id, s.guestId)).socketsLeave(channels.player(this.id, s.guestId));
    this.closed = true;
    try {
      if (this.match && this.status === 'playing') await this.deps.store.abandonMatch(this.match.matchId);
      await this.deps.store.closeRoom(this.id, reason === 'expired' ? 'EXPIRED' : 'FINISHED');
    } catch (err) {
      this.log.error({ err, room: this.code }, 'failed to close room');
    }
    this.deps.onClosed(this);
  }

  /**
   * Server shutdown: stop all timers and refuse further work without touching the database, so the
   * persisted state stays exactly as it was for the next instance to restore.
   */
  dispose() {
    this.closed = true;
    this.clearTimers();
    for (const t of this.graceTimers.values()) clearTimeout(t);
    if (this.rematchTimer) clearTimeout(this.rematchTimer);
  }
}
