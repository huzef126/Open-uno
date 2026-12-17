import type { LeaderboardDto, RoomDto, RoomJoinedDto, SessionDto } from '@card-clash/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ORIGIN,
  attachPlayer,
  call,
  closeAll,
  connect,
  createRoom,
  createSession,
  newPlayer,
  ok,
  resetDb,
  startServer,
  waitFor,
  type TestServer,
} from './helpers';

let t: TestServer;

beforeAll(async () => {
  await resetDb();
  t = await startServer();
});
afterAll(async () => {
  await t?.stop();
});

describe('HTTP API', () => {
  it('serves health and readiness', async () => {
    expect((await fetch(`${t.url}/health`)).status).toBe(200);
    const ready = await (await fetch(`${t.url}/ready`)).json();
    expect(ready).toMatchObject({ status: 'ready', db: true });
  });

  it('creates a guest session with an httpOnly cookie and never caches it', async () => {
    const res = await fetch(`${t.url}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ displayName: '  Ada  ', avatar: 'owl', color: 'violet' }),
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('set-cookie')).toMatch(/cc_session=.+HttpOnly/);
    const body = (await res.json()) as SessionDto;
    expect(body.profile.displayName).toBe('Ada');

    const me = await fetch(`${t.url}/api/session`, { headers: { Authorization: `Bearer ${body.token}` } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as SessionDto).profile.guestId).toBe(body.profile.guestId);
  });

  it('validates profiles and rejects foreign origins on writes', async () => {
    const bad = await fetch(`${t.url}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      body: JSON.stringify({ displayName: '<script>', avatar: 'owl', color: 'violet' }),
    });
    expect(bad.status).toBe(400);
    const evil = await fetch(`${t.url}/api/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ displayName: 'Eve', avatar: 'owl', color: 'violet' }),
    });
    expect(evil.status).toBe(403);
  });

  it('requires a session for personal stats and revokes on logout', async () => {
    expect((await fetch(`${t.url}/api/stats/me`)).status).toBe(401);
    const s = await createSession(t.url, 'Logout');
    const auth = { Authorization: `Bearer ${s.token}`, Origin: ORIGIN };
    expect((await fetch(`${t.url}/api/stats/me`, { headers: auth })).status).toBe(200);
    expect((await fetch(`${t.url}/api/session`, { method: 'DELETE', headers: auth })).status).toBe(200);
    expect((await fetch(`${t.url}/api/stats/me`, { headers: auth })).status).toBe(401);
  });

  it('serves the leaderboard publicly', async () => {
    const res = await fetch(`${t.url}/api/leaderboard?period=weekly&scope=classic`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as LeaderboardDto).rows).toEqual([]);
  });
});

describe('production rate limits', () => {
  it('throttles guest creation and code guessing per IP', async () => {
    const strict = await startServer({}, 1);
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) {
        const res = await fetch(`${strict.url}/api/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
          body: JSON.stringify({ displayName: `Bot ${i}`, avatar: 'fox', color: 'sky' }),
        });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
      expect(statuses.slice(5)).toEqual([429, 429]);

      const sess = await createSession(t.url, 'Guesser'); // from the lenient server's DB-backed identity
      const guesser = await attachPlayer(strict.url, 'Guesser', sess.token!, sess.profile.guestId);
      const codes: string[] = [];
      for (let i = 0; i < 10; i++) {
        const r = await call(guesser.socket, 'room:join', { code: 'ABCDE' + 'FGHJKMNPQR'[i] });
        codes.push(r.ok ? 'ok' : r.error.code);
      }
      expect(codes.slice(0, 8).every((c) => c === 'NOT_FOUND')).toBe(true);
      expect(codes.slice(8)).toEqual(['RATE_LIMITED', 'RATE_LIMITED']);
      closeAll(guesser);
    } finally {
      await strict.stop();
    }
  });
});

describe('socket authentication', () => {
  it('rejects sockets without a valid session', async () => {
    const s = connect(t.url, 'x'.repeat(43));
    const err = await new Promise<Error>((resolve) => s.once('connect_error', resolve));
    expect(err.message).toBe('UNAUTHORIZED');
    s.disconnect();
  });

  it('rejects sockets from a foreign origin', async () => {
    const sess = await createSession(t.url, 'Mallory');
    const s = connect(t.url, sess.token!, { origin: 'https://evil.example' });
    const err = await new Promise<Error>((resolve) => s.once('connect_error', resolve));
    expect(err).toBeTruthy();
    s.disconnect();
  });
});

