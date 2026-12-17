import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { clientIp, isAllowedOrigin } from '../src/http/util';

describe('clientIp', () => {
  it('ignores X-Forwarded-For unless a trusted proxy is configured', () => {
    expect(clientIp({ 'x-forwarded-for': '1.2.3.4' }, '10.0.0.1', false)).toBe('10.0.0.1');
  });

  it('uses the entry appended by the trusted proxy, not client-supplied ones', () => {
    // The client sent "X-Forwarded-For: 6.6.6.6"; nginx appended the real address.
    expect(clientIp({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }, '127.0.0.1', true)).toBe('203.0.113.9');
    expect(clientIp({ 'x-forwarded-for': '203.0.113.9' }, '127.0.0.1', true)).toBe('203.0.113.9');
    expect(clientIp({}, '127.0.0.1', true)).toBe('127.0.0.1');
  });
});

describe('isAllowedOrigin', () => {
  const config = loadConfig({ CORS_ORIGINS: 'https://play.example.com', SESSION_SECRET: 'x'.repeat(32), DATABASE_URL: 'postgresql://x' });
  it('accepts listed origins and requests without an Origin header', () => {
    expect(isAllowedOrigin('https://play.example.com', config)).toBe(true);
    expect(isAllowedOrigin(undefined, config)).toBe(true);
  });
  it('rejects other sites', () => {
    expect(isAllowedOrigin('https://evil.example.net', config)).toBe(false);
    expect(isAllowedOrigin('https://play.example.com.evil.net', config)).toBe(false);
  });
});

describe('loadConfig', () => {
  const base = { DATABASE_URL: 'postgresql://x', SESSION_SECRET: 'a'.repeat(32) };
  it('refuses the example session secret in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', SESSION_SECRET: 'replace-with-a-long-random-hex-string' })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).not.toThrow();
  });
  it('refuses SameSite=None without Secure cookies', () => {
    expect(() => loadConfig({ ...base, COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SAMESITE/);
  });
});
