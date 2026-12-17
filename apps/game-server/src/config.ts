import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
// Root .env for local development; real deployments inject environment variables.
loadEnv({ path: path.resolve(here, '../../../.env'), quiet: true });
loadEnv({ quiet: true });

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET must be at least 16 characters'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  COOKIE_SECURE: bool,
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().optional().transform((v) => (v ? v : undefined)),
  TRUST_PROXY: bool,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DISCONNECT_GRACE_SECONDS: z.coerce.number().int().min(0).default(30),
  ROOM_IDLE_TTL_MINUTES: z.coerce.number().int().min(1).default(60),
  SPECTATOR_LIMIT: z.coerce.number().int().min(0).max(200).default(20),
  RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).default(365),
  /**
   * Also return the session token in the response body so the web app can send it as a bearer token.
   * Needed only when the web app and game server are on different sites and third-party cookies are blocked.
   */
  SESSION_BEARER: bool,
  /** Multiplier for AI "thinking" delays (1 = human-like pacing, 0 = instant; tests use 0). */
  BOT_DELAY_SCALE: z.coerce.number().min(0).max(5).default(1),
  /** Multiplies every rate-limit budget (e.g. raise for LAN events where many players share one IP). */
  RATE_LIMIT_SCALE: z.coerce.number().min(0.1).max(10_000).default(1),
});

export type ServerConfig = z.infer<typeof envSchema> & { corsOrigins: string[] };

export function loadConfig(overrides: Partial<Record<string, string>> = {}): ServerConfig {
  const parsed = envSchema
    .superRefine((env, ctx) => {
      if (env.NODE_ENV === 'production' && /replace-with|changeme|example/i.test(env.SESSION_SECRET)) {
        ctx.addIssue({ code: 'custom', path: ['SESSION_SECRET'], message: 'still the example value — generate one with `openssl rand -hex 32`' });
      }
      if (env.COOKIE_SAMESITE === 'none' && !env.COOKIE_SECURE) {
        ctx.addIssue({ code: 'custom', path: ['COOKIE_SAMESITE'], message: 'SameSite=None requires COOKIE_SECURE=true (browsers reject it otherwise)' });
      }
    })
    .safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid server configuration:\n${msg}`);
  }
  return {
    ...parsed.data,
    corsOrigins: parsed.data.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
