'use client';

import { validateRuleSet } from '@card-clash/game-config';
import type { RoomJoinedDto } from '@card-clash/shared-types';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { DEFAULT_MATCH, MatchSettings, effectiveRules, type MatchSettingsValue } from '@/components/match-settings';
import { PageShell, RequireProfile } from '@/components/page-shell';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/controls';
import { ensureSession } from '@/lib/api';
import { connectSocket, emitAck } from '@/lib/socket';
import { useProfile } from '@/lib/stores';

function CreateRoom() {
  const router = useRouter();
  const profile = useProfile((s) => s.profile)!;
  const [value, setValue] = useState<MatchSettingsValue>(DEFAULT_MATCH);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const issues = validateRuleSet(effectiveRules(value));

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await ensureSession(profile);
      await connectSocket();
      const r = await emitAck<RoomJoinedDto>('room:create', {
        mode: value.mode,
        maxPlayers: value.players,
        matchFormat: value.matchFormat,
        turnTimerSec: value.turnTimerSec,
        allowSpectators: value.allowSpectators,
        aiDifficulty: value.aiDifficulty,
        rules: value.mode === 'custom' ? value.rules : {},
        bots: value.bots,
      });
      if (!r.ok) throw new Error(r.error.message);
      router.push(`/room/${r.data.room.code}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the room.');
      setBusy(false);
    }
  };

  return (
    <PageShell title="Create a room">
      <div className="space-y-4">
        <Panel>
          <MatchSettings value={value} onChange={setValue} variant="online" />
        </Panel>
        {error && (
          <p role="alert" className="rounded-xl bg-rose-950/60 p-3 text-sm text-rose-200 ring-1 ring-rose-500/40">
            {error}
          </p>
        )}
        <Button size="lg" className="w-full" onClick={create} disabled={busy || issues.length > 0} data-testid="create-room">
          {busy ? 'Creating…' : 'Create room'}
        </Button>
      </div>
    </PageShell>
  );
}

export default function Page() {
  return (
    <RequireProfile>
      <CreateRoom />
    </RequireProfile>
  );
}
