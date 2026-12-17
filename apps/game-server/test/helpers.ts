import { randomUUID } from 'node:crypto';
import type { Card } from '@card-clash/game-config';
import type {
  Ack,
  ClientToServerEvents,
  GameStateDto,
  PrivateHandDto,
  RoomJoinedDto,
  ServerToClientEvents,
  SessionDto,
} from '@card-clash/shared-types';
import pg from 'pg';
import { io as ioClient, type Socket } from 'socket.io-client';
import { createGameServer, type GameServer } from '../src/app';
import { loadConfig } from '../src/config';
import { createLogger } from '../src/logger';

export const ORIGIN = 'http://localhost:3000';

export function testDbUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL missing — global setup did not run');
  return url;
}

/** Remove all rows (keeps the schema). */
export async function resetDb() {
  const client = new pg.Client({ connectionString: testDbUrl() });
  await client.connect();
  try {
    const { rows } = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
    );
    if (rows.length) await client.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} CASCADE`);
  } finally {
    await client.end();
  }
}

export interface TestServer {
  server: GameServer;
  url: string;
  stop(): Promise<void>;
}

export async function startServer(env: Record<string, string> = {}, rateLimitScale = 1000): Promise<TestServer> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: testDbUrl(),
    SESSION_SECRET: 'test-secret-test-secret-test-secret',
    CORS_ORIGINS: ORIGIN,
    HOST: '127.0.0.1',
    LOG_LEVEL: 'silent',
    DISCONNECT_GRACE_SECONDS: '1',
    BOT_DELAY_SCALE: '0',
    SESSION_BEARER: 'true',
    ...env,
  });
  const server = createGameServer(config, createLogger('silent', false), { rateLimitScale });
  const port = await server.start(0);
  const url = `http://127.0.0.1:${port}`;
  return { server, url, stop: () => server.stop() };
}

export type ClientSock = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface Player {
  name: string;
  token: string;
  guestId: string;
  socket: ClientSock;
  /** Every event this client received, in order. */
  log: { ev: string; payload: unknown }[];
  hand: PrivateHandDto | null;
  state: GameStateDto | null;
}

export async function createSession(url: string, name: string, avatar = 'fox', color = 'sky'): Promise<SessionDto> {
  const res = await fetch(`${url}/api/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ displayName: name, avatar, color }),
  });
  if (res.status !== 201) throw new Error(`session failed ${res.status}: ${await res.text()}`);
  return (await res.json()) as SessionDto;
}

export function connect(url: string, token: string, extraHeaders: Record<string, string> = { origin: ORIGIN }): ClientSock {
  return ioClient(url, {
    auth: { token },
    transports: ['websocket'],
    extraHeaders,
    reconnection: false,
    forceNew: true,
  }) as ClientSock;
}

export async function waitConnected(socket: ClientSock): Promise<void> {
  if (socket.connected) return;
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', () => resolve());
    socket.once('connect_error', (err) => reject(err));
  });
}

export async function newPlayer(url: string, name: string): Promise<Player> {
  const session = await createSession(url, name);
  return attachPlayer(url, name, session.token!, session.profile.guestId);
}

export async function attachPlayer(url: string, name: string, token: string, guestId: string): Promise<Player> {
  const socket = connect(url, token);
  const p: Player = { name, token, guestId, socket, log: [], hand: null, state: null };
  socket.onAny((ev: string, payload: unknown) => {
    p.log.push({ ev, payload });
    if (ev === 'game:private-hand') p.hand = payload as PrivateHandDto;
    if (ev === 'game:state') p.state = payload as GameStateDto;
  });
  await waitConnected(socket);
  return p;
}

/** Emit with acknowledgement. */
export async function call<T = undefined>(socket: ClientSock, event: string, payload: unknown = {}): Promise<Ack<T>> {
  const emit = socket.timeout(10_000).emitWithAck as unknown as (ev: string, p: unknown) => Promise<Ack<T>>;
  return emit.call(socket.timeout(10_000), event, payload);
}

export async function ok<T>(p: Promise<Ack<T>>): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}: ${r.error.message}`);
  return r.data;
}

export const aid = () => randomUUID().replace(/-/g, '');

export async function waitFor<T>(check: () => T | undefined | null | false, timeoutMs = 10_000, label = 'condition'): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const baseRoom = {
  mode: 'classic',
  maxPlayers: 4,
  matchFormat: 'single',
  turnTimerSec: 0,
  allowSpectators: true,
  aiDifficulty: 'easy',
  rules: {},
  bots: 0,
} as const;

export async function createRoom(host: Player, overrides: Record<string, unknown> = {}): Promise<RoomJoinedDto> {
  return ok(call<RoomJoinedDto>(host.socket, 'room:create', { ...baseRoom, ...overrides }));
}

export function cardIdsIn(value: unknown): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.id === 'string' && typeof o.kind === 'string') out.add(o.id);
      Object.values(o).forEach(walk);
    }
  };
  walk(value);
  return out;
}

export function handIds(cards: Card[]): string[] {
  return cards.map((c) => c.id);
}

export function closeAll(...players: Player[]) {
  for (const p of players) p.socket.disconnect();
}
