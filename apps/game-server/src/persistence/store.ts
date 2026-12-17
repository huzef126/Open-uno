import type { GameMode as EngineMode, MatchFormat as EngineFormat, RuleSet } from '@card-clash/game-config';
import {
  type GameMode,
  type LeaderboardPeriod,
  type MatchFormat,
  type Prisma,
  type PrismaClient,
  type StatScope,
} from '@card-clash/database';
import type { GameState } from '@card-clash/game-engine';
import type { LeaderboardDto, LeaderboardQuery, MyStatsDto, ProfileDto, StatsDto } from '@card-clash/shared-types';

export const toDbMode = (m: EngineMode): GameMode =>
  m === 'classic' ? 'CLASSIC' : m === 'no_mercy' ? 'NO_MERCY' : 'CUSTOM';
export const fromDbMode = (m: GameMode): EngineMode =>
  m === 'CLASSIC' ? 'classic' : m === 'NO_MERCY' ? 'no_mercy' : 'custom';
export const toDbFormat = (f: EngineFormat): MatchFormat =>
  f === 'single' ? 'SINGLE' : f === 'first_to_2' ? 'FIRST_TO_2' : f === 'first_to_3' ? 'FIRST_TO_3' : 'POINTS';
export const fromDbFormat = (f: MatchFormat): EngineFormat =>
  f === 'SINGLE' ? 'single' : f === 'FIRST_TO_2' ? 'first_to_2' : f === 'FIRST_TO_3' ? 'first_to_3' : 'points';

const scopeOfMode = (m: EngineMode): StatScope => (m === 'classic' ? 'CLASSIC' : m === 'no_mercy' ? 'NO_MERCY' : 'CUSTOM');

