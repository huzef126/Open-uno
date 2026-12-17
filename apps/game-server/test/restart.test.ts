import type { RoomJoinedDto } from '@card-clash/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  aid,
  attachPlayer,
  call,
  closeAll,
  createRoom,
  newPlayer,
  ok,
  resetDb,
  startServer,
  waitFor,
  type TestServer,
} from './helpers';

let first: TestServer | null = null;
let second: TestServer | null = null;

beforeAll(async () => {
  await resetDb();
});
afterAll(async () => {
  await first?.stop().catch(() => undefined);
  await second?.stop();
});

describe('restart recovery', () => {
  it('restores an in-progress match from the database after a server restart', async () => {
    // A long grace period so nobody is handed to the AI while the server is down.
    const env = { DISCONNECT_GRACE_SECONDS: '60' };
    first = await startServer(env);
    const host = await newPlayer(first.url, 'Host');
    const bob = await newPlayer(first.url, 'Bob');
    const { room } = await createRoom(host, { maxPlayers: 2 });
    await ok(call(bob.socket, 'room:join', { code: room.code }));
    await ok(call(bob.socket, 'room:ready', { ready: true }));
    await ok(call(host.socket, 'game:start'));
    await waitFor(() => host.hand && bob.hand && host.state, 10_000, 'deal');
    const before = first.server.rooms.byJoinCode(room.code)!.match!;
    const version = before.version;
    const bobSeat = first.server.rooms.byJoinCode(room.code)!.seatOf(bob.guestId);
    const bobHand = before.players[bobSeat]!.hand.map((c) => c.id).sort();

    await first.stop();
    first = null;
    closeAll(host, bob);

    second = await startServer(env);
    const restored = second.server.rooms.byJoinCode(room.code);
    expect(restored).toBeDefined();
    expect(restored!.status).toBe('playing');
    expect(restored!.match!.version).toBe(version);

    const bob2 = await attachPlayer(second.url, 'Bob', bob.token, bob.guestId);
    const host2 = await attachPlayer(second.url, 'Host', host.token, host.guestId);
    const joined = await ok(call<RoomJoinedDto>(bob2.socket, 'game:reconnect', { code: room.code }));
    await ok(call(host2.socket, 'game:reconnect', { code: room.code }));
    expect(joined.me.seat).toBe(bobSeat);
    await waitFor(() => bob2.hand, 5000, 'hand after restart');
    expect(bob2.hand!.hand.map((c) => c.id).sort()).toEqual(bobHand);
    expect(bob2.hand!.version).toBe(version);

    // Play continues where it left off.
    const current = restored!.match!.current === bobSeat ? bob2 : host2;
    await waitFor(() => current.hand && current.state, 5000);
    const res =
      restored!.match!.phase === 'AWAITING_COLOR'
        ? await call(current.socket, 'game:choose-color', { actionId: aid(), expectedVersion: version, color: 'blue' })
        : await call(current.socket, 'game:draw-card', { actionId: aid(), expectedVersion: version });
    expect(res.ok).toBe(true);
    expect(restored!.match!.version).toBe(version + 1);
    closeAll(bob2, host2);
  });
});
