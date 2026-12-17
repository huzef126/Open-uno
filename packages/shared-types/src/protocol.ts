import type {
  AiDifficulty,
  Card,
  Color,
  GameMode,
  MatchFormat,
  QuickChatId,
  ReactionId,
  RuleSet,
  TurnTimer,
} from '@card-clash/game-config';
import type { GameEvent, LegalSummary, PublicGameView } from '@card-clash/game-engine';
import type { z } from 'zod';
import type {
  gameCatchSchema,
  gameColorSchema,
  gamePlaySchema,
  gameSimpleActionSchema,
  gameSwapSchema,
  quickChatSchema,
  reactionSchema,
  rematchVoteSchema,
  roomAddBotSchema,
  roomCreateSchema,
  roomJoinSchema,
  roomKickSchema,
  roomReadySchema,
  roomRemoveBotSchema,
  roomTransferHostSchema,
  roomUpdateSettingsSchema,
  reconnectSchema,
  spectatorJoinSchema,
} from './schemas';

// ───────────────────────────────────────────── errors & acknowledgements

export const ERROR_CODES = [
  'UNAUTHORIZED',
  'VALIDATION',
  'NOT_FOUND',
  'ROOM_FULL',
  'ROOM_IN_PROGRESS',
  'ROOM_CLOSED',
  'NOT_HOST',
  'NOT_IN_ROOM',
  'NOT_A_PLAYER',
  'ALREADY_IN_ROOM',
  'RATE_LIMITED',
  'DUPLICATE_ACTION',
  'STALE_VERSION',
  'ILLEGAL_MOVE',
  'INVALID_RULES',
  'SPECTATORS_DISABLED',
  'SPECTATOR_LIMIT',
  'NOT_READY',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiError {
  code: ErrorCode;
  message: string;
  /** Engine error code for ILLEGAL_MOVE. */
  detail?: string;
}

export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: ApiError };
export type AckFn<T = undefined> = (res: Ack<T>) => void;

// ───────────────────────────────────────────── room DTOs

export interface ProfileDto {
  guestId: string;
  displayName: string;
  avatar: string;
  color: string;
}

export interface SessionDto {
  profile: ProfileDto;
  /** Returned only when the server is configured for bearer-token transport (cross-site deployments). */
  token?: string;
  createdAt: string;
}

export interface SeatDto {
  seat: number;
  kind: 'human' | 'bot';
  guestId: string | null;
  name: string;
  avatar: string;
  color: string;
  isHost: boolean;
  isReady: boolean;
  connected: boolean;
  botDifficulty: AiDifficulty | null;
  /** A human whose turns are currently being played by an AI because they are disconnected. */
  aiControlled: boolean;
}

export interface RoomSettingsDto {
  mode: GameMode;
  maxPlayers: number;
  matchFormat: MatchFormat;
  turnTimerSec: TurnTimer;
  allowSpectators: boolean;
  spectatorLimit: number;
  aiDifficulty: AiDifficulty;
}

export interface RematchDto {
  matchId: string;
  votes: Record<string, boolean>;
  deadline: number;
}

export interface RoomDto {
  code: string;
  status: 'waiting' | 'playing' | 'finished';
  hostId: string;
  settings: RoomSettingsDto;
  rules: RuleSet;
  /** Length === settings.maxPlayers; null = empty seat. */
  seats: (SeatDto | null)[];
  spectatorCount: number;
  expiresAt: string;
  matchId: string | null;
  rematch: RematchDto | null;
}

export interface MeInRoomDto {
  guestId: string;
  seat: number | null;
  spectator: boolean;
}

export interface RoomJoinedDto {
  room: RoomDto;
  me: MeInRoomDto;
  serverTime: number;
}

export interface RoomPreviewDto {
  code: string;
  status: RoomDto['status'];
  mode: GameMode;
  players: number;
  maxPlayers: number;
  allowSpectators: boolean;
  hostName: string;
}

// ───────────────────────────────────────────── game DTOs

/** Public game state, safe for every viewer, with seat connection info. */
export interface GameStateDto {
  view: PublicGameView;
  serverTime: number;
  /** Per-seat connection / AI-takeover flags. */
  connection: { connected: boolean; aiControlled: boolean }[];
  spectatorCount: number;
}

