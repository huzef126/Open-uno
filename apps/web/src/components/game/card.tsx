'use client';

import { describeCard, isWild, type CardFace, type Color } from '@card-clash/game-config';
import { motion } from 'motion/react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { CARD_HEX, CREAM, CX, CY, Glyph, HEX_R, WILD_SLICE_ORDER, WildCenterText, cardImageName, cornerFontSize, hexPath } from './card-art';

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

/** One pie slice of the wild hexagon, from angle a0 to a1 (degrees, clockwise from 3 o'clock). */
function slicePath(a0: number, a1: number, r = HEX_R + 8) {
  const p = (a: number) => `${(CX + r * Math.cos((a * Math.PI) / 180)).toFixed(2)} ${(CY + r * Math.sin((a * Math.PI) / 180)).toFixed(2)}`;
  return `M${CX} ${CY} L${p(a0)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p(a1)} Z`;
}

/**
 * The colour chosen for a wild, shown on the card itself: the hexagon is cut into one slice per colour,
 * and the chosen colour sweeps into every slice in turn, then the hexagon gives a little pop.
 */
function WildColorFill({ card, color }: { card: CardFace; color: Color }) {
  const clip = `wf-${React.useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const n = WILD_SLICE_ORDER.length;
  const span = 360 / n;
  const hex = hexPath();
  const last = 0.25 + (n - 1) * 0.2 + 0.4;
  return (
    <motion.g
      style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      animate={{ scale: [1, 1, 1.1, 1] }}
      transition={{ duration: last + 0.45, times: [0, last / (last + 0.45), (last + 0.2) / (last + 0.45), 1] }}
    >
      <defs>
        <clipPath id={clip}>
          <path d={hex} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        {WILD_SLICE_ORDER.map((c, i) => (
          <motion.path
            key={c}
            d={slicePath(180 + i * span, 180 + (i + 1) * span)}
            initial={{ fill: CARD_HEX[c] }}
            animate={{ fill: CARD_HEX[color] }}
            transition={{ delay: 0.25 + i * 0.2, duration: 0.4, ease: 'easeInOut' }}
          />
        ))}
        {/* The cuts between slices: visible while the colours change, then they fade into one colour. */}
        {WILD_SLICE_ORDER.map((c, i) => {
          const a = ((180 + i * span) * Math.PI) / 180;
          return (
            <motion.line
              key={`cut-${c}`}
              x1={CX}
              y1={CY}
              x2={CX + (HEX_R + 8) * Math.cos(a)}
              y2={CY + (HEX_R + 8) * Math.sin(a)}
              stroke={CREAM}
              strokeWidth={2.5}
              initial={{ opacity: 0.9 }}
              animate={{ opacity: 0 }}
              transition={{ delay: last, duration: 0.4 }}
            />
          );
        })}
        <path d={hexPath(CX, CY, HEX_R * 0.62)} fill="white" opacity={0.12} />
      </g>
      <path d={hex} fill="none" stroke={CREAM} strokeWidth={3} />
      <WildCenterText card={card} />
    </motion.g>
  );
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
          {chosenColor && wild && card && <WildColorFill key={chosenColor} card={card} color={chosenColor} />}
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
