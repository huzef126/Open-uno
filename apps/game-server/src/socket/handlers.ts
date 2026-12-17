import type { Action } from '@card-clash/game-engine';
import {
  gameCatchSchema,
  gameColorSchema,
  gamePlaySchema,
  gameSimpleActionSchema,
  gameSwapSchema,
  quickChatSchema,
  reactionSchema,
  reconnectSchema,
  rematchVoteSchema,
  roomAddBotSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomKickSchema,
  roomReadySchema,
  roomRemoveBotSchema,
  roomTransferHostSchema,
  roomUpdateSettingsSchema,
  spectatorJoinSchema,
  type Ack,
  type ApiError,
  type ClientToServerEvents,
} from '@card-clash/shared-types';
import { z } from 'zod';
import type { ServerConfig } from '../config';
import type { Logger } from '../logger';
import { Cooldown, RateLimiter } from '../middleware/rate-limit';
import type { RoomActor, ClientSocket, IO } from '../rooms/room-actor';
import type { RoomManager } from '../rooms/room-manager';
import { RoomError } from '../rooms/types';
import { tokenFromRequest, type AuthedGuest, type SessionService } from '../sessions/session-service';
import { clientIp, isAllowedOrigin } from '../http/util';

interface Ctx {
  io: IO;
  rooms: RoomManager;
  sessions: SessionService;
  log: Logger;
  config: ServerConfig;
}

const empty = z.object({}).passthrough();

/** Limits shared by all sockets of this server. */
export class SocketLimits {
  readonly events: RateLimiter;
  readonly joins: RateLimiter;
  readonly creates: RateLimiter;
  readonly chat = new Cooldown(1500);
  readonly reactions = new Cooldown(800);

  /** `scale` multiplies the event/join/create budgets (tests raise it; 1 in production). */
  constructor(scale = 1) {
    /** Any event: burst 30, 8 per second per guest. */
    this.events = new RateLimiter(30 * scale, 8 * scale);
    /** Joining by code: burst 8, one every 5 seconds per IP — makes code guessing impractical. */
    this.joins = new RateLimiter(8 * scale, 0.2 * scale);
    /** Room creation: burst 4, one every 10 seconds per guest. */
    this.creates = new RateLimiter(4 * scale, 0.1 * scale);
  }

  sweep() {
    this.events.sweep();
    this.joins.sweep();
    this.creates.sweep();
    this.chat.sweep();
    this.reactions.sweep();
  }
}

