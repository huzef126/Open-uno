'use client';

import type {
  ApiError,
  LeaderboardDto,
  MyStatsDto,
  RoomPreviewDto,
  SessionDto,
} from '@card-clash/shared-types';
import { useProfile, type LocalProfile } from './stores';
import { gameServerUrl } from './utils';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly error: ApiError,
  ) {
    super(error.message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useProfile.getState().token;
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${gameServerUrl()}${path}`, { ...init, headers, credentials: 'include', cache: 'no-store' });
  } catch {
    throw new ApiFailure(0, { code: 'INTERNAL', message: 'Cannot reach the game server. Check your connection.' });
  }
  const body = (await res.json().catch(() => null)) as { error?: ApiError } | null;
  if (!res.ok) {
    throw new ApiFailure(res.status, body?.error ?? { code: 'INTERNAL', message: `Request failed (${res.status}).` });
  }
  return body as T;
}

/**
 * Make sure the server knows this browser as a guest with the local profile.
 * Reuses the existing session (cookie or bearer token) and only creates a new guest when needed.
 */
export async function ensureSession(profile: LocalProfile): Promise<SessionDto> {
  const dto = await request<SessionDto>('/api/session', { method: 'POST', body: JSON.stringify(profile) });
  useProfile.getState().setSession(dto.profile.guestId, dto.token ?? useProfile.getState().token);
  return dto;
}

export async function currentSession(): Promise<SessionDto | null> {
  try {
    return await request<SessionDto>('/api/session');
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 401) return null;
    throw e;
  }
}

export async function updateServerProfile(profile: LocalProfile): Promise<void> {
  try {
    await request('/api/profile', { method: 'PATCH', body: JSON.stringify(profile) });
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 401) return; // no online identity yet — nothing to sync
    throw e;
  }
}

export async function logout(): Promise<void> {
  await request('/api/session', { method: 'DELETE' }).catch(() => undefined);
  useProfile.getState().setSession(null, null);
}

export const fetchRoomPreview = (code: string) => request<RoomPreviewDto>(`/api/rooms/${encodeURIComponent(code)}`);
export const fetchLeaderboard = (period: string, scope: string) =>
  request<LeaderboardDto>(`/api/leaderboard?period=${period}&scope=${scope}&limit=50`);
export const fetchMyStats = () => request<MyStatsDto>('/api/stats/me');
