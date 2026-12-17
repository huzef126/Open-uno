import { describeCard, isWild, type CardFace, type Color } from '@card-clash/game-config';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { CARD_HEX, Glyph, cardImageName, cornerFontSize } from './card-art';

export { CARD_HEX };

export const SIZES = {
  xs: 'w-7',
  sm: 'w-11',
  md: 'w-[4.2rem]',
  lg: 'w-[5.4rem]',
  xl: 'w-28',
  /** Draw and discard piles: shrink on narrow phones and short landscape screens. */
  pile: 'w-14 min-[400px]:w-[4.2rem] sm:w-[5.4rem] [@media(orientation:portrait)_and_(min-height:740px)]:w-[5rem] [@media(max-height:480px)]:w-12',
  /** Cards in your hand: smaller on short landscape screens so the table keeps some height. */
  hand: 'w-[4.6rem] sm:w-[5.4rem] [@media(max-height:480px)]:w-[3.6rem]',
  /** Fills its parent's width (the hand sizes cards itself). */
  fill: 'w-full',
} as const;
export type CardSize = keyof typeof SIZES;

/** Pre-rendered card image (see scripts/gen-cards.tsx). */
export function cardImage(card?: CardFace | null): string {
  return `/cards/${cardImageName(card)}.webp`;
}

export interface CardViewProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> {
  /** null/undefined renders the card back. */
  card?: CardFace | null;
  size?: CardSize;
  glyphs?: boolean;
  playable?: boolean;
  dimmed?: boolean;
  selected?: boolean;
  /** Colour chosen for a wild already on the discard pile. */
  chosenColor?: Color | null;
}

export const CardView = React.memo(function CardView({
  card,
  size = 'md',
  glyphs = true,
  playable,
  dimmed,
  selected,
  chosenColor,
  className,
  ...rest
}: CardViewProps) {
  const label = card ? describeCard(card) : 'Face-down card';
  const wild = !!card && isWild(card);
  const color = card?.color ?? null;
  const showGlyphs = glyphs && !!color && !!card;
  const fs = card ? cornerFontSize(card) : 0;
  return (
    <div
      role="img"
      aria-label={label + (chosenColor && wild ? `, colour ${chosenColor}` : '')}
      className={cn(
        SIZES[size],
        'relative aspect-[2/3] shrink-0 select-none rounded-[var(--radius-card)] shadow-[var(--shadow-card)] transition-[transform,filter,box-shadow]',
        playable && 'card-playable',
        selected && 'ring-4 ring-white',
        dimmed && 'brightness-[0.7]',
        className,
      )}
      {...rest}
    >
      <img src={cardImage(card)} alt="" draggable={false} decoding="async" className="pointer-events-none block size-full" />
      {(showGlyphs || (chosenColor && wild)) && (
        <svg viewBox="0 0 120 180" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
          {showGlyphs &&
            [
              { x: 12, y: 10, rot: 0 },
              { x: 108, y: 170, rot: 180 },
            ].map(({ x, y, rot }) => (
              <g key={rot} transform={`rotate(${rot} ${x} ${y})`}>
                <Glyph color={color} x={x + 8} y={y + fs + 10} s={6} />
              </g>
            ))}
          {chosenColor && wild && (
            // The colour picked for a wild: a thick frame plus a banner, so nobody misses it.
            <g>
              <rect x="9" y="9" width="102" height="162" rx="7" fill="none" stroke={CARD_HEX[chosenColor]} strokeWidth="7" />
              <rect x="9" y="138" width="102" height="30" rx="6" fill={CARD_HEX[chosenColor]} />
              <text x={60} y={159} textAnchor="middle" fontSize="17" fontWeight={900} fill={chosenColor === 'yellow' ? '#1a1300' : 'white'} letterSpacing={1}>
                {chosenColor.toUpperCase()}
              </text>
              {glyphs && <Glyph color={chosenColor} x={98} y={26} s={7} />}
            </g>
          )}
        </svg>
      )}
    </div>
  );
});