/** Private part of a seated player's view. */
export interface PrivateHandDto {
  seat: number;
  version: number;
  hand: Card[];
  drawnCardId: string | null;
  legal: LegalSummary;
}

/** An engine event projected for the recipient, tagged with the state version it produced. */
export type GameEventDto = GameEvent & { version: number };

export interface ChatMessageDto {
  seat: number | null;
  guestId: string;
  name: string;
  messageId: QuickChatId;
  at: number;
}

export interface ReactionDto {
  seat: number | null;
  guestId: string;
  reactionId: ReactionId;
  at: number;
}

export interface MatchResultDto {
  matchId: string;
  winnerSeat: number;
  standings: { seat: number; name: string; avatar: string; roundWins: number; points: number; isBot: boolean }[];
  rounds: number;
  durationMs: number;
}

// ───────────────────────────────────────────── REST DTOs

export interface StatsDto {
  scope: 'all' | 'classic' | 'no_mercy' | 'custom';
  matchesPlayed: number;
  matchesWon: number;
  matchesLost: number;
  roundsPlayed: number;
  roundsWon: number;
  winRate: number;
  currentStreak: number;
  longestStreak: number;
  mercyEliminations: number;
  clashDeclarations: number;
  clashPenalties: number;
  cardsPlayed: number;
}

export interface RecentMatchDto {
  matchId: string;
  mode: GameMode;
  format: MatchFormat;
  finishedAt: string;
  won: boolean;
  placement: number;
  players: number;
  roundWins: number;
}

export interface MyStatsDto {
  stats: StatsDto[];
  recent: RecentMatchDto[];
}

export interface LeaderboardRowDto {
  rank: number;
  guestId: string;
  displayName: string;
  avatar: string;
  color: string;
  matchesPlayed: number;
  matchesWon: number;
  winRate: number;
}

export interface LeaderboardDto {
  period: 'daily' | 'weekly' | 'all_time';
  scope: StatsDto['scope'];
  periodStart: string;
  rows: LeaderboardRowDto[];
}

// ───────────────────────────────────────────── socket event maps

type In<S extends z.ZodTypeAny> = z.input<S>;

export interface ClientToServerEvents {
  'room:create': (p: In<typeof roomCreateSchema>, ack: AckFn<RoomJoinedDto>) => void;
  'room:join': (p: In<typeof roomJoinSchema>, ack: AckFn<RoomJoinedDto>) => void;
  'room:leave': (p: Record<string, never>, ack: AckFn) => void;
  'room:ready': (p: In<typeof roomReadySchema>, ack: AckFn) => void;
  'room:update-settings': (p: In<typeof roomUpdateSettingsSchema>, ack: AckFn) => void;
  'room:add-bot': (p: In<typeof roomAddBotSchema>, ack: AckFn) => void;
  'room:remove-bot': (p: In<typeof roomRemoveBotSchema>, ack: AckFn) => void;
  'room:kick-player': (p: In<typeof roomKickSchema>, ack: AckFn) => void;
  'room:transfer-host': (p: In<typeof roomTransferHostSchema>, ack: AckFn) => void;
  'game:start': (p: Record<string, never>, ack: AckFn) => void;
  'game:play-card': (p: In<typeof gamePlaySchema>, ack: AckFn) => void;
  'game:draw-card': (p: In<typeof gameSimpleActionSchema>, ack: AckFn) => void;
  'game:pass': (p: In<typeof gameSimpleActionSchema>, ack: AckFn) => void;
  'game:choose-color': (p: In<typeof gameColorSchema>, ack: AckFn) => void;
  'game:swap-hand': (p: In<typeof gameSwapSchema>, ack: AckFn) => void;
  'game:declare-clash': (p: In<typeof gameSimpleActionSchema>, ack: AckFn) => void;
  'game:catch-clash': (p: In<typeof gameCatchSchema>, ack: AckFn) => void;
  'game:challenge-draw-four': (p: In<typeof gameSimpleActionSchema>, ack: AckFn) => void;
  'game:accept-penalty': (p: In<typeof gameSimpleActionSchema>, ack: AckFn) => void;
  'game:reconnect': (p: In<typeof reconnectSchema>, ack: AckFn<RoomJoinedDto>) => void;
  'chat:quick-message': (p: In<typeof quickChatSchema>, ack: AckFn) => void;
  'chat:reaction': (p: In<typeof reactionSchema>, ack: AckFn) => void;
  'spectator:join': (p: In<typeof spectatorJoinSchema>, ack: AckFn<RoomJoinedDto>) => void;
  'spectator:leave': (p: Record<string, never>, ack: AckFn) => void;
  'rematch:vote': (p: In<typeof rematchVoteSchema>, ack: AckFn) => void;
  'round:ready': (p: Record<string, never>, ack: AckFn) => void;
  'time:sync': (p: { clientTime: number }, ack: AckFn<{ clientTime: number; serverTime: number }>) => void;
}

