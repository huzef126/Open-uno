import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  leaderboardQuerySchema,
  profileInputSchema,
  roomCodeSchema,
  type SessionDto,
} from '@card-clash/shared-types';
import type { ServerConfig } from '../config';
import type { Logger } from '../logger';
import { RateLimiter } from '../middleware/rate-limit';
import type { Store } from '../persistence/store';
import type { RoomManager } from '../rooms/room-manager';
import { tokenFromRequest, type AuthedGuest, type SessionService } from '../sessions/session-service';
import {
  HttpError,
  applyCors,
  clientIp,
  isAllowedOrigin,
  readJson,
  securityHeaders,
  sendError,
  sendJson,
} from './util';

interface Ctx {
  store: Store;
  sessions: SessionService;
  rooms: RoomManager;
  log: Logger;
  config: ServerConfig;
  startedAt: number;
}

export class HttpLimits {
  readonly api: RateLimiter;
  readonly sessions: RateLimiter;
  readonly previews: RateLimiter;
  /** `scale` multiplies every budget (tests raise it; 1 in production). */
  constructor(scale = 1) {
    /** All API calls: burst 60, 10/s per IP. */
    this.api = new RateLimiter(60 * scale, 10 * scale);
    /** Guest creation: burst 5, one per 20 s per IP. */
    this.sessions = new RateLimiter(5 * scale, 0.05 * scale);
    /** Room previews by code: burst 10, one every 3 s per IP. */
    this.previews = new RateLimiter(10 * scale, 0.33 * scale);
  }
  sweep() {
    this.api.sweep();
    this.sessions.sweep();
    this.previews.sweep();
  }
}

/** Plain node:http handler for health checks and the small REST API. Socket.IO handles /socket.io/. */
export function createHttpHandler(ctx: Ctx, limits = new HttpLimits()) {
  const { store, sessions, rooms, log, config } = ctx;

  const authed = async (req: IncomingMessage): Promise<{ guest: AuthedGuest; token: string }> => {
    const token = tokenFromRequest(req.headers);
    const guest = await sessions.authenticate(token);
    if (!guest || !token) throw new HttpError(401, { code: 'UNAUTHORIZED', message: 'No active guest session.' });
    return { guest, token };
  };

  const sessionDto = (guest: AuthedGuest, token: string | null, createdAt = new Date()): SessionDto => ({
    profile: guest.profile,
    ...(config.SESSION_BEARER && token ? { token } : {}),
    createdAt: createdAt.toISOString(),
  });

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    const path = url.pathname.replace(/\/+$/, '') || '/';
    securityHeaders(res);
    applyCors(req, res, config);

    try {
      if (method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }

      // ── health
      if (path === '/health' && method === 'GET') {
        return sendJson(res, 200, { status: 'ok', uptimeSec: Math.round((Date.now() - ctx.startedAt) / 1000) });
      }
      if (path === '/ready' && method === 'GET') {
        const db = await store.ping();
        return sendJson(res, db ? 200 : 503, { status: db ? 'ready' : 'degraded', db, rooms: rooms.size });
      }

      if (!path.startsWith('/api/')) {
        return sendError(res, 404, { code: 'NOT_FOUND', message: 'Not found.' });
      }

      const ip = clientIp(req.headers, req.socket.remoteAddress, config.TRUST_PROXY);
      if (!limits.api.take(ip)) throw new HttpError(429, { code: 'RATE_LIMITED', message: 'Too many requests.' });
      // CSRF defence for cookie-authenticated, state-changing requests: the Origin must be allowed.
      if (method !== 'GET' && !isAllowedOrigin(req.headers.origin, config)) {
        throw new HttpError(403, { code: 'UNAUTHORIZED', message: 'Origin not allowed.' });
      }

      // ── session
      if (path === '/api/session') {
        if (method === 'GET') {
          const { guest, token } = await authed(req);
          return sendJson(res, 200, sessionDto(guest, token));
        }
        if (method === 'POST') {
          const body = profileInputSchema.safeParse(await readJson(req));
          if (!body.success) {
            throw new HttpError(400, { code: 'VALIDATION', message: body.error.issues[0]?.message ?? 'Invalid profile.' });
          }
          // An existing valid session is reused (the profile is updated) instead of minting a new identity.
          const existingToken = tokenFromRequest(req.headers);
          const existing = await sessions.authenticate(existingToken);
          if (existing && existingToken) {
            const profile = await sessions.updateProfile(existing, body.data);
            return sendJson(res, 200, sessionDto({ ...existing, profile }, existingToken));
          }
          if (!limits.sessions.take(ip)) {
            throw new HttpError(429, { code: 'RATE_LIMITED', message: 'Too many new players from this network.' });
          }
          const { token, guest } = await sessions.createGuest(body.data, req.headers['user-agent']);
          res.setHeader('Set-Cookie', sessions.cookieHeader(token));
          return sendJson(res, 201, sessionDto(guest, token));
        }
        if (method === 'DELETE') {
          const { guest, token } = await authed(req);
          await sessions.revoke(guest, token);
          res.setHeader('Set-Cookie', sessions.clearCookieHeader());
          return sendJson(res, 200, { ok: true });
        }
      }

      if (path === '/api/profile' && method === 'PATCH') {
        const { guest, token } = await authed(req);
        const body = profileInputSchema.safeParse(await readJson(req));
        if (!body.success) {
          throw new HttpError(400, { code: 'VALIDATION', message: body.error.issues[0]?.message ?? 'Invalid profile.' });
        }
        const profile = await sessions.updateProfile(guest, body.data);
        return sendJson(res, 200, sessionDto({ ...guest, profile }, token));
      }

      // ── rooms
      const roomMatch = /^\/api\/rooms\/([^/]+)$/.exec(path);
      if (roomMatch && method === 'GET') {
        if (!limits.previews.take(ip)) throw new HttpError(429, { code: 'RATE_LIMITED', message: 'Too many lookups.' });
        const code = roomCodeSchema.safeParse(decodeURIComponent(roomMatch[1]!));
        if (!code.success) throw new HttpError(400, { code: 'VALIDATION', message: 'Room codes are 6 letters or digits.' });
        const preview = rooms.preview(code.data);
        if (!preview) throw new HttpError(404, { code: 'NOT_FOUND', message: 'Room not found or expired.' });
        return sendJson(res, 200, preview);
      }

      // ── stats & leaderboard
      if (path === '/api/leaderboard' && method === 'GET') {
        const q = leaderboardQuerySchema.safeParse(Object.fromEntries(url.searchParams));
        if (!q.success) throw new HttpError(400, { code: 'VALIDATION', message: 'Invalid leaderboard query.' });
        // Public, non-personal data: a short shared cache is fine.
        return sendJson(res, 200, await store.leaderboard(q.data), 'public, max-age=15');
      }
      if (path === '/api/stats/me' && method === 'GET') {
        const { guest } = await authed(req);
        return sendJson(res, 200, await store.myStats(guest.guestId));
      }

      throw new HttpError(404, { code: 'NOT_FOUND', message: 'Not found.' });
    } catch (err) {
      if (err instanceof HttpError) return sendError(res, err.status, err.error);
      log.error({ err, path, method }, 'http handler failed');
      if (!res.headersSent) sendError(res, 500, { code: 'INTERNAL', message: 'Internal server error.' });
    }
  };
}
