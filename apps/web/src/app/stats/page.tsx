'use client';

import { MODE_LABELS, type GameMode } from '@card-clash/game-config';
import type { MyStatsDto, StatsDto } from '@card-clash/shared-types';
import { useEffect, useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { Panel, Segmented } from '@/components/ui/controls';
import { currentSession, fetchMyStats } from '@/lib/api';
import { getOfflineStats, type OfflineStats } from '@/lib/offline-db';

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
      <div className="text-2xl font-black tabular-nums">{value}</div>
      <div className="text-xs text-[var(--color-muted)]">{label}</div>
    </div>
  );
}

const pct = (won: number, played: number) => (played ? `${Math.round((won / played) * 100)}%` : '—');

function OnlineStats() {
  const [data, setData] = useState<MyStatsDto | null | 'none'>(null);
  const [scope, setScope] = useState<StatsDto['scope']>('all');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    currentSession()
      .then((s) => (s ? fetchMyStats().then(setData) : setData('none')))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not load online statistics.'));
  }, []);
  if (error) return <p className="text-sm text-rose-300">{error}</p>;
  if (data === null) return <p className="text-sm text-[var(--color-muted)]">Loading…</p>;
  if (data === 'none') return <p className="text-sm text-[var(--color-muted)]">Play an online match to start tracking online statistics.</p>;
  const s = data.stats.find((x) => x.scope === scope);
  return (
    <div className="space-y-3">
      <Segmented
        label="Mode"
        value={scope}
        onChange={setScope}
        options={[
          { value: 'all', label: 'All' },
          { value: 'classic', label: 'Classic' },
          { value: 'no_mercy', label: 'No Mercy' },
          { value: 'custom', label: 'Custom' },
        ]}
      />
      {!s ? (
        <p className="text-sm text-[var(--color-muted)]">No matches in this mode yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile label="Matches" value={s.matchesPlayed} />
          <Tile label="Wins" value={s.matchesWon} />
          <Tile label="Win rate" value={pct(s.matchesWon, s.matchesPlayed)} />
          <Tile label="Rounds won" value={s.roundsWon} />
          <Tile label="Current streak" value={s.currentStreak} />
          <Tile label="Best streak" value={s.longestStreak} />
          <Tile label="CLASH! calls" value={s.clashDeclarations} />
          <Tile label="Caught" value={s.clashPenalties} />
        </div>
      )}
      {data.recent.length > 0 && (
        <div>
          <h3 className="mb-2 mt-4 font-bold">Recent matches</h3>
          <ul className="space-y-1">
            {data.recent.map((m) => (
              <li key={m.matchId} className="flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm">
                <span className={m.won ? 'font-bold text-emerald-300' : 'text-white/70'}>{m.won ? 'Won' : `#${m.placement}`}</span>
                <span className="flex-1">
                  {MODE_LABELS[m.mode]} · {m.players} players
                </span>
                <span className="text-xs text-[var(--color-muted)]">{new Date(m.finishedAt).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function LocalStats() {
  const [stats, setStats] = useState<OfflineStats | null>(null);
  useEffect(() => {
    void getOfflineStats().then(setStats);
  }, []);
  if (!stats) return <p className="text-sm text-[var(--color-muted)]">Loading…</p>;
  const modes = Object.entries(stats.byMode) as [GameMode, OfflineStats['byMode'][GameMode]][];
  const total = modes.reduce((a, [, m]) => ({ played: a.played + m.played, won: a.won + m.won }), { played: 0, won: 0 });
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Games" value={total.played} />
        <Tile label="Wins" value={total.won} />
        <Tile label="Win rate" value={pct(total.won, total.played)} />
        <Tile label="Best streak" value={stats.longestStreak} />
      </div>
      <ul className="space-y-1 text-sm">
        {modes.map(([mode, m]) => (
          <li key={mode} className="flex justify-between rounded-lg bg-white/5 px-3 py-2">
            <span>{MODE_LABELS[mode]}</span>
            <span className="tabular-nums">
              {m.won}/{m.played} won · {pct(m.won, m.played)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function StatsPage() {
  return (
    <PageShell title="My stats">
      <div className="space-y-4">
        <Panel>
          <h2 className="mb-3 text-lg font-bold">Online</h2>
          <OnlineStats />
        </Panel>
        <Panel>
          <h2 className="mb-1 text-lg font-bold">Offline (this device)</h2>
          <p className="mb-3 text-xs text-[var(--color-muted)]">Games against the computer are tracked separately and never count for the leaderboard.</p>
          <LocalStats />
        </Panel>
      </div>
    </PageShell>
  );
}
