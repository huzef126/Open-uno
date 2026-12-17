'use client';

import { useRouter } from 'next/navigation';
import { Logo } from '@/components/logo';
import { ProfileEditor } from '@/components/profile-editor';
import { Panel } from '@/components/ui/controls';
import { updateServerProfile } from '@/lib/api';
import { useProfile } from '@/lib/stores';

export default function OnboardingPage() {
  const router = useRouter();
  const { profile, setProfile } = useProfile();

  return (
    <div className="felt safe-pad flex min-h-dvh items-center justify-center px-3 py-8">
      <main id="main" className="w-full max-w-md space-y-5">
        <Logo compact />
        <Panel>
          <h1 className="mb-1 text-xl font-bold">{profile ? 'Edit your profile' : 'Welcome! Who’s playing?'}</h1>
          <p className="mb-4 text-sm text-[var(--color-muted)]">
            No account needed. Your profile stays on this device; online games use an anonymous guest identity.
          </p>
          <ProfileEditor
            initial={profile}
            submitLabel={profile ? 'Save' : 'Let’s play'}
            onSubmit={async (p) => {
              setProfile(p);
              void updateServerProfile(p).catch(() => undefined);
              const next = new URLSearchParams(window.location.search).get('next');
              router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
            }}
          />
        </Panel>
      </main>
    </div>
  );
}
