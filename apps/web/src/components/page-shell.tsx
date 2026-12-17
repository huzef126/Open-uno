'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useProfile } from '@/lib/stores';
import { cn } from '@/lib/utils';

export function PageShell({
  title,
  back = '/',
  children,
  className,
  actions,
}: {
  title: string;
  back?: string | null;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="felt safe-pad min-h-dvh">
      <div className={cn('relative mx-auto w-full max-w-3xl px-3 pb-10', className)}>
        <header className="flex items-center gap-2 py-3">
          {back !== null && (
            <Link href={back} aria-label="Back" className="grid size-11 place-items-center rounded-xl text-white/85 hover:bg-white/10">
              <ArrowLeft className="size-5" />
            </Link>
          )}
          <h1 className="flex-1 text-2xl font-black tracking-tight">{title}</h1>
          {actions}
        </header>
        <main id="main">{children}</main>
      </div>
    </div>
  );
}

/** Client-side guard: sends first-time visitors to onboarding. Renders nothing until storage is loaded. */
export function RequireProfile({ children }: { children: ReactNode }) {
  const router = useRouter();
  const profile = useProfile((s) => s.profile);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const done = () => setReady(true);
    if (useProfile.persist.hasHydrated()) done();
    return useProfile.persist.onFinishHydration(done);
  }, []);
  useEffect(() => {
    if (ready && !profile) {
      const next = window.location.pathname + window.location.search;
      router.replace(`/onboarding?next=${encodeURIComponent(next)}`);
    }
  }, [ready, profile, router]);
  if (!ready || !profile) return <div className="grid min-h-dvh place-items-center text-[var(--color-muted)]">Loading…</div>;
  return <>{children}</>;
}
