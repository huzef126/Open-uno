'use client';

import type { Ack, ClientToServerEvents, ServerToClientEvents } from '@card-clash/shared-types';
import { io, type Socket } from 'socket.io-client';
import { useProfile } from './stores';
import { gameServerUrl } from './utils';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: GameSocket | null = null;

/** One shared connection per tab. Auth uses the session cookie, or the bearer token in bearer mode. */
export function getSocket(): GameSocket {
  if (socket) return socket;
  socket = io(gameServerUrl(), {
    withCredentials: true,
    transports: ['websocket', 'polling'],
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
    auth: (cb) => {
      const token = useProfile.getState().token;
      cb(token ? { token } : {});
    },
  }) as GameSocket;
  return socket;
}

export async function connectSocket(): Promise<GameSocket> {
  const s = getSocket();
  if (s.connected) return s;
  await new Promise<void>((resolve, reject) => {
    const onConnect = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      s.off('connect', onConnect);
      s.off('connect_error', onError);
    };
    s.on('connect', onConnect);
    s.on('connect_error', onError);
    s.connect();
  });
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
}

/** Emit with an acknowledgement and a timeout. Never throws: failures come back as an error Ack. */
export async function emitAck<T = undefined>(event: keyof ClientToServerEvents, payload: unknown = {}): Promise<Ack<T>> {
  const s = getSocket();
  if (!s.connected) return { ok: false, error: { code: 'INTERNAL', message: 'Not connected to the game server.' } };
  try {
    const emit = s.timeout(8000).emitWithAck as unknown as (ev: string, p: unknown) => Promise<Ack<T>>;
    return await emit.call(s.timeout(8000), event, payload);
  } catch {
    return { ok: false, error: { code: 'INTERNAL', message: 'The server did not respond. Please try again.' } };
  }
}

/** Estimate server clock offset (serverTime - clientTime) with a single round-trip. */
export async function syncClock(): Promise<number> {
  const sent = Date.now();
  const r = await emitAck<{ clientTime: number; serverTime: number }>('time:sync', { clientTime: sent });
  if (!r.ok) return 0;
  const now = Date.now();
  return r.data.serverTime - (sent + now) / 2;
}
