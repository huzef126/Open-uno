'use client';

import { createMatch, cryptoRng } from '@card-clash/game-engine';
import { Home, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Confetti } from '@/components/game/confetti';
import { GameTable } from '@/components/game/game-table';
import { Button } from '@/components/ui/button';
import { OfflineController } from '@/game/offline-controller';
import { loadGame, saveGame } from '@/lib/offline-db';
import { newId } from '@/lib/utils';

/**
 * Offline match. The id is read from the URL on the client (not from route params) so that the service
 * worker can serve this same app shell for any saved game while offline.
 */
export default function OfflineGamePage() {
  const router = useRouter();
  const [controller, setController] = useState<OfflineController | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const id = decodeURIComponent(window.location.pathname.split('/').filter(Boolean).pop() ?? '');
    let ctl: OfflineController | null = null;
    let cancelled = false;
    void loadGame(id).then((save) => {
      if (cancelled) return;
      if (!save) return setMissing(true);
      ctl = new OfflineController(save);
      setController(ctl);
    });
    return () => {
      cancelled = true;
      ctl?.dispose();
    };
  }, []);

  if (missing) {
    return (
      <div className="felt grid min-h-dvh place-items-center p-6 text-center">
        <div className="space-y-3">
          <p>That saved game could not be found on this device.</p>
          <Button asChild>
            <Link href="/play/offline">New game</Link>
          </Button>
        </div>
      </div>
    );
  }
  if (!controller) return <div className="felt grid min-h-dvh place-items-center text-[var(--color-muted)]">Loading game…</div>;

  return (
    <>
      <GameTable
        controller={controller}
        onLeave={() => {
          void controller.flush().then(() => router.push('/play/offline'));
        }}
        matchActions={(snap) => (
          <>
            <Button variant="secondary" asChild>
              <Link href="/">
                <Home /> Home
              </Link>
            </Button>
            <Button
              onClick={async () => {
                const old = snap.view;
                const rng = cryptoRng();
                const id = newId().slice(0, 16);
                const participants = old.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, isBot: p.isBot }));
                const { state } = createMatch({ matchId: id, rules: old.rules, participants }, { rng, now: Date.now() });
                const prev = await loadGame(old.matchId);
                await saveGame({ id, createdAt: Date.now(), updatedAt: Date.now(), difficulty: prev?.difficulty ?? 'medium', state, recorded: false });
                window.location.assign(`/play/offline/${id}`);
              }}
            >
              <RotateCcw /> Play again
            </Button>
          </>
        )}
      />
      <Confetti controller={controller} />
    </>
  );
}
