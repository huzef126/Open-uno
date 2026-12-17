'use client';

import { MODE_LABELS } from '@card-clash/game-config';
import { ROOM_CODE_ALPHABET, type RoomPreviewDto } from '@card-clash/shared-types';
import { Eye, LogIn } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { PageShell, RequireProfile } from '@/components/page-shell';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/controls';
import { ApiFailure, fetchRoomPreview } from '@/lib/api';

const clean = (s: string) =>
  s
    .toUpperCase()
    .split('')
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .join('')
    .slice(0, 6);

function JoinRoom() {
  const router = useRouter();
  const inputId = useId();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<RoomPreviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('code');
    if (q) setCode(clean(q));
  }, []);

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (code.length !== 6) return;
    const t = setTimeout(() => {
      fetchRoomPreview(code)
        .then(setPreview)
        .catch((e: unknown) =>
          setError(e instanceof ApiFailure && e.status === 404 ? 'No open room with that code.' : e instanceof Error ? e.message : 'Lookup failed.'),
        );
    }, 250);
    return () => clearTimeout(t);
  }, [code]);

  const full = preview ? preview.players >= preview.maxPlayers : false;
  const started = preview ? preview.status !== 'waiting' : false;

  return (
    <PageShell title="Join a room">
      <Panel className="space-y-4">
        <label htmlFor={inputId} className="block text-sm font-semibold">
          Room code
        </label>
        <input
          id={inputId}
          value={code}
          onChange={(e) => setCode(clean(e.target.value))}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="ABC234"
          aria-describedby={`${inputId}-msg`}
          className="h-16 w-full rounded-2xl bg-black/35 text-center font-mono text-4xl font-black tracking-[0.35em] ring-1 ring-white/15 placeholder:text-white/20 focus:ring-2 focus:ring-[var(--accent)]"
          data-testid="join-code"
        />
        <div id={`${inputId}-msg`} aria-live="polite" className="min-h-6 text-sm">
          {error && <span className="text-rose-300">{error}</span>}
          {preview && (
            <span className="text-[var(--color-muted)]">
              {preview.hostName}’s room · {MODE_LABELS[preview.mode]} · {preview.players}/{preview.maxPlayers} players
              {started && ' · match in progress'}
            </span>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button size="lg" disabled={!preview || full || started} onClick={() => router.push(`/room/${code}`)} data-testid="join-button">
            <LogIn /> Join game
          </Button>
          <Button
            size="lg"
            variant="secondary"
            disabled={!preview || !preview.allowSpectators}
            onClick={() => router.push(`/room/${code}?watch=1`)}
          >
            <Eye /> Watch
          </Button>
        </div>
      </Panel>
    </PageShell>
  );
}

export default function Page() {
  return (
    <RequireProfile>
      <JoinRoom />
    </RequireProfile>
  );
}
