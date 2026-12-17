'use client';

import type { AvatarId, ProfileColor } from '@card-clash/game-config';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface LocalProfile {
  displayName: string;
  avatar: AvatarId;
  color: ProfileColor;
}

interface ProfileState {
  profile: LocalProfile | null;
  /** Bearer token, only when the server runs in bearer mode (cross-site deployments). Cookie mode keeps it null. */
  token: string | null;
  guestId: string | null;
  setProfile: (p: LocalProfile) => void;
  setSession: (guestId: string | null, token: string | null) => void;
  clear: () => void;
}

export const useProfile = create<ProfileState>()(
  persist(
    (set) => ({
      profile: null,
      token: null,
      guestId: null,
      setProfile: (profile) => set({ profile }),
      setSession: (guestId, token) => set({ guestId, token }),
      clear: () => set({ profile: null, token: null, guestId: null }),
    }),
    { name: 'cc-profile', storage: createJSONStorage(() => window.localStorage), version: 1 },
  ),
);

export type MotionPref = 'system' | 'reduced' | 'full';

export interface SettingsState {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
  motion: MotionPref;
  haptics: boolean;
  colorBlindGlyphs: boolean;
  sortHand: boolean;
  showChat: boolean;
  confirmLeave: boolean;
  set: (patch: Partial<Omit<SettingsState, 'set' | 'reset'>>) => void;
  reset: () => void;
}

const DEFAULT_SETTINGS = {
  master: 0.8,
  music: 0.35,
  sfx: 0.8,
  muted: false,
  motion: 'system' as MotionPref,
  haptics: true,
  colorBlindGlyphs: true,
  sortHand: true,
  showChat: true,
  confirmLeave: true,
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    { name: 'cc-settings', storage: createJSONStorage(() => window.localStorage), version: 1 },
  ),
);

/** True once zustand has rehydrated from localStorage (avoids SSR/CSR flashes). */
export function useHydrated(): boolean {
  const a = useProfile.persist?.hasHydrated?.() ?? false;
  const b = useSettings.persist?.hasHydrated?.() ?? false;
  return a && b;
}

/** Whether a match is currently in progress on this page (defers app updates). */
export const useActivity = create<{ inMatch: boolean; setInMatch: (v: boolean) => void }>()((set) => ({
  inMatch: false,
  setInMatch: (inMatch) => set({ inMatch }),
}));
