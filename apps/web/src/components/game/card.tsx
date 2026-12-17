import { describeCard, isWild, type CardFace, type CardKind, type Color } from '@card-clash/game-config';
import * as React from 'react';
import { cn } from '@/lib/utils';

/** Flat, bright card colours. */
export const CARD_HEX: Record<Color, string> = {
  red: '#e2313b',
  blue: '#1d6fd1',
  green: '#2c9a45',
  yellow: '#f3bd0c',
};
/** Darker tone of each colour, used for the centre diamond. */
const CARD_DEEP: Record<Color, string> = {
  red: '#b81f2a',
  blue: '#1556a6',
  green: '#1f7934',
  yellow: '#d39c00',
};
const WILD_BG = '#17161c';
/** Outline and drop-shadow ink for the chunky white numbers and icons. */
const INK = '#16151b';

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

const CX = 60;
const CY = 90;

/** Colour-blind support: every colour also has a shape. */
function Glyph({ color, x, y, s = 9 }: { color: Color; x: number; y: number; s?: number }) {
  const p = { fill: 'white', stroke: INK, strokeWidth: 1.6, paintOrder: 'stroke' as const };
  switch (color) {
    case 'red':
      return <path d={`M${x} ${y - s} L${x + s} ${y + s * 0.8} L${x - s} ${y + s * 0.8} Z`} {...p} />;
    case 'blue':
      return <circle cx={x} cy={y} r={s * 0.9} {...p} />;
    case 'green':
      return <rect x={x - s * 0.8} y={y - s * 0.8} width={s * 1.6} height={s * 1.6} {...p} />;
    case 'yellow': {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const r = i % 2 ? s * 0.45 : s;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        return `${x + r * Math.cos(a)},${y + r * Math.sin(a)}`;
      }).join(' ');
      return <polygon points={pts} {...p} />;
    }
  }
}

function cornerLabel(card: CardFace): string | null {
  switch (card.kind) {
    case 'number':
      return String(card.value);
    case 'skip':
      return '⊘';
    case 'reverse':
      return '⇄';
    case 'draw2':
      return '+2';
    case 'draw4':
    case 'wild_draw4':
    case 'wild_reverse_draw4':
      return '+4';
    case 'wild_draw6':
      return '+6';
    case 'wild_draw10':
      return '+10';
    case 'skip_all':
      return '⊘⊘';
    case 'discard_all':
      return 'ALL';
    case 'wild_roulette':
      return '?';
    case 'wild':
      return null;
  }
}

/**
 * Draws its children twice: a solid dark copy offset down-right (the drop shadow), then the white copy.
 * Children paint with `currentColor` and outline with INK.
 */
function Chunky({ children, offset = 3 }: { children: React.ReactNode; offset?: number }) {
  return (
    <>
      <g transform={`translate(${offset} ${offset})`} color={INK}>
        {children}
      </g>
      <g color="white">{children}</g>
    </>
  );
}

function ChunkyText({ text, size, x = CX, y = CY, outline = 5 }: { text: string; size: number; x?: number; y?: number; outline?: number }) {
  return (
    <Chunky offset={size > 40 ? 4 : 3}>
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={size}
        fontWeight={900}
        fontStyle="italic"
        fill="currentColor"
        stroke={INK}
        strokeWidth={outline}
        strokeLinejoin="round"
        paintOrder="stroke"
        letterSpacing={-1.5}
      >
        {text}
      </text>
    </Chunky>
  );
}

/** Upright diamond with rounded points, centred on the card. */
const DIAMOND = { hw: 43, hh: 62 };
function diamondPath(cx = CX, cy = CY, hw = DIAMOND.hw, hh = DIAMOND.hh, r = 0.16) {
  // Rounded rhombus: straight edges with short quadratic curves at each point.
  const pts = [
    [cx, cy - hh],
    [cx + hw, cy],
    [cx, cy + hh],
    [cx - hw, cy],
  ] as const;
  const lerp = (a: readonly number[], b: readonly number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];
  let d = '';
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4]!;
    const cur = pts[i]!;
    const next = pts[(i + 1) % 4]!;
    const a = lerp(cur, prev, r);
    const b = lerp(cur, next, r);
    d += `${i === 0 ? 'M' : 'L'}${a[0]} ${a[1]} Q${cur[0]} ${cur[1]} ${b[0]} ${b[1]} `;
  }
  return d + 'Z';
}

