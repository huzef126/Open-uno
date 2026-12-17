# Card Clash — build checklist

Legend: ✅ done and verified by tests or a run · 🟡 implemented, partly verified · ⬜ not started · ⚠️ note

## Foundation
- ✅ pnpm workspace, strict TypeScript, ESLint/Prettier config, Vitest projects
- ✅ Docker Compose PostgreSQL (healthy), `.env.example` documents every variable
- ✅ Prisma schema, initial migration applied, client generation, `prisma validate`
- ✅ Development seed (`pnpm db:seed`) — demo guests for the leaderboard
- ⚠️ Git is not installed on this machine — the project is not under version control

## Game engine (`packages/game-engine`)
- ✅ Classic 108-card deck, start-card rules, draw/play, Wild Draw Four challenge, CLASH! call/catch, scoring
- ✅ No Mercy 168-card deck, stacking, 0/7, Skip Everyone, Discard All, Colour Roulette, mercy elimination
- ✅ Custom rules + rule validation
- ✅ Public / player / spectator views, event projection (privacy)
- ✅ Invariants (card conservation) checked in every simulated step; seeded simulations for every mode × 2–6 players
- 🟡 No Mercy per-type card counts from secondary sources (documented in RULES.md)

## AI (`packages/ai-engine`)
- ✅ Easy / Medium / Hard bots using only their own view; Monte Carlo for Hard
- ✅ Statistical strength tests (Medium > Easy, Hard > Medium)

## Game server (`apps/game-server`)
- ✅ Guest sessions (HMAC-hashed tokens, httpOnly cookie, optional bearer), profile update, logout
- ✅ REST: health, ready, session, profile, room preview, leaderboard, my stats; CORS + CSRF origin check; no-store
- ✅ Rooms: create/join/spectate/leave/ready/settings/bots/kick/host transfer; serial action queue per room
- ✅ Authoritative actions with Zod validation, idempotent action ids, stale-version rejection
- ✅ Private hands only to their owner (verified by scanning every payload each client received)
- ✅ Server-side turn deadlines; AI takeover after disconnect grace; control returned on reconnect
- ✅ Match finalisation once (MatchResult unique) → statistics; leaderboard anti-farming rules
- ✅ Restart recovery from snapshots (verified by stopping and restarting the server mid-match)
- ✅ Rate limits (guest creation, join-code guessing, events, quick chat cooldown); client IP from the proxy-appended `X-Forwarded-For` entry only
- ✅ Production config guards (example `SESSION_SECRET` refused; SameSite=None requires Secure)
- ✅ Production bundle (tsup) boots and reports ready
- ✅ Rematch voting: all players accept → new match; one declines → back to lobby; spectators cannot vote (integration test + e2e offer)

