import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { ProfileDto, ProfileInput } from '@card-clash/shared-types';
import type { ServerConfig } from '../config';
import type { Store } from '../persistence/store';

export const SESSION_COOKIE = 'cc_session';

export interface AuthedGuest {
  guestId: string;
  sessionId: string;
  profile: ProfileDto;
}

/** Parse a Cookie header without dependencies. */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

/** Extract a session token from a cookie or an `Authorization: Bearer` header. */
export function tokenFromRequest(headers: IncomingMessage['headers'], authToken?: unknown): string | null {
  if (typeof authToken === 'string' && authToken.length >= 32 && authToken.length <= 128) return authToken;
  const auth = headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t.length >= 32 && t.length <= 128) return t;
  }
  const cookie = parseCookies(headers.cookie)[SESSION_COOKIE];
  return cookie && cookie.length >= 32 && cookie.length <= 128 ? cookie : null;
}

/**
 * Guest sessions. A session token is 32 random bytes (base64url). Only HMAC-SHA256(token, SESSION_SECRET)
 * is stored, so a database leak does not reveal usable tokens. Display names and socket ids are never used
 * to authenticate.
 */
export class SessionService {
  private cache = new Map<string, { guest: AuthedGuest; at: number }>();
  private static CACHE_MS = 60_000;

  constructor(
    private readonly store: Store,
    private readonly config: ServerConfig,
  ) {}

  hash(token: string): string {
    return createHmac('sha256', this.config.SESSION_SECRET).update(token).digest('hex');
  }

  async createGuest(profile: ProfileInput, userAgent?: string): Promise<{ token: string; guest: AuthedGuest }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.SESSION_TTL_DAYS * 86_400_000);
    const user = await this.store.createGuest(profile, this.hash(token), expiresAt, userAgent);
    const guest: AuthedGuest = {
      guestId: user.id,
      sessionId: user.sessions[0]!.id,
      profile: { guestId: user.id, ...profile },
    };
    return { token, guest };
  }

  async authenticate(token: string | null): Promise<AuthedGuest | null> {
    if (!token) return null;
    const hash = this.hash(token);
    const cached = this.cache.get(hash);
    if (cached && Date.now() - cached.at < SessionService.CACHE_MS) return cached.guest;
    const session = await this.store.findSession(hash);
    if (!session || session.revokedAt || session.expiresAt.getTime() < Date.now() || !session.guest.profile) {
      this.cache.delete(hash);
      return null;
    }
    // Constant-time comparison as defence in depth (lookup was by hash already).
    if (!timingSafeEqual(Buffer.from(session.tokenHash), Buffer.from(hash))) return null;
    const p = session.guest.profile;
    const guest: AuthedGuest = {
      guestId: session.guestId,
      sessionId: session.id,
      profile: { guestId: session.guestId, displayName: p.displayName, avatar: p.avatar, color: p.color },
    };
    this.cache.set(hash, { guest, at: Date.now() });
    void this.store.touchSession(session.id, session.guestId).catch(() => undefined);
    return guest;
  }

  async updateProfile(guest: AuthedGuest, profile: ProfileInput): Promise<ProfileDto> {
    await this.store.updateProfile(guest.guestId, profile);
    for (const [k, v] of this.cache) if (v.guest.guestId === guest.guestId) this.cache.delete(k);
    return { guestId: guest.guestId, ...profile };
  }

  async revoke(guest: AuthedGuest, token: string) {
    await this.store.revokeSession(guest.sessionId);
    this.cache.delete(this.hash(token));
  }

  cookieHeader(token: string, maxAgeSeconds = this.config.SESSION_TTL_DAYS * 86_400): string {
    const parts = [
      `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${maxAgeSeconds}`,
      `SameSite=${this.config.COOKIE_SAMESITE[0]!.toUpperCase()}${this.config.COOKIE_SAMESITE.slice(1)}`,
    ];
    if (this.config.COOKIE_SECURE || this.config.COOKIE_SAMESITE === 'none') parts.push('Secure');
    if (this.config.COOKIE_DOMAIN) parts.push(`Domain=${this.config.COOKIE_DOMAIN}`);
    return parts.join('; ');
  }

  clearCookieHeader(): string {
    return this.cookieHeader('', 0);
  }
}
