import type { GameEventDto, GameStateDto, PrivateHandDto } from '@card-clash/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RoomActor } from '../src/rooms/room-actor';
import {
  aid,
  attachPlayer,
  call,
  cardIdsIn,
  closeAll,
  createRoom,
  newPlayer,
  ok,
  resetDb,
  sleep,
  startServer,
  waitFor,
  type Player,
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

/** Latest private hand and public state of a player once both reflect the same server version. */
function synced(p: Player): { hand: PrivateHandDto; state: GameStateDto } | null {
  if (!p.hand || !p.state || p.hand.version !== p.state.view.version) return null;
  return { hand: p.hand, state: p.state };
}

/** Make one sensible legal move for a human test client whose turn it is. */
async function humanMove(p: Player, version?: number) {
  const { hand } = await waitFor(
    () => {
      const s = synced(p);
      return s && (version === undefined || s.hand.version === version) ? s : null;
    },
    10_000,
    `${p.name} sync`,
  );
  const l = hand.legal;
  const base = { actionId: aid(), expectedVersion: hand.version };
  if (l.chooseColor || l.chooseRouletteColor) return call(p.socket, 'game:choose-color', { ...base, color: 'red' });
  if (l.swapTargets.length) return call(p.socket, 'game:swap-hand', { ...base, target: l.swapTargets[0] });
  if (l.canChallenge) return call(p.socket, 'game:accept-penalty', base);
  if (l.playable.length) return call(p.socket, 'game:play-card', { ...base, cardIds: [l.playable[0]] });
  if (l.canAcceptPenalty) return call(p.socket, 'game:accept-penalty', base);
  if (l.canDraw) return call(p.socket, 'game:draw-card', base);
  if (l.canPass) return call(p.socket, 'game:pass', base);
  throw new Error(`${p.name} has no move`);
}

describe('a two-player online match', () => {
  let host: Player;
  let bob: Player;
  let spec: Player;
  let room: RoomActor;
  let code: string;

  const seatOf = (p: Player) => room.seatOf(p.guestId);
  const isOver = () => {
    const phase: string = room.match!.phase;
    return phase === 'ROUND_FINISHED' || phase === 'MATCH_FINISHED';
  };
  const actor = () => (room.match!.current === seatOf(host) ? host : bob);
  const other = () => (actor() === host ? bob : host);

  beforeAll(async () => {
    host = await newPlayer(t.url, 'Host');
    bob = await newPlayer(t.url, 'Bob');
    spec = await newPlayer(t.url, 'Watcher');
    const created = await createRoom(host, { maxPlayers: 2 });
    code = created.room.code;
    room = t.server.rooms.byJoinCode(code)!;
    await ok(call(bob.socket, 'room:join', { code }));
    await ok(call(spec.socket, 'room:join', { code, asSpectator: true }));
    await ok(call(bob.socket, 'room:ready', { ready: true }));
    await ok(call(host.socket, 'game:start'));
    await waitFor(() => synced(host) && synced(bob) && spec.state, 10_000, 'initial state');
  });

  /** Advance until a normal turn (a wild start card first asks for a colour). */
  async function toPlayerTurn() {
    for (let i = 0; i < 5 && room.match!.phase !== 'PLAYER_TURN'; i++) {
      await waitFor(() => synced(actor()));
      await humanMove(actor(), room.match!.version);
    }
    await waitFor(() => synced(host) && synced(bob));
    expect(room.match!.phase).toBe('PLAYER_TURN');
  }

  afterAll(() => closeAll(host, bob, spec));

  it('deals private hands that nobody else ever receives', () => {
    const hostIds = host.hand!.hand.map((c) => c.id);
    const bobIds = bob.hand!.hand.map((c) => c.id);
    // 7 each, plus 2 when the start card was a Draw Two.
    const serverCounts = room.match!.players.map((p) => p.hand.length);
    expect(hostIds).toHaveLength(serverCounts[seatOf(host)]!);
    expect(bobIds).toHaveLength(serverCounts[seatOf(bob)]!);
    expect(Math.min(...serverCounts)).toBe(7);
    expect(new Set([...hostIds, ...bobIds]).size).toBe(hostIds.length + bobIds.length);

    const seenByHost = cardIdsIn(host.log.map((e) => e.payload));
    const seenByBob = cardIdsIn(bob.log.map((e) => e.payload));
    const seenBySpec = cardIdsIn(spec.log.map((e) => e.payload));
    for (const id of bobIds) expect(seenByHost.has(id)).toBe(false);
    for (const id of hostIds) expect(seenByBob.has(id)).toBe(false);
    for (const id of [...hostIds, ...bobIds]) expect(seenBySpec.has(id)).toBe(false);
    // Raw text search as a second line of defence (catches ids in unexpected shapes).
    const hostText = JSON.stringify(host.log);
    for (const id of bobIds) expect(hostText.includes(`"${id}"`)).toBe(false);
    expect(spec.log.some((e) => e.ev === 'game:private-hand')).toBe(false);
    // The public state carries counts only.
    expect(spec.state!.view.players.map((p) => p.cardCount)).toEqual(serverCounts);
    expect(JSON.stringify(spec.state)).not.toContain('"hand"');
  });

  it('rejects out-of-turn moves, foreign cards, spectator actions and malformed input', async () => {
    await toPlayerTurn();
    const a = actor();
    const o = other();
    const v = room.match!.version;
    const notTurn = await call(o.socket, 'game:draw-card', { actionId: aid(), expectedVersion: v });
    expect(notTurn).toMatchObject({ ok: false, error: { code: 'ILLEGAL_MOVE', detail: 'NOT_YOUR_TURN' } });

    const stolen = o.hand!.hand[0]!.id;
    const foreign = await call(a.socket, 'game:play-card', { actionId: aid(), expectedVersion: v, cardIds: [stolen] });
    expect(foreign).toMatchObject({ ok: false, error: { code: 'ILLEGAL_MOVE', detail: 'CARD_NOT_IN_HAND' } });

    const fromSpectator = await call(spec.socket, 'game:draw-card', { actionId: aid() });
    expect(fromSpectator).toMatchObject({ ok: false, error: { code: 'NOT_A_PLAYER' } });

    const malformed = await call(a.socket, 'game:play-card', { actionId: aid(), cardIds: [] });
    expect(malformed).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    const noId = await call(a.socket, 'game:draw-card', {});
    expect(noId).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(room.match!.version).toBe(v);
  });

  it('applies a duplicated action once and rejects stale versions', async () => {
    await toPlayerTurn();
    const a = actor();
    const v = room.match!.version;
    const draw = { actionId: aid(), expectedVersion: v };
    const [r1, r2] = await Promise.all([call(a.socket, 'game:draw-card', draw), call(a.socket, 'game:draw-card', draw)]);
    expect(r1.ok && r2.ok).toBe(true);
    expect(room.match!.version).toBe(v + 1);
    const stale = await call(a.socket, 'game:draw-card', { actionId: aid(), expectedVersion: v });
    expect(stale).toMatchObject({ ok: false, error: { code: 'STALE_VERSION' } });
    // Finish the turn if the drawn card is playable (an unplayable draw ends the turn by itself).
    if (room.match!.phase === 'AFTER_DRAW') expect((await humanMove(a, v + 1)).ok).toBe(true);
  });

  it('redacts drawn cards for opponents and spectators', async () => {
    // Play a few more turns so both players draw.
    for (let i = 0; i < 6 && room.match!.phase !== 'ROUND_FINISHED' && room.match!.phase !== 'MATCH_FINISHED'; i++) {
      await waitFor(() => synced(host) && synced(bob) && synced(actor()));
      const res = await humanMove(actor(), room.match!.version);
      if (!res.ok && res.error.code !== 'STALE_VERSION') throw new Error(res.error.message);
    }
    const draws = (p: Player) =>
      p.log.filter((e) => e.ev === 'game:cards-drawn').map((e) => e.payload as Extract<GameEventDto, { type: 'cards-drawn' }>);
    const hostSeat = seatOf(host);
    expect(draws(host).length + draws(bob).length).toBeGreaterThan(0);
    for (const d of draws(host)) {
      if (d.seat === hostSeat) expect(d.cards).toHaveLength(d.count);
      else expect(d.cards).toEqual([]);
    }
    for (const d of draws(spec)) expect(d.cards).toEqual([]);
  });

  it('enforces turn deadlines on the server', async () => {
    if (room.match!.phase === 'ROUND_FINISHED' || room.match!.phase === 'MATCH_FINISHED') return;
    const before = room.match!.version;
    await room.enqueue(() => {
      room.match = { ...room.match!, deadline: Date.now() + 100 };
      room.schedule();
    });
    await waitFor(() => room.match!.version > before, 5000, 'timeout to fire');
    await waitFor(() =>
      host.log.some((e) => e.ev === 'game:effect' && (e.payload as GameEventDto).type === 'timeout'),
    );
  });

  it('hands a disconnected player to the AI and returns control on reconnect', async () => {
    if (room.match!.phase === 'ROUND_FINISHED' || room.match!.phase === 'MATCH_FINISHED') return;
    const bobSeat = seatOf(bob);
    bob.socket.disconnect();
    await waitFor(() => host.log.some((e) => e.ev === 'game:player-disconnected'), 5000, 'disconnect notice');
    await waitFor(() => room.seats[bobSeat]?.aiControlled, 5000, 'AI takeover');
    // The AI now plays Bob's turns; keep playing the host's turns until the AI has acted.
    const mark = host.log.length;
    const aiActed = () =>
      host.log
        .slice(mark)
        .some(
          (e) =>
            (e.ev === 'game:card-played' || e.ev === 'game:cards-drawn') &&
            (e.payload as { seat: number }).seat === bobSeat,
        );
    for (let i = 0; i < 10 && !aiActed() && !isOver(); i++) {
      if (room.match!.current === seatOf(host)) await humanMove(host, room.match!.version).catch(() => undefined);
      await sleep(100);
    }
    expect(aiActed() || isOver()).toBe(true);

    const again = await attachPlayer(t.url, 'Bob', bob.token, bob.guestId);
    const joined = await ok(call<{ me: { seat: number } }>(again.socket, 'game:reconnect', { code }));
    expect(joined.me.seat).toBe(bobSeat);
    await waitFor(() => again.hand && again.state, 5000, 'state after reconnect');
    expect(room.seats[bobSeat]!.aiControlled).toBe(false);
    const serverHand = room.match!.players[bobSeat]!.hand.map((c) => c.id).sort();
    expect(again.hand!.hand.map((c) => c.id).sort()).toEqual(serverHand);
    bob = again;
  });
});

describe('rematch voting', () => {
  it('starts a fresh match when every player accepts, and returns to the lobby when one declines', async () => {
    const a = await newPlayer(t.url, 'Rema');
    const b = await newPlayer(t.url, 'Tchy');
    const spec = await newPlayer(t.url, 'Peek');
    const { room: dto } = await createRoom(a, { maxPlayers: 2, mode: 'custom', rules: { startingHandSize: 3 } });
    const room = t.server.rooms.byJoinCode(dto.code)!;
    await ok(call(b.socket, 'room:join', { code: dto.code }));
    await ok(call(spec.socket, 'room:join', { code: dto.code, asSpectator: true }));
    await ok(call(b.socket, 'room:ready', { ready: true }));

    const playOut = async () => {
      const deadline = Date.now() + 40_000;
      while (room.status !== 'finished') {
        if (Date.now() > deadline) throw new Error('match did not finish');
        const m = room.match!;
        if (m.phase === 'ROUND_FINISHED') {
          await sleep(20);
          continue;
        }
        const p = room.seatOf(a.guestId) === m.current ? a : b;
        await humanMove(p, m.version).catch(() => undefined);
      }
    };

    await ok(call(a.socket, 'game:start'));
    const first = room.match!.matchId;
    await playOut();
    expect(room.rematch).not.toBeNull();

    // Spectators cannot vote; one yes is not enough.
    expect((await call(spec.socket, 'rematch:vote', { accept: true })).ok).toBe(false);
    await ok(call(a.socket, 'rematch:vote', { accept: true }));
    expect(room.status).toBe('finished');
    await ok(call(b.socket, 'rematch:vote', { accept: true }));
    await waitFor(() => room.status === 'playing' && room.match?.matchId !== first, 10_000, 'rematch start');
    const second = room.match!.matchId;
    expect(second).not.toBe(first);
    expect(room.seatOf(a.guestId)).toBeGreaterThanOrEqual(0);
    expect(room.seatOf(b.guestId)).toBeGreaterThanOrEqual(0);

    await playOut();
    await ok(call(b.socket, 'rematch:vote', { accept: false }));
    await waitFor(() => room.status === 'waiting', 10_000, 'back to lobby');
    expect(room.match).toBeNull();
    const votes = await t.server.store.db.rematchVote.findMany({ where: { matchId: first } });
    expect(votes.map((v) => v.accept).sort()).toEqual([true, true]);
    closeAll(a, b, spec);
  }, 120_000);
});

describe('a full match with AI takeover', () => {
  it('finishes, records the result once and updates statistics', async () => {
    const a = await newPlayer(t.url, 'Alpha');
    const b = await newPlayer(t.url, 'Beta');
    const { room: dto } = await createRoom(a, { bots: 1, maxPlayers: 3, aiDifficulty: 'medium' });
    const room = t.server.rooms.byJoinCode(dto.code)!;
    await ok(call(b.socket, 'room:join', { code: dto.code }));
    await ok(call(b.socket, 'room:ready', { ready: true }));
    await ok(call(a.socket, 'game:start'));
    const matchId = room.match!.matchId;
    // Both humans drop: after the grace period the AI finishes the match for them.
    closeAll(a, b);
    await waitFor(() => room.status === 'finished', 50_000, 'match to finish');

    const store = t.server.store;
    const results = await store.db.matchResult.findMany({ where: { matchId } });
    expect(results).toHaveLength(1);
    const match = await store.db.match.findUniqueOrThrow({ where: { id: matchId } });
    expect(match.status).toBe('FINISHED');
    expect(match.leaderboardEligible).toBe(false); // < 45 s, so it does not count for the leaderboard
    const statsA = await store.db.playerStatistics.findUniqueOrThrow({
      where: { guestId_scope: { guestId: a.guestId, scope: 'ALL' } },
    });
    expect(statsA.matchesPlayed).toBe(1);
    const events = await store.db.gameEvent.count({ where: { matchId } });
    expect(events).toBeGreaterThan(5);

    // Finalisation is idempotent.
    const state = (await store.latestSnapshot(matchId))!;
    expect(state.phase).toBe('MATCH_FINISHED');
    expect(await store.finalizeMatch(state, [0, 1, 2])).toBe(false);
    const again = await store.db.playerStatistics.findUniqueOrThrow({
      where: { guestId_scope: { guestId: a.guestId, scope: 'ALL' } },
    });
    expect(again.matchesPlayed).toBe(1);
  });
});