export function registerSocketHandlers(ctx: Ctx, limits = new SocketLimits()) {
  const { io, rooms, sessions, log, config } = ctx;
  const tokens = new WeakMap<ClientSocket, string>();

  // ── handshake: origin check + session authentication (never display names or socket ids)
  io.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (!isAllowedOrigin(origin, config)) return next(new Error('ORIGIN_NOT_ALLOWED'));
      const token = tokenFromRequest(socket.handshake.headers, (socket.handshake.auth as { token?: unknown })?.token);
      const guest = await sessions.authenticate(token);
      if (!guest || !token) return next(new Error('UNAUTHORIZED'));
      tokens.set(socket, token);
      socket.data.guestId = guest.guestId;
      socket.data.sessionId = guest.sessionId;
      socket.data.displayName = guest.profile.displayName;
      socket.data.roomId = null;
      next();
    } catch (err) {
      log.error({ err }, 'socket auth failed');
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const guestId = socket.data.guestId;
    const ip = clientIp(socket.handshake.headers, socket.handshake.address, config.TRUST_PROXY);

    /** Fresh guest (profile changes are picked up; revoked sessions are rejected). */
    const currentGuest = async (): Promise<AuthedGuest> => {
      const g = await sessions.authenticate(tokens.get(socket) ?? null);
      if (!g || g.guestId !== guestId) throw new RoomError('UNAUTHORIZED', 'Your session has expired. Please reload.');
      socket.data.displayName = g.profile.displayName;
      return g;
    };

    const currentRoom = (): RoomActor => {
      const room = rooms.get(socket.data.roomId);
      if (!room || room.closed) throw new RoomError('NOT_IN_ROOM', 'You are not in a room.');
      return room;
    };

    /**
     * Typed, validated, rate-limited handler with a guaranteed acknowledgement.
     * Every error is converted into a safe ApiError; internal details are only logged.
     */
    function on<E extends keyof ClientToServerEvents, S extends z.ZodType>(
      event: E,
      schema: S,
      handler: (payload: z.output<S>) => Promise<Ack<unknown>> | Ack<unknown>,
    ) {
      const listen = socket.on.bind(socket) as unknown as (ev: string, fn: (raw: unknown, ack: unknown) => void) => void;
      listen(event, async (raw: unknown, ack: unknown) => {
        const reply = (res: Ack<unknown>) => {
          if (typeof ack === 'function') (ack as (r: Ack<unknown>) => void)(res);
        };
        const fail = (error: ApiError) => reply({ ok: false, error });
        if (!limits.events.take(guestId)) return fail({ code: 'RATE_LIMITED', message: 'Slow down a little.' });
        const parsed = schema.safeParse(raw ?? {});
        if (!parsed.success) {
          return fail({ code: 'VALIDATION', message: parsed.error.issues[0]?.message ?? 'Invalid request.' });
        }
        try {
          reply(await handler(parsed.data));
        } catch (err) {
          if (err instanceof RoomError) return fail(err.toApi());
          log.error({ err, event, guestId }, 'socket handler failed');
          fail({ code: 'INTERNAL', message: 'Something went wrong. Please try again.' });
        }
      });
    }

    /** Leave whatever room this guest is in before entering another one. */
    const releasePrevious = async (exceptRoomId: string | null) => {
      const prev = rooms.roomOfGuest(guestId);
      if (!prev || prev.id === exceptRoomId || prev.closed) return;
      const seat = prev.seatOf(guestId);
      if (seat >= 0 && prev.status === 'playing' && !prev.seats[seat]?.left) {
        throw new RoomError(
          'ALREADY_IN_ROOM',
          `You are still playing in room ${prev.code}. Leave that match first.`,
          prev.code,
        );
      }
      await prev.enqueue(() => prev.leave(guestId, socket));
    };

    // ───────────────────────── rooms

    on('room:create', roomCreateSchema, async (p) => {
      if (!limits.creates.take(guestId)) throw new RoomError('RATE_LIMITED', 'You are creating rooms too quickly.');
      const guest = await currentGuest();
      await releasePrevious(null);
      const room = await rooms.create(guest, p);
      const joined = await room.enqueue(() => room.joinAsPlayer(guest, socket));
      socket.emit('room:created', joined);
      return { ok: true, data: joined };
    });

    on('room:join', roomJoinSchema, async (p) => {
      if (!limits.joins.take(`ip:${ip}`) || !limits.joins.take(`g:${guestId}`)) {
        throw new RoomError('RATE_LIMITED', 'Too many join attempts. Wait a moment and try again.');
      }
      const room = rooms.byJoinCode(p.code);
      if (!room || room.closed) throw new RoomError('NOT_FOUND', 'Room not found. Check the code — rooms expire when idle.');
      const guest = await currentGuest();
      await releasePrevious(room.id);
      const data = await room.enqueue(() =>
        p.asSpectator && room.seatOf(guestId) < 0 ? room.joinAsSpectator(guest, socket) : room.joinAsPlayer(guest, socket),
      );
      return { ok: true, data };
    });

    on('game:reconnect', reconnectSchema, async (p) => {
      const room = rooms.byJoinCode(p.code);
      if (!room || room.closed) throw new RoomError('NOT_FOUND', 'That room has closed.');
      const guest = await currentGuest();
      const data = await room.enqueue(() => room.reconnect(guest, socket));
      return { ok: true, data };
    });

    on('spectator:join', spectatorJoinSchema, async (p) => {
      if (!limits.joins.take(`ip:${ip}`)) throw new RoomError('RATE_LIMITED', 'Too many attempts. Try again shortly.');
      const room = rooms.byJoinCode(p.code);
      if (!room || room.closed) throw new RoomError('NOT_FOUND', 'Room not found.');
      const guest = await currentGuest();
      await releasePrevious(room.id);
      const data = await room.enqueue(() => room.joinAsSpectator(guest, socket));
      return { ok: true, data };
    });

    const leave = async () => {
      const room = rooms.get(socket.data.roomId) ?? rooms.roomOfGuest(guestId);
      if (!room || room.closed) return { ok: true as const, data: undefined };
      return room.enqueue(() => room.leave(guestId, socket));
    };
    on('room:leave', empty, leave);
    on('spectator:leave', empty, leave);

    on('room:ready', roomReadySchema, (p) => {
      const room = currentRoom();
      return room.enqueue(() => room.setReady(guestId, p.ready));
    });

    on('room:update-settings', roomUpdateSettingsSchema, (p) => {
      const room = currentRoom();
      return room.enqueue(() => room.updateSettings(guestId, p as Parameters<RoomActor['updateSettings']>[1]));
    });

    on('room:add-bot', roomAddBotSchema, (p) => {
      const room = currentRoom();
      return room.enqueue(() => room.addBot(guestId, p.difficulty));
    });

    on('room:remove-bot', roomRemoveBotSchema, (p) => {
      const room = currentRoom();
      return room.enqueue(() => room.removeBot(guestId, p.seat));
    });

    on('room:kick-player', roomKickSchema, (p) => {
      const room = currentRoom();
      return room.enqueue(() => room.kick(guestId, p.guestId));
    });

    on('room:transfer-host', roomTransferHostSchema, (p) => {
      const room = currentRoom();
      return room.enqueue(() => room.transferHost(guestId, p.guestId));
    });

    // ───────────────────────── game

    on('game:start', empty, () => {
      const room = currentRoom();
      return room.enqueue(() => room.start(guestId));
    });

    /** Seat numbers are always taken from the server-side seat, never from the client. */
    const act = (action: Action, p: { actionId: string; expectedVersion?: number | undefined }) => {
      const room = currentRoom();
      return room.enqueue(() => room.act(guestId, action, p.actionId, p.expectedVersion));
    };

    on('game:play-card', gamePlaySchema, (p) =>
      act(
        {
          type: 'play',
          seat: -1,
          cardIds: p.cardIds,
          ...(p.color ? { color: p.color } : {}),
          ...(p.swapTarget !== undefined ? { swapTarget: p.swapTarget } : {}),
        },
        p,
      ),
    );
    on('game:draw-card', gameSimpleActionSchema, (p) => act({ type: 'draw', seat: -1 }, p));
    on('game:pass', gameSimpleActionSchema, (p) => act({ type: 'pass', seat: -1 }, p));
    on('game:choose-color', gameColorSchema, (p) => act({ type: 'choose-color', seat: -1, color: p.color }, p));
    on('game:swap-hand', gameSwapSchema, (p) => act({ type: 'swap', seat: -1, target: p.target }, p));
    on('game:declare-clash', gameSimpleActionSchema, (p) => act({ type: 'declare-clash', seat: -1 }, p));
    on('game:catch-clash', gameCatchSchema, (p) => act({ type: 'catch-clash', seat: -1, target: p.target }, p));
    on('game:challenge-draw-four', gameSimpleActionSchema, (p) => act({ type: 'challenge', seat: -1 }, p));
    on('game:accept-penalty', gameSimpleActionSchema, (p) => act({ type: 'accept', seat: -1 }, p));

    on('round:ready', empty, () => {
      const room = currentRoom();
      return room.enqueue(() => room.roundReady(guestId));
    });

    on('rematch:vote', rematchVoteSchema, (p) => {
      const room = currentRoom();
      return room.enqueue(() => room.rematchVote(guestId, p.accept));
    });

    // ───────────────────────── chat (predefined messages only — no free text)

    on('chat:quick-message', quickChatSchema, (p) => {
      const room = currentRoom();
      if (!limits.chat.ready(guestId)) throw new RoomError('RATE_LIMITED', 'Wait a moment before sending another message.');
      room.chat(guestId, p.id);
      return { ok: true, data: undefined };
    });

    on('chat:reaction', reactionSchema, (p) => {
      const room = currentRoom();
      if (!limits.reactions.ready(guestId)) throw new RoomError('RATE_LIMITED', 'Easy on the reactions!');
      room.reaction(guestId, p.id);
      return { ok: true, data: undefined };
    });

    on('time:sync', z.object({ clientTime: z.number() }), (p) => ({
      ok: true,
      data: { clientTime: p.clientTime, serverTime: Date.now() },
    }));

    socket.on('disconnect', () => {
      const room = rooms.get(socket.data.roomId);
      if (!room || room.closed) return;
      void room.enqueue(() => room.onSocketGone(guestId, socket.id)).catch(() => undefined);
    });
  });
}
