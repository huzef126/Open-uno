/** Guest profile, quick-chat and reaction constants shared by the web app and the game server. */

export const AVATARS = [
  'fox',
  'owl',
  'cat',
  'panda',
  'tiger',
  'frog',
  'bear',
  'koala',
  'penguin',
  'shark',
  'dragon',
  'robot',
] as const;
export type AvatarId = (typeof AVATARS)[number];

export const PROFILE_COLORS = ['crimson', 'amber', 'emerald', 'sky', 'violet', 'rose', 'teal', 'slate'] as const;
export type ProfileColor = (typeof PROFILE_COLORS)[number];

export const PROFILE_COLOR_HEX: Record<ProfileColor, string> = {
  crimson: '#EF4444',
  amber: '#F59E0B',
  emerald: '#10B981',
  sky: '#0EA5E9',
  violet: '#8B5CF6',
  rose: '#F43F5E',
  teal: '#14B8A6',
  slate: '#64748B',
};

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 16;
/** Letters (any script), digits, space, underscore, hyphen, dot. */
export const DISPLAY_NAME_PATTERN = /^[\p{L}\p{N} _.-]+$/u;

export function sanitizeDisplayName(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, DISPLAY_NAME_MAX);
}

export const QUICK_CHAT = {
  good_luck: 'Good luck!',
  nice_move: 'Nice move!',
  well_played: 'Well played!',
  your_turn: 'Your turn!',
  close_one: 'That was close!',
  no_way: 'No way!',
  good_game: 'Good game!',
  oops: 'Oops!',
  clash: 'CLASH!',
  revenge: 'Revenge time!',
  no_mercy: 'No Mercy!',
} as const;
export type QuickChatId = keyof typeof QUICK_CHAT;
export const QUICK_CHAT_IDS = Object.keys(QUICK_CHAT) as QuickChatId[];

export const REACTIONS = {
  laugh: '😂',
  fire: '🔥',
  shock: '😱',
  cool: '😎',
  angry: '😤',
  clap: '👏',
  cry: '😭',
  heart: '❤️',
} as const;
export type ReactionId = keyof typeof REACTIONS;
export const REACTION_IDS = Object.keys(REACTIONS) as ReactionId[];

export const BOT_NAMES = [
  'Ace',
  'Blitz',
  'Comet',
  'Dash',
  'Echo',
  'Flare',
  'Glitch',
  'Hex',
  'Jinx',
  'Kodo',
  'Nova',
  'Pixel',
  'Rook',
  'Sable',
  'Vex',
  'Zip',
] as const;
