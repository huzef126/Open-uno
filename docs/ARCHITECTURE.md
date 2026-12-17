# Architecture

## Overview

```
 Browser (apps/web, Next.js PWA)                         Game server (apps/game-server)
 ┌──────────────────────────────┐   HTTPS (REST)        ┌─────────────────────────────────┐
 │ Pages (App Router)           │ ───────────────────▶  │ HTTP routes: session, profile,  │
 │ GameTable UI ◀─ GameController│                       │ room preview, leaderboard, stats│
 │   ├ OnlineController ─────────┼── Socket.IO ────────▶ │ Socket handlers ─▶ RoomManager  │
 │   └ OfflineController         │                       │            └▶ RoomActor (1/room)│
 │       ├ game-engine (local)   │                       │                 ├ game-engine   │
 │       ├ ai-engine bots        │                       │                 ├ ai-engine     │
 │       └ IndexedDB saves       │                       │                 └ Store (Prisma)│
 │ Service worker (offline shell)│                       └───────────────┬─────────────────┘
 └──────────────────────────────┘                                        │
                                                                PostgreSQL (packages/database)
```

The **same rules engine** (`packages/game-engine`) runs on the server for online matches and in the browser
for offline matches. The UI talks to a `GameController` interface and does not know which one it has.

## Packages

| Package | Responsibility | Depends on |
|---|---|---|
| `game-config` | Card model, deck builders, rule presets and validation, labels | zod |
| `game-engine` | Pure reducer `applyAction(state, action, {rng, now}) → {state, events}`; legal-move summary; public/player views; event projection; timeout policy; invariants | game-config |
| `ai-engine` | `BotBrain` per seat: observes projected events, decides from its own `PlayerView` only | game-engine |
| `shared-types` | Zod schemas for every client→server payload, DTOs, typed socket event maps | game-config, game-engine (types) |
| `database` | Prisma schema, migrations, seed, `createPrismaClient` (pg adapter) | prisma |

Workspace packages export TypeScript source. The server is bundled with tsup; the web app transpiles them.

## Game engine

- **Deterministic and pure.** All randomness comes from an injected `Rng` (`cryptoRng` online,
  `seededRng` in tests). The input state is never mutated; illegal actions throw `EngineError(code)`.
- **Phases:** `PLAYER_TURN`, `AFTER_DRAW`, `DRAW_PENALTY`, `AWAITING_COLOR`, `AWAITING_SWAP`,
  `AWAITING_CHALLENGE`, `AWAITING_ROULETTE`, `ROUND_FINISHED`, `MATCH_FINISHED`.
- **Legal summary** (`LegalSummary`) is the single source for UI highlighting, bot decisions and
  validation.
- **Views:** `toPublicView` (counts only), `toPlayerView(seat)` (adds that seat's hand and legal moves).
  `projectEvent(event, seat | null)` redacts drawn cards for everyone but the drawer and delivers a
  challenge's revealed hand only to the challenger.
- **Invariant:** total cards = deck size in every state (checked in every simulated step of every test).
- **Timeouts:** `autoResolveSeat` makes a safe legal move once a deadline passes (see RULES.md).

## Game server

- **HTTP** (`http/routes.ts`): `/health`, `/ready` (DB ping), `/api/session` (GET/POST/DELETE),
  `/api/profile`, `/api/rooms/:code` (preview), `/api/leaderboard`, `/api/stats/me`. JSON only, 4 KiB body
  limit, `Cache-Control: no-store` except the leaderboard (`public, max-age=15`).
- **Sessions** (`sessions/session-service.ts`): a random 32-byte token; the database stores only
  HMAC-SHA256(token, `SESSION_SECRET`). Sent as an httpOnly SameSite cookie, or (with `SESSION_BEARER`)
  also returned for cross-site deployments. Display names and socket ids are never used for auth.
- **Socket.IO** (`socket/handlers.ts`): handshake middleware checks the Origin and authenticates the
  session. Every event is rate-limited, Zod-validated and acknowledged with `{ok, data}` or
  `{ok:false, error}`.
- **Rooms** (`rooms/room-actor.ts`): one `RoomActor` per room with a serial promise queue, so actions
  for a room never interleave. The actor owns seats, spectators, the match state, bot brains, turn
  timers, the disconnect grace timer (then AI takeover), rematch voting, chat cooldowns and persistence.
- **Actions** carry an `actionId` (deduplicated per guest) and `expectedVersion` (stale moves are
  rejected). The seat always comes from the server's session, never from the payload.
- **Broadcasts:** public state to the room channel; each player's hand to that player's private channel;
  redacted events to everyone else.
- **Persistence** (`persistence/store.ts`): rooms, matches, every event, periodic snapshots and round
  results. Match finalisation runs once (unique `MatchResult` per match, in a transaction) and updates
  statistics and the leaderboard (eligible only with 2+ humans; repeated pairings are capped).
- **Restart recovery:** on boot, open rooms are rebuilt from their latest snapshot; seated humans get a
  reconnect grace period before AI takeover.
- **Rate limits:** session creation, room creation and joins (per IP and per guest, to stop code
  guessing), socket events, chat and reactions. `RATE_LIMIT_SCALE` scales them all.

## Web app

- **Routes:** `/`, `/onboarding`, `/play/offline`, `/play/offline/[id]`, `/online/create`, `/online/join`,
  `/room/[code]`, `/leaderboard`, `/stats`, `/rules`, `/settings`, `/offline`.
- **State:** zustand for the local profile and settings (localStorage); controllers for game state.
- **OfflineController:** engine + bots in the page, persisted to IndexedDB after every change; results
  recorded to local stats exactly once.
- **OnlineController:** renders `game:state` + `game:private-hand`, sends intents with action ids and
  the expected version, never computes outcomes itself.
- **UI:** original SVG cards with colour-blind glyphs, responsive seat layouts (including a compact layout
  for short landscape phones), Motion animations that respect reduced motion, Howler sounds generated by
  `scripts/gen-sfx.mjs`, keyboard shortcuts (D draw, P pass, A accept, C CLASH!, Esc).
- **PWA:** hand-written service worker (`public/sw.js`). Precaches the app shell and all hashed assets
  listed in `precache-manifest.json`; navigations are network-first with cached fallbacks; `/api`,
  Socket.IO and cross-origin requests are never cached. Updates wait in the background and are offered
  only when no match is in progress.

## Privacy and security summary

- Hidden hands are never sent to another client. This is tested both at the engine level and by scanning
  every payload received by every client in server integration tests and in the 6-browser e2e test.
- Client input is never trusted for seat, card ownership, penalties, scores or results.
- Origins are allow-listed for HTTP (CSRF check on non-GET) and Socket.IO.
- No free-text chat: quick-chat and reaction ids only.
- Secrets stay server-side; only `NEXT_PUBLIC_GAME_SERVER_URL` and the build id reach the client.

## Scaling

One game-server process holds its rooms in memory. Running several instances needs sticky sessions plus a
Socket.IO adapter (e.g. Redis) and room ownership routing; this is not implemented (see
KNOWN_LIMITATIONS.md).
