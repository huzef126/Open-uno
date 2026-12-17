'use client';

import type { LeaderboardDto } from '@card-clash/shared-types';
import { useEffect, useState } from 'react';
import { Avatar } from '@/components/game/avatar';
import { PageShell } from '@/components/page-shell';
import { Panel, Segmented } from '@/components/ui/controls';
import { fetchLeaderboard } from '@/lib/api';
import { useProfile } from '@/lib/stores';
import { cn } from '@/lib/utils';

const PERIODS = [
  { value: 'daily', label: 'Today' },
  { value: 'weekly', label: 'This week' },
  { value: 'all_time', label: 'All time' },
] as const;
const SCOPES = [
  { value: 'all', label: 'All modes' },
  { value: 'classic', label: 'Classic' },
  { value: 'no_mercy', label: 'No Mercy' },
  { value: 'custom', label: 'Custom' },
] as const;

export default function LeaderboardPage() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['value']>('weekly');
  const [scope, setScope] = useState<(typeof SCOPES)[number]['value']>('all');
  const [data, setData] = useState<LeaderboardDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const guestId = useProfile((s) => s.guestId);

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    fetchLeaderboard(period, scope)
      .then((d) => alive && setData(d))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'Could not load the leaderboard.'));
    return () => {
      alive = false;
    };
  }, [period, scope]);

  return (
    <PageShell title="Leaderboard">
      <div className="space-y-3">
        <Segmented label="Period" value={period} onChange={setPeriod} options={[...PERIODS]} />
        <Segmented label="Mode" value={scope} onChange={setScope} options={[...SCOPES]} />
        <p className="text-xs text-[var(--color-muted)]">
          Only online matches with at least two people count. Very short matches and repeated games between the same
          group on one day stop counting, to keep the board fair. Ranked by wins.
        </p>
        <Panel className="p-2">
          {error && <p className="p-3 text-sm text-rose-300">{error}</p>}
          {!data && !error && <p className="p-3 text-sm text-[var(--color-muted)]">Loading…</p>}
          {data && data.rows.length === 0 && <p className="p-3 text-sm text-[var(--color-muted)]">No ranked matches yet for this period.</p>}
          {data && data.rows.length > 0 && (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--color-muted)]">
                  <th className="w-10 p-2">#</th>
                  <th className="p-2">Player</th>
                  <th className="p-2 text-right">Wins</th>
                  <th className="hidden p-2 text-right sm:table-cell">Played</th>
                  <th className="p-2 text-right">Win %</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.guestId} className={cn('border-t border-white/5', r.guestId === guestId && 'bg-white/10')}>
                    <td className="p-2 font-black">{r.rank}</td>
                    <td className="p-2">
                      <span className="flex items-center gap-2">
                        <Avatar avatar={r.avatar} color={r.color} size={28} />
                        <span className="truncate font-semibold">{r.displayName}</span>
                      </span>
                    </td>
                    <td className="p-2 text-right font-bold tabular-nums">{r.matchesWon}</td>
                    <td className="hidden p-2 text-right tabular-nums sm:table-cell">{r.matchesPlayed}</td>
                    <td className="p-2 text-right tabular-nums">{Math.round(r.winRate * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </PageShell>
  );
}
