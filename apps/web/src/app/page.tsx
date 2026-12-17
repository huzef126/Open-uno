'use client';

import { BarChart3, BookOpen, Cpu, Settings, Trophy, Users, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { Avatar } from '@/components/game/avatar';
import { Logo } from '@/components/logo';
import { RequireProfile } from '@/components/page-shell';
import { useProfile } from '@/lib/stores';
import { cn } from '@/lib/utils';

const MENU = [
  { href: '/play/offline', label: 'Play vs Computer', sub: 'Works offline', icon: Cpu, primary: true },
  { href: '/online/create', label: 'Create Room', sub: 'Invite friends', icon: UserPlus, primary: true },
  { href: '/online/join', label: 'Join Room', sub: 'Enter a code', icon: Users, primary: true },
  { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { href: '/stats', label: 'My Stats', icon: BarChart3 },
  { href: '/rules', label: 'How to Play', icon: BookOpen },
  { href: '/settings', label: 'Settings', icon: Settings },
];

function Home() {
  const profile = useProfile((s) => s.profile)!;
  return (
    <div className="felt safe-pad flex min-h-dvh flex-col items-center">
      <Link
        href="/settings#profile"
        className="absolute right-3 top-3 flex items-center gap-2 rounded-full bg-black/30 py-1 pl-1 pr-3 ring-1 ring-white/10 hover:bg-black/45"
        aria-label={`Profile: ${profile.displayName}. Edit profile`}
      >
        <Avatar avatar={profile.avatar} color={profile.color} size={32} />
        <span className="max-w-[9rem] truncate text-sm font-semibold">{profile.displayName}</span>
      </Link>
      <main id="main" className="flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-14">
        <motion.div initial={{ y: -12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 200 }}>
          <Logo />
        </motion.div>
        <nav className="grid gap-2.5" aria-label="Main menu">
          {MENU.map((m, i) => (
            <motion.div key={m.href} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }}>
              <Link
                href={m.href}
                className={cn(
                  'flex items-center gap-3 rounded-2xl px-4 transition active:scale-[0.98]',
                  m.primary
                    ? 'h-16 bg-[var(--accent)] text-[var(--accent-ink)] shadow-[0_5px_0_rgb(0_0_0/0.3)] hover:brightness-110'
                    : 'h-12 bg-white/10 ring-1 ring-white/10 hover:bg-white/15',
                )}
              >
                <m.icon className={m.primary ? 'size-6' : 'size-5'} />
                <span className="flex-1">
                  <span className={cn('block font-bold', m.primary && 'text-lg')}>{m.label}</span>
                  {m.sub && <span className="block text-xs opacity-75">{m.sub}</span>}
                </span>
              </Link>
            </motion.div>
          ))}
        </nav>
        <p className="text-center text-xs text-[var(--color-muted)]">
          Inspired by classic shedding card games. Free — no ads, no purchases.
        </p>
      </main>
    </div>
  );
}

export default function Page() {
  return (
    <RequireProfile>
      <Home />
    </RequireProfile>
  );
}
