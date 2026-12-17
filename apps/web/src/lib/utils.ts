import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Random id usable as an action id (8–64 chars of [A-Za-z0-9_-]). */
export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID().replace(/-/g, '');
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const CONFIGURED_SERVER_URL = (process.env.NEXT_PUBLIC_GAME_SERVER_URL || 'http://localhost:4000').replace(/\/$/, '');
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The game server's base URL. When the build points at a loopback address but the page was opened
 * from another host (a phone on the LAN using the PC's IP), "localhost" would mean the phone itself,
 * so use the page's hostname with the configured port instead. Real deployments set a public URL and
 * are unaffected.
 */
export function gameServerUrl(): string {
  if (typeof window === 'undefined') return CONFIGURED_SERVER_URL;
  try {
    const url = new URL(CONFIGURED_SERVER_URL);
    if (LOOPBACK.has(url.hostname) && !LOOPBACK.has(window.location.hostname)) {
      url.hostname = window.location.hostname;
      return url.toString().replace(/\/$/, '');
    }
  } catch {
    // Fall through to the configured value.
  }
  return CONFIGURED_SERVER_URL;
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function formatDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m}m ${s % 60}s` : `${s}s`;
}
