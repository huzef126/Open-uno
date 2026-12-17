# Deployment

No hosting provider has been chosen. This guide covers the two pieces that must run, how to configure
them, and how the provided containers fit common setups.

## What runs

| Service | Image / command | Port | Needs |
|---|---|---|---|
| Web app | `apps/web/Dockerfile` (Next.js standalone, `node apps/web/server.js`) | 3000 | Nothing at runtime; the game server URL is baked in at build time |
| Game server | `apps/game-server/Dockerfile` target `runner` (`node dist/index.js`) | 4000 | PostgreSQL, `SESSION_SECRET`, allowed origins |
| Migrations | same Dockerfile, target `migrator` (`prisma migrate deploy`) | – | PostgreSQL; run before each new server version |
| PostgreSQL | 15 or newer (compose uses 17) | 5432 | Persistent volume, backups |

The game server keeps live rooms in memory and must run as **one instance** (see Scaling below). It needs
long-lived WebSocket connections, so serverless/function platforms are not suitable for it. The web app
is stateless and can run anywhere that serves a Node server or container.

## Configuration

All variables are listed with comments in [`.env.example`](../.env.example). The essentials for production:

| Variable | Where | Value |
|---|---|---|
| `DATABASE_URL` | server, migrator | PostgreSQL connection string |
| `SESSION_SECRET` | server | `openssl rand -hex 32`. The server refuses to start in production with the example value. Rotating it signs everyone out. |
| `CORS_ORIGINS` | server | The exact web origin(s), e.g. `https://play.example.com` |
| `COOKIE_SECURE` | server | `true` behind HTTPS |
| `COOKIE_SAMESITE` | server | `lax` when web and API share a registrable domain (`play.example.com` + `api.example.com`); `none` (+ secure) if they are on different sites |
| `SESSION_BEARER` | server | `true` only when web and API are on different sites (third-party cookies may be blocked) |
| `TRUST_PROXY` | server | `true` when exactly one reverse proxy sits in front and appends `X-Forwarded-For` |
| `NEXT_PUBLIC_GAME_SERVER_URL` | web **build arg** | Public URL of the game server, e.g. `https://api.example.com` |

Recommended layout: web on `https://play.example.com`, game server on `https://api.example.com`. Cookies
stay first-party and no bearer token is needed.

## Single host with Docker Compose (VPS, home server)

```bash
cp .env.example .env
# edit .env: SESSION_SECRET, POSTGRES_PASSWORD, CORS_ORIGINS, COOKIE_SECURE=true, TRUST_PROXY=true,
#            NEXT_PUBLIC_GAME_SERVER_URL=https://api.example.com
docker compose --profile app up -d --build
docker compose ps        # postgres, game-server and web healthy; migrate exited 0
```

Put a TLS-terminating reverse proxy in front. A complete nginx example with WebSocket upgrade, timeouts
and security headers is in [`deploy/nginx.conf`](deploy/nginx.conf). In production, remove the
`ports:` mapping of `postgres` (or bind it to `127.0.0.1`) so the database is not exposed.

Upgrades: `docker compose --profile app up -d --build` rebuilds, re-runs `migrate`, then restarts the
server. Rooms in progress are restored from their latest snapshot; players reconnect automatically.

## Managed platforms

- **Container platforms** (any service that runs a Dockerfile with a persistent process and WebSockets):
  deploy `apps/game-server/Dockerfile` (target `runner`) with one instance, run the `migrator` target as a
  release/pre-deploy job, and attach a managed PostgreSQL. Health check path: `/ready`.
- **Web app:** deploy `apps/web/Dockerfile`, or build `apps/web` on a Next.js host with the build-time
  variable `NEXT_PUBLIC_GAME_SERVER_URL`. The service worker (`/sw.js`) must be served from the site root.
- Set `CORS_ORIGINS` to the web app's final origin, including any custom domain.

## Health and monitoring

- `GET /health` — process is up. `GET /ready` — database reachable (use for readiness probes).
- Web: `GET /api/health` returns the build id.
- Logs are JSON (pino) on stdout; set `LOG_LEVEL`. No secrets, tokens or hands are logged.

## Backups and restore

Everything persistent is in PostgreSQL (guests, sessions, rooms, matches, events, snapshots, results,
statistics, leaderboard). Offline games live only in each player's browser.

```bash
# Backup (compose)
docker compose exec -T postgres pg_dump -U cardclash -d cardclash -Fc > cardclash-$(date +%F).dump

# Restore into an empty database
docker compose exec -T postgres pg_restore -U cardclash -d cardclash --clean --if-exists < cardclash-2026-12-17.dump
```

Run backups daily and keep several generations off the host. Test a restore periodically into a scratch
database. Finished-match events and snapshots are pruned after `RETENTION_DAYS` (default 30); results and
statistics are kept.

## Scaling

One game-server instance handles many rooms (each room is a small in-memory actor). To run several
instances you would need sticky sessions, a Socket.IO adapter (e.g. Redis) and routing so every room
lives on exactly one instance. This is designed for but not implemented.

## Security checklist

- [ ] HTTPS everywhere; `COOKIE_SECURE=true`
- [ ] Unique `SESSION_SECRET`; database password changed from the example
- [ ] PostgreSQL not reachable from the internet
- [ ] `CORS_ORIGINS` lists only your web origin(s)
- [ ] `TRUST_PROXY=true` only behind exactly one trusted proxy
- [ ] Backups scheduled and a restore tested