/** Start of the UTC day. */
export function utcDayStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
/** Start of the ISO week (Monday 00:00 UTC). */
export function utcWeekStart(d: Date): Date {
  const day = utcDayStart(d);
  const dow = (day.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(day.getTime() - dow * 86_400_000);
}
export const ALL_TIME_START = new Date(0);

/** Leaderboard anti-farming: the same group of humans may only count this many matches per UTC day. */
export const DAILY_SAME_GROUP_CAP = 15;
/** Leaderboard anti-farming: matches shorter than this never count. */
export const MIN_RANKED_DURATION_MS = 45_000;

export interface RoomRecordSeat {
  seat: number;
  kind: 'human' | 'bot';
  guestId: string | null;
  botName: string | null;
  botDifficulty: string | null;
  isReady: boolean;
}

export interface RoomSettingsRecord {
  mode: EngineMode;
  matchFormat: EngineFormat;
  maxPlayers: number;
  turnTimerSec: number;
  allowSpectators: boolean;
  spectatorLimit: number;
  aiDifficulty: string;
  rules: RuleSet;
}

export interface MatchParticipantRecord {
  seat: number;
  guestId: string | null;
  isBot: boolean;
  displayName: string;
  avatar: string;
}

/** All PostgreSQL access for the game server. */
export class Store {
  constructor(readonly db: PrismaClient) {}

  async ping(): Promise<boolean> {
    try {
      await this.db.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  // ───────────────────────────────────────── guests & sessions

  async createGuest(profile: Omit<ProfileDto, 'guestId'>, tokenHash: string, expiresAt: Date, userAgent?: string) {
    return this.db.guestUser.create({
      data: {
        profile: { create: { displayName: profile.displayName, avatar: profile.avatar, color: profile.color } },
        sessions: { create: { tokenHash, expiresAt, userAgent: userAgent?.slice(0, 256) } },
      },
      include: { profile: true, sessions: true },
    });
  }

  async findSession(tokenHash: string) {
    return this.db.guestSession.findUnique({
      where: { tokenHash },
      include: { guest: { include: { profile: true } } },
    });
  }

  async touchSession(sessionId: string, guestId: string) {
    const now = new Date();
    await this.db.$transaction([
      this.db.guestSession.update({ where: { id: sessionId }, data: { lastUsedAt: now } }),
      this.db.guestUser.update({ where: { id: guestId }, data: { lastSeenAt: now } }),
    ]);
  }

  async revokeSession(sessionId: string) {
    await this.db.guestSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
  }

  async updateProfile(guestId: string, profile: Omit<ProfileDto, 'guestId'>) {
    return this.db.playerProfile.update({ where: { guestId }, data: profile });
  }

  async getProfile(guestId: string) {
    return this.db.playerProfile.findUnique({ where: { guestId } });
  }

  // ───────────────────────────────────────── rooms

  async isCodeTaken(code: string): Promise<boolean> {
    return (await this.db.room.count({ where: { code } })) > 0;
  }

  async createRoom(args: {
    code: string;
    hostId: string;
    expiresAt: Date;
    settings: RoomSettingsRecord;
  }): Promise<string> {
    const room = await this.db.room.create({
      data: {
        code: args.code,
        lastCode: args.code,
        hostId: args.hostId,
        expiresAt: args.expiresAt,
        settings: { create: this.settingsData(args.settings) },
      },
    });
    return room.id;
  }

  private settingsData(s: RoomSettingsRecord) {
    return {
      mode: toDbMode(s.mode),
      matchFormat: toDbFormat(s.matchFormat),
      maxPlayers: s.maxPlayers,
      turnTimerSec: s.turnTimerSec,
      allowSpectators: s.allowSpectators,
      spectatorLimit: s.spectatorLimit,
      aiDifficulty: s.aiDifficulty,
      rules: s.rules as unknown as Prisma.InputJsonValue,
    };
  }

  /** Persist the full lobby state (settings, host, seats). */
  async saveRoom(args: {
    roomId: string;
    hostId: string;
    status: 'WAITING' | 'PLAYING' | 'FINISHED';
    expiresAt: Date;
    settings: RoomSettingsRecord;
    seats: RoomRecordSeat[];
  }) {
    await this.db.$transaction([
      this.db.room.update({
        where: { id: args.roomId },
        data: { hostId: args.hostId, status: args.status, expiresAt: args.expiresAt },
      }),
      this.db.roomSettings.update({ where: { roomId: args.roomId }, data: this.settingsData(args.settings) }),
      this.db.roomPlayer.deleteMany({ where: { roomId: args.roomId, role: 'PLAYER' } }),
      this.db.roomPlayer.createMany({
        data: args.seats.map((s) => ({
          roomId: args.roomId,
          guestId: s.guestId,
          role: 'PLAYER' as const,
          kind: s.kind === 'bot' ? ('BOT' as const) : ('HUMAN' as const),
          seatIndex: s.seat,
          botName: s.botName,
          botDifficulty: s.botDifficulty,
          isReady: s.isReady,
        })),
      }),
    ]);
  }

  async markPlayerConnection(roomId: string, guestId: string, connected: boolean) {
    const now = new Date();
    await this.db.roomPlayer.updateMany({
      where: { roomId, guestId },
      data: connected ? { lastConnectedAt: now, disconnectedAt: null } : { disconnectedAt: now },
    });
  }

  async closeRoom(roomId: string, status: 'FINISHED' | 'EXPIRED') {
    await this.db.room.update({ where: { id: roomId }, data: { status, code: null, closedAt: new Date() } });
  }

  async findOpenRoomByCode(code: string) {
    return this.db.room.findFirst({
      where: { code, status: { in: ['WAITING', 'PLAYING', 'FINISHED'] } },
      include: { settings: true, host: { include: { profile: true } }, players: true },
    });
  }

  /** Open rooms to restore after a server restart. */
  async loadOpenRooms() {
    return this.db.room.findMany({
      where: { code: { not: null }, status: { in: ['WAITING', 'PLAYING', 'FINISHED'] } },
      include: {
        settings: true,
        players: { include: { guest: { include: { profile: true } } } },
        matches: { where: { status: 'ACTIVE' }, orderBy: { startedAt: 'desc' }, take: 1 },
      },
    });
  }

  // ───────────────────────────────────────── matches

  async createMatch(args: {
    roomId: string;
    rules: RuleSet;
    participants: MatchParticipantRecord[];
    state: GameState;
  }): Promise<string> {
    const humans = args.participants.filter((p) => !p.isBot).length;
    const match = await this.db.match.create({
      data: {
        id: args.state.matchId,
        roomId: args.roomId,
        mode: toDbMode(args.rules.mode),
        format: toDbFormat(args.rules.matchFormat),
        rules: args.rules as unknown as Prisma.InputJsonValue,
        humanCount: humans,
        stateVersion: args.state.version,
        players: {
          create: args.participants.map((p) => ({
            seatIndex: p.seat,
            guestId: p.guestId,
            kind: p.isBot ? ('BOT' as const) : ('HUMAN' as const),
            displayName: p.displayName.slice(0, 20),
            avatar: p.avatar,
          })),
        },
        rounds: { create: { roundNumber: 1 } },
        snapshots: {
          create: { version: args.state.version, state: args.state as unknown as Prisma.InputJsonValue },
        },
      },
    });
    return match.id;
  }

  /**
   * Record one processed action: append the event log entry, store a versioned snapshot and prune old
   * snapshots (the latest few are kept for recovery).
   */
  async recordAction(args: {
    state: GameState;
    actorSeat: number | null;
    type: string;
    payload: unknown;
  }) {
    const { state } = args;
    await this.db.$transaction([
      this.db.gameEvent.create({
        data: {
          matchId: state.matchId,
          seq: state.version,
          type: args.type.slice(0, 40),
          actorSeat: args.actorSeat,
          payload: args.payload as Prisma.InputJsonValue,
        },
      }),
      this.db.gameSnapshot.create({
        data: { matchId: state.matchId, version: state.version, state: state as unknown as Prisma.InputJsonValue },
      }),
      this.db.gameSnapshot.deleteMany({ where: { matchId: state.matchId, version: { lt: state.version - 3 } } }),
      this.db.match.update({
        where: { id: state.matchId },
        data: { stateVersion: state.version, roundNumber: state.round },
      }),
    ]);
  }

  async latestSnapshot(matchId: string): Promise<GameState | null> {
    const snap = await this.db.gameSnapshot.findFirst({ where: { matchId }, orderBy: { version: 'desc' } });
    return snap ? (snap.state as unknown as GameState) : null;
  }

  /** Persist a finished round (idempotent per round number). */
  async recordRound(state: GameState) {
    const summary = state.history[state.history.length - 1];
    if (!summary) return;
    const players = await this.db.matchPlayer.findMany({ where: { matchId: state.matchId } });
    const bySeat = new Map(players.map((p) => [p.seatIndex, p]));
    await this.db.$transaction(async (tx) => {
      const round = await tx.matchRound.upsert({
        where: { matchId_roundNumber: { matchId: state.matchId, roundNumber: summary.round } },
        create: {
          matchId: state.matchId,
          roundNumber: summary.round,
          startedAt: new Date(state.roundStartedAt),
          finishedAt: new Date(),
          winnerSeat: summary.winner,
          endReason: summary.reason,
        },
        update: { finishedAt: new Date(), winnerSeat: summary.winner, endReason: summary.reason },
      });
      for (const p of state.players) {
        const mp = bySeat.get(p.seat);
        if (!mp) continue;
        const st = summary.stats[p.seat]!;
        await tx.roundResult.upsert({
          where: { roundId_matchPlayerId: { roundId: round.id, matchPlayerId: mp.id } },
          create: {
            roundId: round.id,
            matchPlayerId: mp.id,
            won: summary.winner === p.seat,
            eliminated: summary.eliminated[p.seat] ?? false,
            cardsRemaining: summary.cardsRemaining[p.seat] ?? 0,
            points: summary.winner === p.seat ? summary.points : 0,
            cardsPlayed: st.cardsPlayed,
            clashCalls: st.clashCalls,
            clashPenalties: st.clashPenalties,
          },
          update: {},
        });
        await tx.matchPlayer.update({
          where: { id: mp.id },
          data: { roundWins: p.roundWins, points: p.points },
        });
      }
      if (state.phase === 'ROUND_FINISHED') {
        await tx.matchRound.upsert({
          where: { matchId_roundNumber: { matchId: state.matchId, roundNumber: summary.round + 1 } },
          create: { matchId: state.matchId, roundNumber: summary.round + 1 },
          update: {},
        });
      }
    });
  }

  /** Mark an unfinished match as abandoned (e.g. everyone left). */
  async abandonMatch(matchId: string) {
    await this.db.match.updateMany({
      where: { id: matchId, status: 'ACTIVE' },
      data: { status: 'ABANDONED', finishedAt: new Date() },
    });
  }

  /**
   * Finalise a finished match exactly once: MatchResult (unique per match) + statistics + leaderboard,
   * all in one transaction. Returns false if it had already been finalised.
   */
  async finalizeMatch(state: GameState, standings: number[]): Promise<boolean> {
    if (state.matchWinner === null) return false;
    const finishedAt = new Date(state.finishedAt ?? Date.now());
    const durationMs = Math.max(0, finishedAt.getTime() - state.startedAt);
    const mode = state.rules.mode;
    const humans = state.players.filter((p) => !p.isBot);
    const humanIds = humans.map((p) => p.id).sort();

    // Anti-farming: count today's ranked matches between exactly this group of humans.
    let eligible = humans.length >= 2 && durationMs >= MIN_RANKED_DURATION_MS;
    if (eligible) {
      const today = utcDayStart(finishedAt);
      const recent = await this.db.match.findMany({
        where: {
          leaderboardEligible: true,
          finishedAt: { gte: today },
          players: { some: { guestId: { in: humanIds } } },
        },
        select: { players: { select: { guestId: true } } },
      });
      const sameGroup = recent.filter((m) => {
        const ids = m.players.map((p) => p.guestId).filter((x): x is string => !!x).sort();
        return ids.length === humanIds.length && ids.every((id, i) => id === humanIds[i]);
      }).length;
      if (sameGroup >= DAILY_SAME_GROUP_CAP) eligible = false;
    }

    return this.db.$transaction(async (tx) => {
      const existing = await tx.matchResult.findUnique({ where: { matchId: state.matchId } });
      if (existing) return false;
      const winner = state.players[state.matchWinner!]!;
      await tx.matchResult.create({
        data: {
          matchId: state.matchId,
          winnerSeat: winner.seat,
          winnerGuestId: winner.isBot ? null : winner.id,
          rankings: standings.map((seat, i) => ({
            seat,
            place: i + 1,
            name: state.players[seat]!.name,
            roundWins: state.players[seat]!.roundWins,
            points: state.players[seat]!.points,
          })),
          roundsPlayed: state.history.length,
          durationMs,
          statsApplied: true,
        },
      });
      await tx.match.update({
        where: { id: state.matchId },
        data: { status: 'FINISHED', finishedAt, leaderboardEligible: eligible },
      });
      for (const [place, seat] of standings.entries()) {
        await tx.matchPlayer.updateMany({
          where: { matchId: state.matchId, seatIndex: seat },
          data: {
            placement: place + 1,
            roundWins: state.players[seat]!.roundWins,
            points: state.players[seat]!.points,
          },
        });
      }
      for (const p of humans) {
        const won = p.seat === winner.seat;
        for (const scope of ['ALL', scopeOfMode(mode)] as StatScope[]) {
          const prev = await tx.playerStatistics.findUnique({ where: { guestId_scope: { guestId: p.id, scope } } });
          const current = won ? (prev?.currentStreak ?? 0) + 1 : 0;
          const data = {
            matchesPlayed: (prev?.matchesPlayed ?? 0) + 1,
            matchesWon: (prev?.matchesWon ?? 0) + (won ? 1 : 0),
            matchesLost: (prev?.matchesLost ?? 0) + (won ? 0 : 1),
            roundsPlayed: (prev?.roundsPlayed ?? 0) + state.history.length,
            roundsWon: (prev?.roundsWon ?? 0) + p.roundWins,
            currentStreak: current,
            longestStreak: Math.max(prev?.longestStreak ?? 0, current),
            mercyEliminations: (prev?.mercyEliminations ?? 0) + p.stats.eliminations,
            clashDeclarations: (prev?.clashDeclarations ?? 0) + p.stats.clashCalls,
            clashPenalties: (prev?.clashPenalties ?? 0) + p.stats.clashPenalties,
            cardsPlayed: (prev?.cardsPlayed ?? 0) + p.stats.cardsPlayed,
          };
          await tx.playerStatistics.upsert({
            where: { guestId_scope: { guestId: p.id, scope } },
            create: { guestId: p.id, scope, ...data },
            update: data,
          });
          if (!eligible) continue;
          const periods: [LeaderboardPeriod, Date][] = [
            ['DAILY', utcDayStart(finishedAt)],
            ['WEEKLY', utcWeekStart(finishedAt)],
            ['ALL_TIME', ALL_TIME_START],
          ];
          for (const [period, periodStart] of periods) {
            await tx.leaderboardEntry.upsert({
              where: { guestId_period_periodStart_scope: { guestId: p.id, period, periodStart, scope } },
              create: { guestId: p.id, period, periodStart, scope, matchesPlayed: 1, matchesWon: won ? 1 : 0 },
              update: { matchesPlayed: { increment: 1 }, matchesWon: { increment: won ? 1 : 0 } },
            });
          }
        }
      }
      return true;
    });
  }

  // ───────────────────────────────────────── stats & leaderboard

  async myStats(guestId: string): Promise<MyStatsDto> {
    const rows = await this.db.playerStatistics.findMany({ where: { guestId } });
    const toScope = (s: StatScope): StatsDto['scope'] =>
      s === 'ALL' ? 'all' : s === 'CLASSIC' ? 'classic' : s === 'NO_MERCY' ? 'no_mercy' : 'custom';
    const stats: StatsDto[] = rows.map((r) => ({
      scope: toScope(r.scope),
      matchesPlayed: r.matchesPlayed,
      matchesWon: r.matchesWon,
      matchesLost: r.matchesLost,
      roundsPlayed: r.roundsPlayed,
      roundsWon: r.roundsWon,
      winRate: r.matchesPlayed ? r.matchesWon / r.matchesPlayed : 0,
      currentStreak: r.currentStreak,
      longestStreak: r.longestStreak,
      mercyEliminations: r.mercyEliminations,
      clashDeclarations: r.clashDeclarations,
      clashPenalties: r.clashPenalties,
      cardsPlayed: r.cardsPlayed,
    }));
    const recentPlayers = await this.db.matchPlayer.findMany({
      where: { guestId, match: { status: 'FINISHED' } },
      include: { match: { include: { _count: { select: { players: true } }, result: true } } },
      orderBy: { match: { finishedAt: 'desc' } },
      take: 20,
    });
    return {
      stats,
      recent: recentPlayers.map((mp) => ({
        matchId: mp.matchId,
        mode: fromDbMode(mp.match.mode),
        format: fromDbFormat(mp.match.format),
        finishedAt: (mp.match.finishedAt ?? mp.match.startedAt).toISOString(),
        won: mp.match.result?.winnerSeat === mp.seatIndex,
        placement: mp.placement ?? 0,
        players: mp.match._count.players,
        roundWins: mp.roundWins,
      })),
    };
  }

  async leaderboard(q: LeaderboardQuery): Promise<LeaderboardDto> {
    const now = new Date();
    const period: LeaderboardPeriod = q.period === 'daily' ? 'DAILY' : q.period === 'weekly' ? 'WEEKLY' : 'ALL_TIME';
    const periodStart = period === 'DAILY' ? utcDayStart(now) : period === 'WEEKLY' ? utcWeekStart(now) : ALL_TIME_START;
    const scope: StatScope =
      q.scope === 'all' ? 'ALL' : q.scope === 'classic' ? 'CLASSIC' : q.scope === 'no_mercy' ? 'NO_MERCY' : 'CUSTOM';
    const rows = await this.db.leaderboardEntry.findMany({
      where: { period, periodStart, scope, matchesPlayed: { gt: 0 } },
      include: { guest: { include: { profile: true } } },
      orderBy: [{ matchesWon: 'desc' }, { matchesPlayed: 'asc' }, { updatedAt: 'asc' }],
      take: q.limit,
    });
    return {
      period: q.period,
      scope: q.scope,
      periodStart: periodStart.toISOString(),
      rows: rows.map((r, i) => ({
        rank: i + 1,
        guestId: r.guestId,
        displayName: r.guest.profile?.displayName ?? 'Player',
        avatar: r.guest.profile?.avatar ?? 'fox',
        color: r.guest.profile?.color ?? 'slate',
        matchesPlayed: r.matchesPlayed,
        matchesWon: r.matchesWon,
        winRate: r.matchesPlayed ? r.matchesWon / r.matchesPlayed : 0,
      })),
    };
  }

  // ───────────────────────────────────────── retention

  /** Delete bulky history of old finished matches, expired sessions and long-closed rooms' codes. */
  async runRetention(days: number) {
    const cutoff = new Date(Date.now() - days * 86_400_000);
    const old = { status: { in: ['FINISHED', 'ABANDONED'] as ('FINISHED' | 'ABANDONED')[] }, finishedAt: { lt: cutoff } };
    const [events, snapshots, sessions] = await this.db.$transaction([
      this.db.gameEvent.deleteMany({ where: { match: old } }),
      this.db.gameSnapshot.deleteMany({ where: { match: old } }),
      this.db.guestSession.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: cutoff } }] } }),
    ]);
    // Snapshots of finished matches are no longer needed for recovery after one day.
    await this.db.gameSnapshot.deleteMany({
      where: { match: { status: { in: ['FINISHED', 'ABANDONED'] }, finishedAt: { lt: new Date(Date.now() - 86_400_000) } } },
    });
    const daily = await this.db.leaderboardEntry.deleteMany({
      where: { period: 'DAILY', periodStart: { lt: new Date(Date.now() - 7 * 86_400_000) } },
    });
    return { events: events.count, snapshots: snapshots.count, sessions: sessions.count, dailyEntries: daily.count };
  }
}
