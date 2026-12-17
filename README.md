# Card Clash

An original multiplayer shedding card game for 2–6 players, inspired by classic shedding card games and
their "no mercy" variants. Play private online rooms with friends, or offline against Easy, Medium or Hard
AI opponents, from an installable web app (PWA).

- **Modes:** Classic (108 cards), No Mercy (168 cards, mercy elimination, 0/7 swaps, Colour
  Roulette) and Custom (house rules). Rules and the sources behind them: [docs/RULES.md](docs/RULES.md).
- **Online:** private rooms with a 6-character code, ready-up lobby, AI seats, spectators, reconnection
  with AI takeover, rematch voting, quick chat and reactions (no free text), server-side turn timers.
- **Offline:** the same rules engine runs in the browser; games are saved to IndexedDB and resume after a
  reload or without a network.
- **Guest identities only:** no accounts, no email, no payments, no ads, no XP or rewards.

The server is authoritative: hands are only ever sent to their owner, and scores, card ownership,
penalties and results are decided on the server.

## Repository layout

```
apps/web               Next.js App Router client (PWA)
apps/game-server       Node HTTP + Socket.IO authoritative server
packages/game-engine   Pure, deterministic rules engine (shared by server and offline play)
packages/ai-engine     Easy / Medium / Hard bots (see only their own view)
packages/game-config   Decks, rule presets, rule validation, labels
packages/shared-types  Zod schemas and the typed socket protocol
packages/database      Prisma schema, migrations, seed, client
tests/e2e              Playwright end-to-end tests
docs/                  Architecture, rules, deployment, limitations, checklist
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requirements

- Node.js 22.12 or newer (developed on Node 26)
- pnpm 12 (`npm install -g pnpm@12.29.0`)
- Docker (for PostgreSQL in development, and for the container stack)

## Getting started

```bash
pnpm install
cp .env.example .env          # then set SESSION_SECRET: openssl rand -hex 32
pnpm db:up                    # PostgreSQL in Docker
pnpm db:generate && pnpm db:deploy
pnpm db:seed                  # optional: demo guests for the leaderboard
pnpm dev                      # web on http://localhost:3000, game server on http://localhost:4000
```

Offline play works without the game server. Online play needs both.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Web and game server in watch mode |
| `pnpm build` | Generate Prisma client, build server bundle and web app |
| `pnpm typecheck` | TypeScript across all packages |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest: engine, AI, config, shared types, web, and server integration tests (needs PostgreSQL) |
| `pnpm test:e2e` | Playwright: builds the web app and starts both servers on ports 3100/4100 with a separate `<db>_e2e` database |
| `pnpm db:migrate` / `db:deploy` / `db:seed` | Prisma migrate (dev), migrate deploy, seed |
| `pnpm assets` | Regenerate the original sound effects and icons |

First run of the e2e tests: `pnpm exec playwright install chromium`.

## Running with Docker

```bash
cp .env.example .env     # set SESSION_SECRET (and CORS_ORIGINS / NEXT_PUBLIC_GAME_SERVER_URL for real hosts)
docker compose --profile app up -d --build
```

This starts PostgreSQL, runs migrations once, then the game server (port 4000) and web app (port 3000).
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for HTTPS, reverse proxy, backups and hosting options.

### Testing from phones on the same Wi-Fi

Keep `NEXT_PUBLIC_GAME_SERVER_URL=http://localhost:4000`. When a page is opened from another host, the
web app swaps `localhost` for that host, so a phone at `http://<pc-ip>:3000` talks to `http://<pc-ip>:4000`.
Add the LAN origin to the server's allow-list, e.g. `CORS_ORIGINS=http://localhost:3000,http://192.168.1.50:3000`,
then `docker compose --profile app up -d --build`. Windows must allow inbound connections on ports 3000 and 4000.
Over plain `http://` on an IP the browser disables the service worker, so installing and offline play are
unavailable there; online play works.

## Documentation

- [docs/RULES.md](docs/RULES.md) — rules per mode, sources, and documented assumptions
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — how the pieces fit, protocol, privacy and security
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — configuration, containers, proxy, backups
- [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) — what is not done or not verified
- [docs/CHECKLIST.md](docs/CHECKLIST.md) — feature checklist with verification status

## Trademarks

Card Clash is an independent project. It is not affiliated with, endorsed by or derived from any
commercial card game; all card art, sounds and names are original.