/** Four-colour diamond used on every wild card. */
function WildDiamond({ uid, hw = DIAMOND.hw, hh = DIAMOND.hh, cx = CX, cy = CY }: { uid: string; hw?: number; hh?: number; cx?: number; cy?: number }) {
  const d = diamondPath(cx, cy, hw, hh);
  const id = `wd-${uid}-${cx}-${cy}`;
  const top = `${cx},${cy - hh - 2}`;
  const right = `${cx + hw + 2},${cy}`;
  const bottom = `${cx},${cy + hh + 2}`;
  const left = `${cx - hw - 2},${cy}`;
  const c = `${cx},${cy}`;
  return (
    <g>
      <defs>
        <clipPath id={id}>
          <path d={d} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <polygon points={`${c} ${left} ${top}`} fill={CARD_HEX.red} />
        <polygon points={`${c} ${top} ${right}`} fill={CARD_HEX.blue} />
        <polygon points={`${c} ${right} ${bottom}`} fill={CARD_HEX.yellow} />
        <polygon points={`${c} ${bottom} ${left}`} fill={CARD_HEX.green} />
      </g>
      <path d={d} fill="none" stroke="white" strokeWidth={hw > 20 ? 3 : 1.5} />
    </g>
  );
}

function SkipIcon({ r = 22, cx = CX, cy = CY }: { r?: number; cx?: number; cy?: number }) {
  const shape = (stroke: string, w: number) => (
    <g fill="none" stroke={stroke} strokeWidth={w} strokeLinecap="round">
      <circle cx={cx} cy={cy} r={r} />
      <line x1={cx - r * 0.68} y1={cy + r * 0.68} x2={cx + r * 0.68} y2={cy - r * 0.68} />
    </g>
  );
  return (
    <Chunky>
      {shape(INK, 14)}
      {shape('currentColor', 8)}
    </Chunky>
  );
}

function ReverseIcon() {
  return (
    <Chunky>
      <g fill="currentColor" stroke={INK} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke" transform={`translate(${CX} ${CY}) scale(0.95) translate(-60 -86)`}>
        <path d="M44 98 L44 74 Q44 66 52 66 L72 66 L72 58 L86 72 L72 86 L72 78 L56 78 L56 98 Z" />
        <path d="M76 82 L76 106 Q76 114 68 114 L48 114 L48 122 L34 108 L48 94 L48 102 L64 102 L64 82 Z" transform="translate(0 -14)" />
      </g>
    </Chunky>
  );
}

/** A fan of small blank cards (Discard All). */
function CardFan() {
  return (
    <Chunky>
      <g fill="currentColor" stroke={INK} strokeWidth={3.5} strokeLinejoin="round">
        {[-22, 0, 22].map((rot) => (
          <rect key={rot} x={CX - 11} y={CY - 22} width={22} height={34} rx={4} transform={`rotate(${rot} ${CX} ${CY + 24})`} />
        ))}
      </g>
    </Chunky>
  );
}

/** Caption under the diamond. */
function Caption({ text }: { text: string }) {
  return (
    <text
      x={CX}
      y={133}
      textAnchor="middle"
      fontSize="11"
      fontWeight={900}
      fill="white"
      stroke={INK}
      strokeWidth="3.5"
      strokeLinejoin="round"
      paintOrder="stroke"
      letterSpacing={0.5}
    >
      {text}
    </text>
  );
}

/** Centre artwork. */
function CenterArt({ card, uid }: { card: CardFace; uid: string }) {
  const k: CardKind = card.kind;
  switch (k) {
    case 'number': {
      const n = String(card.value);
      return (
        <g>
          <ChunkyText text={n} size={74} />
          {(card.value === 6 || card.value === 9) && (
            <Chunky>
              <rect x={CX - 13} y={CY + 30} width={26} height={6} rx={3} fill="currentColor" stroke={INK} strokeWidth={3} paintOrder="stroke" />
            </Chunky>
          )}
        </g>
      );
    }
    case 'skip':
      return <SkipIcon />;
    case 'skip_all':
      return (
        <g>
          <SkipIcon r={11} cx={CX - 15} cy={CY - 4} />
          <SkipIcon r={11} cx={CX + 15} cy={CY - 4} />
          <Caption text="EVERYONE" />
        </g>
      );
    case 'reverse':
      return <ReverseIcon />;
    case 'draw2':
      return <ChunkyText text="+2" size={50} />;
    case 'draw4':
      return <ChunkyText text="+4" size={50} />;
    case 'discard_all':
      return (
        <g>
          <g transform="translate(0 -6)">
            <CardFan />
          </g>
          <Caption text="DISCARD ALL" />
        </g>
      );
    case 'wild':
      return <WildDiamond uid={uid} />;
    case 'wild_draw4':
      return (
        <g>
          <WildDiamond uid={uid} />
          <ChunkyText text="+4" size={46} />
        </g>
      );
    case 'wild_reverse_draw4':
      return (
        <g>
          <WildDiamond uid={uid} />
          <ChunkyText text="+4" size={42} y={CY - 8} />
          <Caption text="⇄ REVERSE" />
        </g>
      );
    case 'wild_draw6':
      return (
        <g>
          <WildDiamond uid={uid} />
          <ChunkyText text="+6" size={46} />
        </g>
      );
    case 'wild_draw10':
      return (
        <g>
          <WildDiamond uid={uid} />
          <ChunkyText text="+10" size={38} />
        </g>
      );
    case 'wild_roulette':
      return (
        <g>
          <WildDiamond uid={uid} />
          <ChunkyText text="?" size={50} y={CY - 6} />
          <Caption text="ROULETTE" />
        </g>
      );
  }
}

