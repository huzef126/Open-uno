'use client';

import { MotionConfig } from 'motion/react';
import { useEffect, type ReactNode } from 'react';
import { unlockAudio } from '@/lib/sound';
import { useSettings } from '@/lib/stores';
import { PwaManager } from './pwa-manager';

export function Providers({ children }: { children: ReactNode }) {
  const motion = useSettings((s) => s.motion);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = motion === 'reduced' ? 'true' : 'false';
  }, [motion]);

  // Audio can only start after a user gesture.
  useEffect(() => {
    const unlock = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  return (
    <MotionConfig reducedMotion={motion === 'reduced' ? 'always' : motion === 'full' ? 'never' : 'user'}>
      {children}
      <PwaManager />
    </MotionConfig>
  );
}
