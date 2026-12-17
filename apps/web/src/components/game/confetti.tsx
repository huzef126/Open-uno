'use client';

import { useEffect, useRef } from 'react';
import type { GameController } from '@/game/types';
import { useSettings } from '@/lib/stores';
import { useTable } from './hooks';

/** Celebrates the local player's match win (skipped when reduced motion is requested). */
export function Confetti({ controller }: { controller: GameController | null }) {
  const snap = useTable(controller);
  const motionPref = useSettings((s) => s.motion);
  const fired = useRef<string | null>(null);
  const result = snap?.result;
  const mySeat = snap?.me?.seat ?? null;

  useEffect(() => {
    if (!result || result.winnerSeat !== mySeat || fired.current === result.matchId) return;
    fired.current = result.matchId;
    const reduce =
      motionPref === 'reduced' ||
      (motionPref === 'system' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduce) return;
    void import('canvas-confetti').then(({ default: confetti }) => {
      const colors = ['#e5383b', '#2b7de9', '#2fa84f', '#f2b705', '#ffffff'];
      confetti({ particleCount: 140, spread: 80, origin: { y: 0.6 }, colors, disableForReducedMotion: true });
      setTimeout(() => confetti({ particleCount: 90, angle: 60, spread: 60, origin: { x: 0 }, colors }), 250);
      setTimeout(() => confetti({ particleCount: 90, angle: 120, spread: 60, origin: { x: 1 }, colors }), 400);
    });
  }, [result, mySeat, motionPref]);

  return null;
}