describe('room lobby', () => {
  it('creates a room, previews it, joins players and spectators', async () => {
    const host = await newPlayer(t.url, 'Host');
    const bob = await newPlayer(t.url, 'Bob');
    const sam = await newPlayer(t.url, 'Sam');
    const created = await createRoom(host, { bots: 1 });
    expect(created.room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(created.me.seat).toBe(0);
    expect(created.room.seats.filter(Boolean)).toHaveLength(2);

    const preview: unknown = await (await fetch(`${t.url}/api/rooms/${created.room.code}`)).json();
    expect(preview).toMatchObject({ code: created.room.code, players: 2, maxPlayers: 4, hostName: 'Host' });
    expect((await fetch(`${t.url}/api/rooms/ZZZZZZ`)).status).toBe(404);

    const joined = await ok(call<RoomJoinedDto>(bob.socket, 'room:join', { code: created.room.code.toLowerCase() }));
    expect(joined.me.seat).toBe(2);
    const watching = await ok(
      call<RoomJoinedDto>(sam.socket, 'room:join', { code: created.room.code, asSpectator: true }),
    );
    expect(watching.me).toMatchObject({ seat: null, spectator: true });

    await waitFor(() => host.log.some((e) => e.ev === 'room:updated' && (e.payload as RoomDto).spectatorCount === 1));
    closeAll(host, bob, sam);
  });

  it('enforces host-only actions, readiness and validation', async () => {
    const host = await newPlayer(t.url, 'Hosty');
    const guest = await newPlayer(t.url, 'Guesty');
    const { room } = await createRoom(host);
    await ok(call(guest.socket, 'room:join', { code: room.code }));

    const notHost = await call(guest.socket, 'room:update-settings', { mode: 'no_mercy' });
    expect(notHost).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    const invalid = await call(host.socket, 'room:update-settings', { maxPlayers: 9 });
    expect(invalid).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });

    const early = await call(host.socket, 'game:start');
    expect(early).toMatchObject({ ok: false, error: { code: 'NOT_READY' } });

    await ok(call(host.socket, 'room:update-settings', { mode: 'no_mercy' }));
    await ok(call(guest.socket, 'room:ready', { ready: true }));
    await ok(call(host.socket, 'room:add-bot', { difficulty: 'hard' }));
    const state = await waitFor(() => {
      const last = [...host.log].reverse().find((e) => e.ev === 'room:updated')?.payload as RoomDto | undefined;
      return last && last.seats.filter(Boolean).length === 3 ? last : null;
    });
    expect(state.settings.mode).toBe('no_mercy');
    expect(state.rules.mercyElimination).toBe(true);
    closeAll(host, guest);
  });

  it('rejects unknown codes, full rooms and kicked players', async () => {
    const host = await newPlayer(t.url, 'Full');
    const a = await newPlayer(t.url, 'Aa');
    const b = await newPlayer(t.url, 'Bb');
    const { room } = await createRoom(host, { maxPlayers: 2 });

    expect(await call(a.socket, 'room:join', { code: 'QQQQQQ' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await call(a.socket, 'room:join', { code: 'bad' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    await ok(call(a.socket, 'room:join', { code: room.code }));
    expect(await call(b.socket, 'room:join', { code: room.code })).toMatchObject({ ok: false, error: { code: 'ROOM_FULL' } });

    await ok(call(host.socket, 'room:kick-player', { guestId: a.guestId }));
    await waitFor(() => a.log.some((e) => e.ev === 'room:closed' && (e.payload as { reason: string }).reason === 'kicked'));
    await ok(call(b.socket, 'room:join', { code: room.code }));
    closeAll(host, a, b);
  });

  it('only allows predefined quick chat with a cooldown', async () => {
    const host = await newPlayer(t.url, 'Chatty');
    const other = await newPlayer(t.url, 'Listener');
    const { room } = await createRoom(host);
    await ok(call(other.socket, 'room:join', { code: room.code }));
    await ok(call(host.socket, 'chat:quick-message', { id: 'good_luck' }));
    await waitFor(() => other.log.find((e) => e.ev === 'chat:message'));
    expect(await call(host.socket, 'chat:quick-message', { id: 'nice_move' })).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    expect(await call(other.socket, 'chat:quick-message', { id: 'hello <b>world</b>' })).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION' },
    });
    closeAll(host, other);
  });

  it('frees a lobby seat after the disconnect grace period and transfers host', async () => {
    const host = await newPlayer(t.url, 'Leaver');
    const stay = await newPlayer(t.url, 'Stayer');
    const { room } = await createRoom(host);
    await ok(call(stay.socket, 'room:join', { code: room.code }));
    host.socket.disconnect();
    const changed = await waitFor(
      () => stay.log.find((e) => e.ev === 'room:host-changed')?.payload as { hostId: string } | undefined,
      5000,
      'host change',
    );
    expect(changed.hostId).toBe(stay.guestId);
    closeAll(stay);
  });
});
