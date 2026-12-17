import { randomInt } from 'node:crypto';
import {
  AI_DIFFICULTIES,
  CUSTOMIZABLE_FIELDS,
  MAX_PLAYERS,
  buildRules,
  validateRuleSet,
  type AiDifficulty,
  type RuleSet,
  type TurnTimer,
} from '@card-clash/game-config';
import type { GameState } from '@card-clash/game-engine';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type RoomCreateInput,
  type RoomPreviewDto,
  type RoomSettingsDto,
} from '@card-clash/shared-types';
import type { ServerConfig } from '../config';
import type { Logger } from '../logger';
import { fromDbFormat, fromDbMode, type Store } from '../persistence/store';
import type { AuthedGuest } from '../sessions/session-service';
import { RoomActor, type IO } from './room-actor';
import { RoomError } from './types';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return code;
}

/** Only the fields a host may customise are kept from stored or submitted rules. */
function customOnly(rules: Partial<RuleSet> | undefined): Partial<RuleSet> {
  const out: Record<string, unknown> = {};
  if (!rules) return out;
  for (const f of CUSTOMIZABLE_FIELDS) if (rules[f] !== undefined) out[f] = rules[f];
  return out as Partial<RuleSet>;
}

const asDifficulty = (v: string | null | undefined): AiDifficulty =>
  (AI_DIFFICULTIES as readonly string[]).includes(v ?? '') ? (v as AiDifficulty) : 'medium';

/** Owns every live room of this server instance. */
export class RoomManager {
  private byId = new Map<string, RoomActor>();
  private byCode = new Map<string, RoomActor>();

  constructor(
    private readonly io: IO,
    private readonly store: Store,
    private readonly log: Logger,
    private readonly config: ServerConfig,
  ) {}

  get size() {
    return this.byId.size;
  }

  rooms(): RoomActor[] {
    return [...this.byId.values()];
  }

  get(id: string | null | undefined): RoomActor | undefined {
    return id ? this.byId.get(id) : undefined;
  }

  byJoinCode(code: string): RoomActor | undefined {
    return this.byCode.get(code.toUpperCase());
  }

  /** Room a guest currently sits in or watches (a guest is in at most one room at a time). */
  roomOfGuest(guestId: string): RoomActor | undefined {
    for (const r of this.byId.values()) {
      if (r.seatOf(guestId) >= 0 || r.spectators.has(guestId)) return r;
    }
    return undefined;
  }

  private register(room: RoomActor) {
    this.byId.set(room.id, room);
    this.byCode.set(room.code, room);
  }

  private deps() {
    return {
      io: this.io,
      store: this.store,
      log: this.log,
      config: this.config,
      onClosed: (room: RoomActor) => {
        this.byId.delete(room.id);
        if (this.byCode.get(room.code) === room) this.byCode.delete(room.code);
      },
    };
  }

  async create(host: AuthedGuest, input: RoomCreateInput): Promise<RoomActor> {
    const settings: RoomSettingsDto = {
      mode: input.mode,
      maxPlayers: input.maxPlayers,
      matchFormat: input.matchFormat,
      turnTimerSec: input.turnTimerSec,
      allowSpectators: input.allowSpectators,
      spectatorLimit: this.config.SPECTATOR_LIMIT,
      aiDifficulty: input.aiDifficulty,
    };
    const customRules = input.mode === 'custom' ? customOnly(input.rules as Partial<RuleSet>) : {};
    const rules = buildRules(settings.mode, {
      ...customRules,
      matchFormat: settings.matchFormat,
      turnTimerSec: settings.turnTimerSec,
    });
    const issues = validateRuleSet(rules);
    if (issues.length) throw new RoomError('INVALID_RULES', issues.map((i) => i.message).join(' '));
    if (input.bots >= input.maxPlayers) throw new RoomError('VALIDATION', 'Leave at least one seat for yourself.');

    const expiresAt = new Date(Date.now() + this.config.ROOM_IDLE_TTL_MINUTES * 60_000);
    let roomId: string | null = null;
    let code = '';
    for (let attempt = 0; attempt < 12 && !roomId; attempt++) {
      code = generateRoomCode();
      if (this.byCode.has(code)) continue;
      try {
        roomId = await this.store.createRoom({ code, hostId: host.guestId, expiresAt, settings: { ...settings, rules } });
      } catch (err) {
        // Unique violation on the code: try another one.
        if ((err as { code?: string }).code !== 'P2002') throw err;
      }
    }
    if (!roomId) throw new RoomError('INTERNAL', 'Could not allocate a room code. Please try again.');

    const room = new RoomActor(roomId, code, host.guestId, settings, customRules, this.deps());
    for (let i = 0; i < input.bots; i++) {
      // Seat 0 is reserved for the host, who joins right after creation.
      room.seats[i + 1] = room.makeBot(settings.aiDifficulty);
    }
    this.register(room);
    this.log.info({ room: code, mode: settings.mode }, 'room created');
    return room;
  }