type Ev<T> = (payload: T & { version: number }) => void;

export interface ServerToClientEvents {
  'room:created': (p: RoomJoinedDto) => void;
  'room:updated': (p: RoomDto) => void;
  'room:player-joined': (p: { seat: number | null; name: string; spectator: boolean }) => void;
  'room:player-left': (p: { seat: number | null; name: string; spectator: boolean; kicked: boolean }) => void;
  'room:host-changed': (p: { hostId: string }) => void;
  'room:closed': (p: { reason: 'expired' | 'empty' | 'kicked' }) => void;
  'game:started': (p: { matchId: string }) => void;
  'game:state': (p: GameStateDto) => void;
  'game:private-hand': (p: PrivateHandDto) => void;
  'game:turn-changed': Ev<Extract<GameEvent, { type: 'turn-changed' }>>;
  'game:card-played': Ev<Extract<GameEvent, { type: 'card-played' }>>;
  'game:cards-drawn': Ev<Extract<GameEvent, { type: 'cards-drawn' }>>;
  'game:color-changed': Ev<Extract<GameEvent, { type: 'color-chosen' }>>;
  'game:penalty-applied': Ev<Extract<GameEvent, { type: 'penalty-applied' | 'penalty-stacked' }>>;
  'game:hands-rotated': Ev<Extract<GameEvent, { type: 'hands-rotated' }>>;
  'game:hands-swapped': Ev<Extract<GameEvent, { type: 'hands-swapped' }>>;
  'game:player-eliminated': Ev<Extract<GameEvent, { type: 'player-eliminated' }>>;
  'game:clash-declared': Ev<Extract<GameEvent, { type: 'clash-declared' }>>;
  'game:clash-caught': Ev<Extract<GameEvent, { type: 'clash-caught' }>>;
  /** Every other engine event (skips, reversals, reveals, reshuffles, challenges, timeouts …). */
  'game:effect': (p: GameEventDto) => void;
  'game:player-disconnected': (p: { seat: number }) => void;
  'game:player-reconnected': (p: { seat: number }) => void;
  'round:finished': Ev<Extract<GameEvent, { type: 'round-finished' }>>;
  'game:finished': (p: MatchResultDto & { version: number }) => void;
  'chat:message': (p: ChatMessageDto) => void;
  'chat:reaction': (p: ReactionDto) => void;
  'rematch:updated': (p: RematchDto | null) => void;
  error: (p: ApiError) => void;
}

/** Socket event name for each engine event type. */
export const EVENT_CHANNEL: Record<GameEvent['type'], keyof ServerToClientEvents> = {
  'round-started': 'game:effect',
  'card-played': 'game:card-played',
  'cards-drawn': 'game:cards-drawn',
  'cards-revealed': 'game:effect',
  'color-chosen': 'game:color-changed',
  skipped: 'game:effect',
  'direction-changed': 'game:effect',
  'penalty-stacked': 'game:penalty-applied',
  'penalty-applied': 'game:penalty-applied',
  'hands-rotated': 'game:hands-rotated',
  'swap-pending': 'game:effect',
  'hands-swapped': 'game:hands-swapped',
  'discarded-all': 'game:effect',
  'challenge-issued': 'game:effect',
  'challenge-result': 'game:effect',
  'hand-revealed': 'game:effect',
  'player-eliminated': 'game:player-eliminated',
  'clash-declared': 'game:clash-declared',
  'clash-caught': 'game:clash-caught',
  'deck-reshuffled': 'game:effect',
  'turn-changed': 'game:turn-changed',
  timeout: 'game:effect',
  'round-finished': 'round:finished',
  'match-finished': 'game:effect',
};

export interface SocketData {
  guestId: string;
  sessionId: string;
  displayName: string;
  roomId: string | null;
}

export type ColorChoice = Color;
