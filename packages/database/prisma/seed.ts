/**
 * Development seed: a few clearly-labelled demo guests with statistics and leaderboard rows so the
 * leaderboard and stats screens have something to show. Idempotent (fixed ids, upserts).
 * Refuses to run when NODE_ENV=production.
 */
import path from 'node:path';
import { config } from 'dotenv';
import { createPrismaClient } from '../src/index';

config({ path: path.resolve(import.meta.dirname, '../../../.env'), quiet: true });
config({ quiet: true });

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo data in production.');
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const db = createPrismaClient(url);

const DEMO = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Demo Ada', avatar: 'owl', color: 'violet', played: 24, won: 13 },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Demo Kai', avatar: 'tiger', color: 'amber', played: 18, won: 7 },
  { id: '00000000-0000-4000-8000-000000000003', name: 'Demo Mina', avatar: 'panda', color: 'teal', played: 31, won: 16 },
  { id: '00000000-0000-4000-8000-000000000004', name: 'Demo Theo', avatar: 'fox', color: 'sky', played: 9, won: 2 },
] as const;

async function main() {
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const week = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * 86_400_000);
  for (const d of DEMO) {
    await db.guestUser.upsert({ where: { id: d.id }, create: { id: d.id }, update: {} });
    await db.playerProfile.upsert({
      where: { guestId: d.id },
      create: { guestId: d.id, displayName: d.name, avatar: d.avatar, color: d.color },
      update: { displayName: d.name, avatar: d.avatar, color: d.color },
    });
    const stats = {
      matchesPlayed: d.played,
      matchesWon: d.won,
      matchesLost: d.played - d.won,
      roundsPlayed: d.played * 2,
      roundsWon: d.won * 2,
      currentStreak: d.won % 3,
      longestStreak: 2 + (d.won % 4),
      cardsPlayed: d.played * 23,
      clashDeclarations: d.played,
      clashPenalties: Math.floor(d.played / 5),
    };
    for (const scope of ['ALL', 'CLASSIC'] as const) {
      await db.playerStatistics.upsert({
        where: { guestId_scope: { guestId: d.id, scope } },
        create: { guestId: d.id, scope, ...stats },
        update: stats,
      });
      for (const [period, periodStart, factor] of [
        ['ALL_TIME', new Date(0), 1],
        ['WEEKLY', week, 0.4],
        ['DAILY', day, 0.15],
      ] as const) {
        const played = Math.max(1, Math.round(d.played * factor));
        const won = Math.min(played, Math.round(d.won * factor));
        await db.leaderboardEntry.upsert({
          where: { guestId_period_periodStart_scope: { guestId: d.id, period, periodStart, scope } },
          create: { guestId: d.id, period, periodStart, scope, matchesPlayed: played, matchesWon: won },
          update: { matchesPlayed: played, matchesWon: won },
        });
      }
    }
  }
  console.log(`Seeded ${DEMO.length} demo guests.`);
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => void db.$disconnect());