  preview(code: string): RoomPreviewDto | null {
    const room = this.byJoinCode(code);
    if (!room || room.closed) return null;
    const host = room.seats.find((s) => s?.guestId === room.hostId);
    return {
      code: room.code,
      status: room.status,
      mode: room.settings.mode,
      players: room.seats.filter(Boolean).length,
      maxPlayers: room.settings.maxPlayers,
      allowSpectators: room.settings.allowSpectators,
      hostName: host?.name ?? 'Host',
    };
  }

  /** Rebuild open rooms after a restart. Players are restored as disconnected and get the usual grace period. */
  async restore(): Promise<number> {
    const rows = await this.store.loadOpenRooms();
    let restored = 0;
    for (const row of rows) {
      try {
        if (!row.code || !row.settings) continue;
        if (row.expiresAt.getTime() < Date.now()) {
          await this.store.closeRoom(row.id, 'EXPIRED');
          for (const m of row.matches) await this.store.abandonMatch(m.id);
          continue;
        }
        const storedRules = row.settings.rules as unknown as Partial<RuleSet>;
        const settings: RoomSettingsDto = {
          mode: fromDbMode(row.settings.mode),
          maxPlayers: row.settings.maxPlayers,
          matchFormat: fromDbFormat(row.settings.matchFormat),
          turnTimerSec: row.settings.turnTimerSec as TurnTimer,
          allowSpectators: row.settings.allowSpectators,
          spectatorLimit: row.settings.spectatorLimit,
          aiDifficulty: asDifficulty(row.settings.aiDifficulty),
        };
        const customRules = settings.mode === 'custom' ? customOnly(storedRules) : {};
        const room = new RoomActor(row.id, row.code, row.hostId, settings, customRules, this.deps());
        room.expiresAt = row.expiresAt.getTime();
        for (const p of row.players) {
          if (p.role !== 'PLAYER' || p.seatIndex === null || p.seatIndex >= MAX_PLAYERS) continue;
          if (p.kind === 'BOT') {
            const bot = room.makeBot(asDifficulty(p.botDifficulty));
            if (p.botName) bot.name = p.botName;
            room.seats[p.seatIndex] = bot;
          } else if (p.guestId && p.guest?.profile) {
            room.seats[p.seatIndex] = {
              kind: 'human',
              guestId: p.guestId,
              name: p.guest.profile.displayName,
              avatar: p.guest.profile.avatar,
              color: p.guest.profile.color,
              isReady: p.isReady,
              botDifficulty: null,
              sockets: new Set(),
              disconnectedAt: Date.now(),
              aiControlled: false,
              left: false,
            };
          }
        }
        const active = row.matches[0];
        let state: GameState | null = null;
        if (active) state = await this.store.latestSnapshot(active.id);
        if (state && state.phase !== 'MATCH_FINISHED') {
          // Bot names inside the match are authoritative.
          for (const p of state.players) {
            const seat = room.seats[p.seat];
            if (seat?.kind === 'bot') seat.name = p.name;
          }
          room.restoreMatch(state);
        } else if (active) {
          await this.store.abandonMatch(active.id);
        }
        if (row.status === 'FINISHED' || (!state && row.status === 'PLAYING')) room.status = 'waiting';
        this.register(room);
        room.startRestoreGrace();
        restored++;
      } catch (err) {
        this.log.error({ err, roomId: row.id }, 'failed to restore room');
      }
    }
    if (restored) this.log.info({ restored }, 'rooms restored after restart');
    return restored;
  }

  /** Close idle rooms past their expiry. */
  async sweep(now = Date.now()) {
    for (const room of this.rooms()) {
      if (room.closed) continue;
      if (room.expiresAt < now) {
        await room.enqueue(() => room.close('expired')).catch(() => undefined);
      } else if (room.status === 'playing' && room.connectedHumans() > 0) {
        room.touch(); // active games never expire mid-match while someone is connected
      }
    }
  }

  dispose() {
    for (const r of this.byId.values()) r.dispose();
  }
}
