import { describe, expect, it } from 'vitest';
import {
  displayNameSchema,
  gamePlaySchema,
  profileInputSchema,
  quickChatSchema,
  roomCodeSchema,
  roomCreateSchema,
} from './schemas';

describe('payload schemas', () => {
  it('normalises and validates room codes', () => {
    expect(roomCodeSchema.parse(' abc234 ')).toBe('ABC234');
    expect(roomCodeSchema.safeParse('ABC10O').success).toBe(false);
    expect(roomCodeSchema.safeParse('ABCDE').success).toBe(false);
  });

  it('sanitises display names', () => {
    expect(displayNameSchema.parse('  Ana   María ')).toBe('Ana María');
    expect(displayNameSchema.safeParse('<script>').success).toBe(false);
    expect(displayNameSchema.safeParse('a').success).toBe(false);
    expect(displayNameSchema.parse('x'.repeat(40))).toHaveLength(16);
  });

  it('validates profiles against known avatars and colours', () => {
    expect(profileInputSchema.safeParse({ displayName: 'Sam', avatar: 'fox', color: 'sky' }).success).toBe(true);
    expect(profileInputSchema.safeParse({ displayName: 'Sam', avatar: 'unicorn', color: 'sky' }).success).toBe(false);
  });

  it('only allows predefined quick chat ids (no free text)', () => {
    expect(quickChatSchema.safeParse({ id: 'good_game' }).success).toBe(true);
    expect(quickChatSchema.safeParse({ id: 'hello there' }).success).toBe(false);
  });

  it('requires an action id on game actions', () => {
    expect(gamePlaySchema.safeParse({ cardIds: ['abc'] }).success).toBe(false);
    expect(gamePlaySchema.safeParse({ actionId: 'a1b2c3d4e5', cardIds: ['abc'] }).success).toBe(true);
    expect(gamePlaySchema.safeParse({ actionId: 'a1b2c3d4e5', cardIds: [] }).success).toBe(false);
  });

  it('room creation defaults and bounds', () => {
    const r = roomCreateSchema.parse({
      mode: 'classic',
      maxPlayers: 4,
      matchFormat: 'single',
      turnTimerSec: 20,
      allowSpectators: true,
      aiDifficulty: 'medium',
    });
    expect(r.bots).toBe(0);
    expect(r.rules).toEqual({});
    expect(roomCreateSchema.safeParse({ ...r, maxPlayers: 7 }).success).toBe(false);
  });
});
