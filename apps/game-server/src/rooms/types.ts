import type { AiDifficulty } from '@card-clash/game-config';
import type { ApiError, ErrorCode } from '@card-clash/shared-types';

export interface Seat {
  kind: 'human' | 'bot';
  guestId: string | null;
  name: string;
  avatar: string;
  color: string;
  isReady: boolean;
  botDifficulty: AiDifficulty | null;
  /** Connected socket ids of this player. */
  sockets: Set<string>;
  disconnectedAt: number | null;
  /** An AI is playing this human's turns (disconnected past the grace period, or left the match). */
  aiControlled: boolean;
  /** The human left the match for good; their seat stays AI-controlled until the match ends. */
  left: boolean;
}

export interface Spectator {
  guestId: string;
  name: string;
  sockets: Set<string>;
}

export class RoomError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly detail?: string,
  ) {
    super(message);
  }
  toApi(): ApiError {
    return { code: this.code, message: this.message, ...(this.detail ? { detail: this.detail } : {}) };
  }
}

export const channels = {
  room: (roomId: string) => `room:${roomId}`,
  player: (roomId: string, guestId: string) => `player:${roomId}:${guestId}`,
};
