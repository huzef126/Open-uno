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
  const now = useNow(deadline !== null, 500);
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

type LockableOrientation = ScreenOrientation & { lock?: (o: 'landscape') => Promise<void> };

/**
 * Phones play the table sideways. While `active`, the first tap goes full screen and locks the screen to
 * landscape (Android browsers and installed apps). Where the browser refuses (iPhone Safari), returns true
 * while a phone is held upright, so the table can ask the player to turn it.
 */
export function useGameLandscape(active: boolean): boolean {
  const phone = useMediaQuery('(pointer: coarse) and (max-width: 1024px), (pointer: coarse) and (max-height: 600px)');
  const portrait = useMediaQuery('(orientation: portrait)');
  useEffect(() => {
    if (!active || !phone) return;
    let done = false;
    const lock = async () => {
      if (done) return;
      done = true;
      const orientation = screen.orientation as LockableOrientation | undefined;
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        }
        await orientation?.lock?.('landscape');
      } catch {
        // Not supported here (e.g. iOS): the rotate prompt covers it.
      }
    };
    // Installed apps can usually lock straight away; browsers need a tap first.
    void (screen.orientation as LockableOrientation | undefined)?.lock?.('landscape').then(() => (done = true), () => undefined);
    window.addEventListener('pointerup', lock, { once: true });
    return () => {
      window.removeEventListener('pointerup', lock);
      try {
        screen.orientation?.unlock?.();
      } catch {
        // ignore
      }
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [active, phone]);
  return active && phone && portrait;
}
