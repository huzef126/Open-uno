'use client';

import type { GameEvent } from '@card-clash/game-engine';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { GameController, TableSnapshot } from '@/game/types';

export function useTable(controller: GameController | null): TableSnapshot | null {
  return useSyncExternalStore(
    (cb) => controller?.subscribe(cb) ?? (() => undefined),
    () => controller?.getSnapshot() ?? null,
    () => null,
  );
}

/** Subscribe to engine events with a stable handler. */
export function useGameEvents(controller: GameController | null, handler: (e: GameEvent) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => controller?.onEvent((e) => ref.current(e)), [controller]);
}

/** Current time, re-rendered every `ms` while `active`. */
export function useNow(active: boolean, ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}

/** Remaining fraction (0..1) and seconds of a server deadline. */
export function useDeadline(deadline: number | null, totalMs: number, clockOffset: number) {
  const now = useNow(deadline !== null);
  if (deadline === null || totalMs <= 0) return null;
  const remaining = Math.max(0, deadline - (now + clockOffset));
  return { remaining, fraction: Math.min(1, remaining / totalMs), seconds: Math.ceil(remaining / 1000) };
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
