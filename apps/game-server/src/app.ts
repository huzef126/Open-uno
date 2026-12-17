import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createPrismaClient, type PrismaClient } from '@card-clash/database';
import { Server } from 'socket.io';
import type { ServerConfig } from './config';
import { HttpLimits, createHttpHandler } from './http/routes';
import { isAllowedOrigin } from './http/util';
import type { Logger } from './logger';
import { Store } from './persistence/store';
import type { IO } from './rooms/room-actor';
import { RoomManager } from './rooms/room-manager';
import { SessionService } from './sessions/session-service';
import { SocketLimits, registerSocketHandlers } from './socket/handlers';

export interface GameServer {
  config: ServerConfig;
  http: HttpServer;
  io: IO;
  db: PrismaClient;
  store: Store;
  rooms: RoomManager;
  sessions: SessionService;
  /** Restore rooms from the database and start listening. Resolves with the bound port. */
  start(port?: number): Promise<number>;
  /** Stop timers, close sockets and the database pool. */
  stop(): Promise<void>;
}

export interface GameServerOptions {
  /** Multiplies all rate-limit budgets. Production uses 1. */
  rateLimitScale?: number;
}

export function createGameServer(config: ServerConfig, log: Logger, opts: GameServerOptions = {}): GameServer {
  const db = createPrismaClient(config.DATABASE_URL);
  const store = new Store(db);
  const sessions = new SessionService(store, config);
  const startedAt = Date.now();
  const scale = opts.rateLimitScale ?? config.RATE_LIMIT_SCALE;
  const httpLimits = new HttpLimits(scale);
  const socketLimits = new SocketLimits(scale);

  // RoomManager needs io, io needs the http server, the http handler needs the room manager.
  const http = createServer((req, res) => void httpHandler(req, res));
  const io: IO = new Server(http, {
    cors: { origin: config.corsOrigins, credentials: true },
    allowRequest: (req, cb) => cb(null, isAllowedOrigin(req.headers.origin, config)),
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    serveClient: false,
  });
  const rooms = new RoomManager(io, store, log, config);
  const httpHandler = createHttpHandler({ store, sessions, rooms, log, config, startedAt }, httpLimits);
  registerSocketHandlers({ io, rooms, sessions, log, config }, socketLimits);

  const timers: NodeJS.Timeout[] = [];

  return {
    config,
    http,
    io,
    db,
    store,
    rooms,
    sessions,
    async start(port = config.PORT) {
      await rooms.restore();
      timers.push(
        setInterval(() => void rooms.sweep().catch((err) => log.error({ err }, 'room sweep failed')), 30_000),
        setInterval(() => {
          httpLimits.sweep();
          socketLimits.sweep();
        }, 5 * 60_000),
        setInterval(
          () =>
            void store
              .runRetention(config.RETENTION_DAYS)
              .then((r) => log.info(r, 'retention job finished'))
              .catch((err) => log.error({ err }, 'retention job failed')),
          6 * 60 * 60_000,
        ),
      );
      for (const t of timers) t.unref();
      await new Promise<void>((resolve, reject) => {
        http.once('error', reject);
        http.listen(port, config.HOST, () => resolve());
      });
      const bound = (http.address() as AddressInfo).port;
      log.info({ port: bound, origins: config.corsOrigins }, 'game server listening');
      return bound;
    },
    async stop() {
      for (const t of timers) clearInterval(t);
      rooms.dispose();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await db.$disconnect();
    },
  };
}