## Web app (`apps/web`)
- ✅ App shell, routes, per-mode themes, onboarding gate
- ✅ Cards, table, hand, overlays, animations, sound, keyboard shortcuts
- ✅ Table redesign (casual mobile style, original art): oval felt table in perspective with a wooden rim; framed avatars with name plates, card-count badges and fanned card backs; a rounded-square turn timer; a direction swirl tinted with the active colour that spins and flips on reverse; a round glossy CLASH! button (always visible, disabled until usable); an arc-fanned hand. New card art: white badge faces, pinwheel wilds, an indigo/gold lightning card back.
- ✅ Feedback round 1: you can only call CLASH! ahead (with 2 cards) when one of them can be played now (engine + 2 unit tests); other players' moves are no longer shown as on-screen text (still announced to screen readers); turn timer options 5/10/15/20/25/30/45/60 s or off; a turn banner with a countdown bar ("YOUR TURN" in pulsing gold), a "YOUR TURN!" stamp, a glow behind your hand, a pointer on the active opponent with the others faded; a spoken "Clash!" (device speech voice) when anyone calls it. Verified: 151/151 unit tests, Playwright 7/7.
- ✅ Feedback round 2 (found by playing on a phone-sized screen): the hand now always fits the screen width (was cut off, hiding playable cards); unplayable cards are lightly faded instead of grey; a hint line above the hand says what to do ("Match Blue or 8 — tap a glowing card", "No card matches — tap DRAW", "Waiting for Kodo…"); big Draw/Pass/Take buttons that glow when they are the only option; playable cards glow gold; larger corner numbers on cards; a layout for tall phones; a "How to play" (?) guide in the header. Pulses use glow, not size changes, so buttons never move under a finger. Verified: Playwright 7/7 and screenshots.
- ✅ Effects layer: discards fly in on an arc with a spin; drawn cards fly as backs to the drawing seat; action stamps (SKIP!, REVERSE!, +N, CLASH!, SWAP!, …); a colour-change ripple. Flying cards and the ripple are skipped under reduced motion. Verified by the full Playwright suite (7/7) and screenshots at all 14 sizes.
- ✅ Feedback round 3: draw cards are never stacked in Classic or No Mercy; the player hit takes the cards and loses their turn. Stacking stays available as an opt-in Custom rule, off by default. Covered by unit tests: No Mercy victim takes the cards, the simulation sees no `penalty-stacked` in No Mercy, and a Custom stacking simulation. RULES.md and the rules page are updated. A wild on the discard pile now shows its chosen colour as a thick coloured frame plus a banner naming the colour. This change came from a replay of a reported "4 on a +4": the wild player had picked red, so the red 4 was legal.
- ✅ Card redesign (original art, "hex badge" style): cream rim around a gradient body with faint diagonal stripes; a cream hexagon badge in the centre holding a huge italic number or icon in the card's colour, with a dark outline and offset shadow; white corner numbers with colour-blind shapes. Wild cards are near-black with a four-colour hexagon. The card back has a four-colour hexagon emblem with a lightning bolt and the Card Clash wordmark. Every face was rendered and checked in a screenshot; typecheck and lint passed.
- ✅ Offline mode: full match vs AI, IndexedDB save/resume after reload, local stats recorded once (unit + e2e)
- ✅ Online lobby + game: 6 browsers, join by code, ready, start, full match to the summary (e2e)
- ✅ Spectator view without hands; live "watching" count; reconnect after refresh (e2e)
- ✅ Stats, leaderboard, rules, settings
- ✅ PWA: manifest, icons, service worker, offline play with the network off (e2e), update banner deferred during matches
- ✅ Responsive table at 320/375/390/768/1024/1440/1920 px in portrait and landscape (e2e; compact layout for short landscape)
- ✅ Accessibility: axe (WCAG 2.1 A/AA) finds no serious/critical issues on 9 screens incl. the game table; keyboard play (e2e)

## QA & delivery
- ✅ Playwright e2e suite (`pnpm test:e2e`): offline, online 6-player, spectator, reconnect, responsive, axe, keyboard
- ✅ Dockerfiles (web standalone; server runner + migrator) and full compose stack: `docker compose --profile app up -d --build` → migrate exits 0, server and web healthy, guest session created against the container
- ✅ Docs: README, ARCHITECTURE, RULES, DEPLOYMENT (+ nginx example), KNOWN_LIMITATIONS
- ⬜ Real-device testing (iOS/Android, Safari, Firefox)

## Bugs found and fixed during e2e
- First service-worker install reloaded the page (wiping typed input); now reloads only after the player presses Update
- Offline match results were never recorded (IndexedDB transaction auto-committed mid-update)
- Spectator count on the table only updated on the next move
- Table overflowed at 320 px; seats clipped or overlapping on small and short screens
- Draw pile / direction indicator accessibility violations
- Web container crashed on start ("buildID is required") when no build id was passed; empty values now fall back
- `TRUST_PROXY` used the client-forgeable left-most `X-Forwarded-For` entry for rate limiting
