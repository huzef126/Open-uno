# Known limitations

An honest list of what is missing, unverified or deliberately out of scope. See
[CHECKLIST.md](CHECKLIST.md) for what *is* verified and how.

## Not verified

- **Real devices.** Layouts are tested in desktop Chromium at 320, 375, 390, 768, 1024, 1440 and 1920 px
  wide, in portrait and landscape. Safari, Firefox, iOS (including Add to Home Screen) and Android
  hardware have not been tested. iOS Safari's PWA support (no install prompt, storage eviction after
  periods of non-use) is a known platform constraint.
- **No Mercy card counts.** The per-type counts of the 168-card deck come from secondary sources that
  agree with each other, not from a clean copy of the printed instruction sheet (see RULES.md).
- **Load.** No load or soak testing has been done. A single server process is expected to handle many
  concurrent rooms, but no figure has been measured.
- **Hosted deployment.** The container stack was verified locally with Docker Desktop. No real hosting
  provider, TLS proxy or domain setup has been exercised; `docs/deploy/nginx.conf` is an untested example.

## Design limits

- **Single game-server instance.** Rooms live in memory in one process. Horizontal scaling needs a
  Socket.IO adapter, sticky sessions and room routing (not implemented).
- **Offline resume and bot memory.** Offline games resume from IndexedDB, but bots' memory of played
  cards is not saved, so Hard bots play slightly weaker right after a reload.
- **Offline navigation.** Offline, the service worker serves cached pages. A client-side navigation to a
  page that was never visited online falls back to a full page load of the cached shell (or the `/offline`
  page for online-only screens).
- **Guest identities live in one browser.** Clearing site data, or switching browser/device, starts a new
  guest with new statistics. There is no account linking or recovery by design (no email collected).
- **Turn timer granularity.** Deadlines are enforced server-side; the on-screen countdown is corrected for
  clock offset but can drift by a few hundred milliseconds on slow connections.
- **Rules assumptions.** Where the official rules are silent, the engine follows documented choices (see
  the Assumptions section of RULES.md). The stalemate guard is a house fallback, not an official rule.
- **Statistics anti-farming** limits are simple (minimum human players; capped repeated pairings in a
  rolling window). Determined abuse with many browsers is not prevented.

## Environment notes from this build

- Git was not available on the build machine, so the project was not under version control during
  development. Initialise a repository before further work.
- Playwright runs against `next start`, which prints a warning with `output: 'standalone'`. Production
  containers use the standalone server; the warning does not affect the tests.
