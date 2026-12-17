import { PROFILE_COLOR_HEX, type ProfileColor } from '@card-clash/game-config';
import { AVATAR_EMOJI } from '@/game/describe';
import { cn } from '@/lib/utils';

export function profileHex(color: string): string {
  return PROFILE_COLOR_HEX[color as ProfileColor] ?? '#64748b';
}

export function Avatar({
  avatar,
  color,
  size = 44,
  className,
  label,
  framed = false,
}: {
  avatar: string;
  color: string;
  size?: number;
  className?: string;
  label?: string;
  /** Rounded-square portrait with a thick coloured frame (used at the game table). */
  framed?: boolean;
}) {
  const bg = profileHex(color);
  return (
    <div
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('grid shrink-0 place-items-center', framed ? 'rounded-[28%]' : 'rounded-full ring-2 ring-white/80', className)}
      style={{
        width: size,
        height: size,
        fontSize: size * (framed ? 0.5 : 0.55),
        background: framed
          ? `radial-gradient(circle at 50% 35%, color-mix(in srgb, ${bg} 55%, #fff), ${bg} 55%, color-mix(in srgb, ${bg} 55%, #000))`
          : `radial-gradient(circle at 35% 30%, ${bg}, #0006)`,
        boxShadow: framed
          ? `inset 0 0 0 ${Math.max(3, size * 0.07)}px #fff, inset 0 -${size * 0.12}px ${size * 0.2}px rgb(0 0 0 / 0.3), 0 4px 0 rgb(0 0 0 / 0.35), 0 0 0 ${Math.max(2, size * 0.05)}px ${bg}`
          : undefined,
      }}
    >
      <span className="leading-none drop-shadow-[0_2px_1px_rgb(0_0_0_/_0.35)]">{AVATAR_EMOJI[avatar] ?? '🙂'}</span>
    </div>
  );
}
