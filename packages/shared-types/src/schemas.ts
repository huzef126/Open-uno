import {
  AI_DIFFICULTIES,
  AVATARS,
  COLORS,
  CUSTOMIZABLE_FIELDS,
  DISPLAY_NAME_MAX,
  DISPLAY_NAME_MIN,
  DISPLAY_NAME_PATTERN,
  GAME_MODES,
  MATCH_FORMATS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  turnTimerSchema,
  PROFILE_COLORS,
  QUICK_CHAT_IDS,
  REACTION_IDS,
  ruleSetSchema,
  sanitizeDisplayName,
  type QuickChatId,
  type ReactionId,
} from '@card-clash/game-config';
import { z } from 'zod';

/** Room codes use an unambiguous alphabet (no 0/O, 1/I/L). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/, 'Room codes are 6 letters or digits.');

export const displayNameSchema = z
  .string()
  .transform(sanitizeDisplayName)
  .pipe(
    z
      .string()
      .min(DISPLAY_NAME_MIN, `Use at least ${DISPLAY_NAME_MIN} characters.`)
      .max(DISPLAY_NAME_MAX)
      .regex(DISPLAY_NAME_PATTERN, 'Use letters, numbers, spaces, dots, dashes or underscores.'),
  );

export const profileInputSchema = z.object({
  displayName: displayNameSchema,
  avatar: z.enum(AVATARS),
  color: z.enum(PROFILE_COLORS),
});
export type ProfileInput = z.infer<typeof profileInputSchema>;

export const colorSchema = z.enum(COLORS);

const customRulesSchema = ruleSetSchema.pick(
  Object.fromEntries(CUSTOMIZABLE_FIELDS.map((f) => [f, true])) as { [K in (typeof CUSTOMIZABLE_FIELDS)[number]]: true },
);

export const roomSettingsInputSchema = z.object({
  mode: z.enum(GAME_MODES),
  maxPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS),
  matchFormat: z.enum(MATCH_FORMATS),
  turnTimerSec: turnTimerSchema,
  allowSpectators: z.boolean(),
  aiDifficulty: z.enum(AI_DIFFICULTIES),
  /** Custom-mode rule overrides; ignored (forced to presets) for Classic and No Mercy. */
  rules: customRulesSchema.partial().default({}),
});
export type RoomSettingsInput = z.infer<typeof roomSettingsInputSchema>;

export const roomCreateSchema = roomSettingsInputSchema.extend({
  bots: z.number().int().min(0).max(MAX_PLAYERS - 1).default(0),
});
export type RoomCreateInput = z.infer<typeof roomCreateSchema>;

export const roomJoinSchema = z.object({
  code: roomCodeSchema,
  asSpectator: z.boolean().default(false),
});

export const seatSchema = z.number().int().min(0).max(MAX_PLAYERS - 1);
export const guestIdSchema = z.string().uuid();

export const roomReadySchema = z.object({ ready: z.boolean() });
export const roomUpdateSettingsSchema = roomSettingsInputSchema.partial();
export const roomAddBotSchema = z.object({ difficulty: z.enum(AI_DIFFICULTIES).optional() });
export const roomRemoveBotSchema = z.object({ seat: seatSchema });
export const roomKickSchema = z.object({ guestId: guestIdSchema });
export const roomTransferHostSchema = z.object({ guestId: guestIdSchema });

/** Every game action carries a client-generated id (idempotency) and the state version it was based on. */
const actionBase = z.object({
  actionId: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/),
  expectedVersion: z.number().int().nonnegative().optional(),
});

export const gamePlaySchema = actionBase.extend({
  cardIds: z.array(z.string().min(1).max(32)).min(1).max(12),
  color: colorSchema.optional(),
  swapTarget: seatSchema.optional(),
});
export const gameColorSchema = actionBase.extend({ color: colorSchema });
export const gameSwapSchema = actionBase.extend({ target: seatSchema });
export const gameCatchSchema = actionBase.extend({ target: seatSchema });
export const gameSimpleActionSchema = actionBase;

export const quickChatSchema = z.object({ id: z.enum(QUICK_CHAT_IDS as [QuickChatId, ...QuickChatId[]]) });
export const reactionSchema = z.object({ id: z.enum(REACTION_IDS as [ReactionId, ...ReactionId[]]) });
export const rematchVoteSchema = z.object({ accept: z.boolean() });
export const reconnectSchema = z.object({ code: roomCodeSchema });
export const spectatorJoinSchema = z.object({ code: roomCodeSchema });

export const leaderboardQuerySchema = z.object({
  period: z.enum(['daily', 'weekly', 'all_time']).default('all_time'),
  scope: z.enum(['all', 'classic', 'no_mercy', 'custom']).default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type LeaderboardQuery = z.infer<typeof leaderboardQuerySchema>;
