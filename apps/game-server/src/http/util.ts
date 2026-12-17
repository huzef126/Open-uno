import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import type { ApiError } from '@card-clash/shared-types';
import type { ServerConfig } from '../config';

/**
 * The client address for rate limiting. With TRUST_PROXY (exactly one trusted reverse proxy in front),
 * use the right-most X-Forwarded-For entry: the one our proxy appended. Entries to its left are supplied
 * by the client and could be forged to dodge per-IP limits.
 */
export function clientIp(headers: IncomingHttpHeaders, remote: string | undefined, trustProxy: boolean): string {
  if (trustProxy) {
    const fwd = headers['x-forwarded-for'];
    const raw = Array.isArray(fwd) ? fwd.join(',') : fwd;
    const last = raw?.split(',').map((s) => s.trim()).filter(Boolean).pop();
    if (last) return last;
  }
  return remote ?? 'unknown';
}

/**
 * Browsers always send Origin on cross-origin requests and WebSocket upgrades, so a request from a
 * foreign site is rejected here. Requests without an Origin (server-to-server, CLI tools) are allowed:
 * they cannot carry a victim's cookies.
 */
export function isAllowedOrigin(origin: string | undefined, config: ServerConfig): boolean {
  if (!origin) return true;
  return config.corsOrigins.includes(origin) || config.corsOrigins.includes('*');
}

export function applyCors(req: IncomingMessage, res: ServerResponse, config: ServerConfig) {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin, config)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  res.setHeader('Vary', 'Origin');
}

export function securityHeaders(res: ServerResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
}

export function sendJson(res: ServerResponse, status: number, body: unknown, cache = 'no-store') {
  const json = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.setHeader('Content-Length', Buffer.byteLength(json));
  res.end(json);
}

export function sendError(res: ServerResponse, status: number, error: ApiError) {
  sendJson(res, status, { error });
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly error: ApiError,
  ) {
    super(error.message);
  }
}

/** Read a small JSON body (max 4 KiB). */
export async function readJson(req: IncomingMessage, limit = 4096): Promise<unknown> {
  const type = req.headers['content-type'] ?? '';
  if (!type.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, { code: 'VALIDATION', message: 'Expected a JSON body.' });
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, { code: 'VALIDATION', message: 'Request body too large.' });
    chunks.push(chunk as Buffer);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, { code: 'VALIDATION', message: 'Malformed JSON.' });
  }
}
