import { WifiOff } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Offline' };

/** Served by the service worker when a page that needs the network is opened without a connection. */
export default function OfflinePage() {
  return (
    <main id="main" className="felt safe-pad grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-sm space-y-4">
        <WifiOff className="mx-auto size-12 text-[var(--accent)]" />
        <h1 className="text-2xl font-black">You’re offline</h1>
        <p className="text-[var(--color-muted)]">
          Online rooms, the leaderboard and online stats need a connection. You can still play against the computer.
        </p>
        <Link href="/play/offline" className="inline-flex h-12 items-center rounded-xl bg-[var(--accent)] px-5 font-bold text-[var(--accent-ink)]">
          Play vs Computer
        </Link>
      </div>
    </main>
  );
}