/** Original card back: dark body, red-to-gold diamond emblem with a lightning bolt. */
function CardBack({ uid }: { uid: string }) {
  return (
    <g>
      <defs>
        <pattern id={`st-${uid}`} width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="5" height="12" fill="rgb(255 255 255 / 0.05)" />
        </pattern>
        <linearGradient id={`em-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f5c542" />
          <stop offset="1" stopColor="#e2313b" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="108" height="168" rx="9" fill={WILD_BG} />
      <rect x="6" y="6" width="108" height="168" rx="9" fill={`url(#st-${uid})`} />
      <path d={diamondPath(CX, CY, 40, 58)} fill={`url(#em-${uid})`} stroke="white" strokeWidth="3" />
      <Chunky>
        <path d="M68 56 L46 96 L60 96 L52 126 L76 84 L62 84 Z" fill="currentColor" stroke={INK} strokeWidth={3.5} strokeLinejoin="round" paintOrder="stroke" />
      </Chunky>
      <text x={CX} y="166" textAnchor="middle" fontSize="11" fontWeight={900} fill="white" letterSpacing={2}>
        CARD CLASH
      </text>
    </g>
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

export function CardView({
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
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const label = card ? describeCard(card) : 'Face-down card';
  const wild = !!card && isWild(card);
  const bg = card?.color ? CARD_HEX[card.color] : WILD_BG;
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
      <svg viewBox="0 0 120 180" className="block size-full" aria-hidden="true">
        {/* Thick white border. */}
        <rect x="1" y="1" width="118" height="178" rx="12" fill="white" />
        {card ? (
          <>
            <rect x="7" y="7" width="106" height="166" rx="8" fill={bg} />
            {card.color && <path d={diamondPath()} fill={CARD_DEEP[card.color]} />}
            <CenterArt card={card} uid={uid} />
            {/* Big corner index: the only part you see of an overlapped card in your hand. */}
            {[
              { x: 12, y: 10, rot: 0 },
              { x: 108, y: 170, rot: 180 },
            ].map(({ x, y, rot }) => {
              const text = cornerLabel(card);
              const fs = !text ? 0 : text.length >= 3 ? 18 : text.length === 2 ? 23 : 30;
              return (
                <g key={rot} transform={`rotate(${rot} ${x} ${y})`}>
                  {text ? (
                    <Chunky offset={2}>
                      <text
                        x={x}
                        y={y + fs * 0.82}
                        fontSize={fs}
                        fontWeight={900}
                        fontStyle="italic"
                        fill="currentColor"
                        stroke={INK}
                        strokeWidth="3.5"
                        strokeLinejoin="round"
                        paintOrder="stroke"
                        letterSpacing={-1}
                      >
                        {text}
                      </text>
                    </Chunky>
                  ) : (
                    <WildDiamond uid={`${uid}c${rot}`} cx={x + 9} cy={y + 14} hw={9} hh={13} />
                  )}
                  {glyphs && card.color && <Glyph color={card.color} x={x + 8} y={y + fs + 10} s={6} />}
                </g>
              );
            })}
            {chosenColor && wild && (
              // The colour picked for a wild: a thick frame plus a banner, so nobody misses it.
              <g>
                <rect x="9" y="9" width="102" height="162" rx="7" fill="none" stroke={CARD_HEX[chosenColor]} strokeWidth="7" />
                <rect x="9" y="138" width="102" height="30" rx="6" fill={CARD_HEX[chosenColor]} />
                <text
                  x={CX}
                  y={159}
                  textAnchor="middle"
                  fontSize="17"
                  fontWeight={900}
                  fill={chosenColor === 'yellow' ? '#1a1300' : 'white'}
                  letterSpacing={1}
                >
                  {chosenColor.toUpperCase()}
                </text>
                {glyphs && <Glyph color={chosenColor} x={98} y={26} s={7} />}
              </g>
            )}
          </>
        ) : (
          <CardBack uid={uid} />
        )}
      </svg>
    </div>
  );
}
