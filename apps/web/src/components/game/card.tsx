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
/** Darker tone of each colour: the bottom of the body gradient. */
const CARD_DEEP: Record<Color, string> = {
  red: '#a8182a',
  blue: '#124c96',
  green: '#1a6b2e',
  yellow: '#c98a00',
};
/** Lighter tone of each colour: the top of the body gradient. */
const CARD_LIGHT: Record<Color, string> = {
  red: '#f25a5f',
  blue: '#4a90e6',
  green: '#4cb862',
  yellow: '#ffd54a',
};
/** Colour of the big centre symbol on the cream badge (yellow is darkened so it reads on cream). */
const CARD_FG: Record<Color, string> = {
  red: '#e2313b',
  blue: '#1d6fd1',
  green: '#2c9a45',
  yellow: '#f0a800',
};
const WILD_TOP = '#2c2a35';
const WILD_BOTTOM = '#0f0e13';
/** Cream used for the rim and the centre badge. */
const CREAM = '#fff6e3';
/** Outline and drop-shadow ink for the chunky numbers and icons. */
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
/** Radius (centre to point) of the centre hexagon badge. */
const HEX_R = 50;

/** Fill colour of chunky art: white on wilds, the card's colour on the cream badge. */
const FgContext = React.createContext('white');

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
 * Draws its children twice: a solid dark copy offset down-right (the drop shadow), then the coloured copy.
 * Children paint with `currentColor` and outline with INK.
 */
function Chunky({ children, offset = 3, fg }: { children: React.ReactNode; offset?: number; fg?: string }) {
  const ctx = React.useContext(FgContext);
  return (
    <>
      <g transform={`translate(${offset} ${offset})`} color={INK}>
        {children}
      </g>
      <g color={fg ?? ctx}>{children}</g>
    </>
  );
}

function ChunkyText({
  text,
  size,
  x = CX,
  y = CY,
  outline = 5,
  fg,
}: {
  text: string;
  size: number;
  x?: number;
  y?: number;
  outline?: number;
  fg?: string;
}) {
  return (
    <Chunky offset={size > 40 ? 4 : 3} fg={fg}>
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

/** Pointy-top hexagon with softly rounded corners. */
function hexPath(cx = CX, cy = CY, r = HEX_R, round = 0.14) {
  const pts = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });
  const lerp = (a: readonly [number, number], b: readonly [number, number], t: number) =>
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as const;
  let d = '';
  for (let i = 0; i < 6; i++) {
    const prev = pts[(i + 5) % 6]!;
    const cur = pts[i]!;
    const next = pts[(i + 1) % 6]!;
    const a = lerp(cur, prev, round);
    const b = lerp(cur, next, round);
    d += `${i === 0 ? 'M' : 'L'}${a[0].toFixed(2)} ${a[1].toFixed(2)} Q${cur[0].toFixed(2)} ${cur[1].toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)} `;
  }
  return d + 'Z';
}

/** Cream hexagon badge behind the art of every coloured card, with a soft offset shadow. */
function Badge() {
  return (
    <g>
      <path d={hexPath(CX + 3, CY + 4)} fill={INK} opacity={0.35} />
      <path d={hexPath()} fill={CREAM} stroke={INK} strokeWidth={3} />
      <path d={hexPath(CX, CY, HEX_R - 6)} fill="none" stroke={INK} strokeOpacity={0.12} strokeWidth={1.5} />
    </g>
  );
}

/** Four-colour hexagon used on every wild card. */
function WildHex({ uid, r = HEX_R, cx = CX, cy = CY }: { uid: string; r?: number; cx?: number; cy?: number }) {
  const d = hexPath(cx, cy, r);
  const id = `wh-${uid}-${cx}-${cy}`;
  const e = r + 4;
  const c = `${cx},${cy}`;
  const big = r > 20;
  return (
    <g>
      <defs>
        <clipPath id={id}>
          <path d={d} />
        </clipPath>
      </defs>
      {big && <path d={hexPath(cx + 3, cy + 4, r)} fill="black" opacity={0.45} />}
      <g clipPath={`url(#${id})`}>
        <polygon points={`${c} ${cx - e},${cy} ${cx - e},${cy - e} ${cx},${cy - e}`} fill={CARD_HEX.red} />
        <polygon points={`${c} ${cx},${cy - e} ${cx + e},${cy - e} ${cx + e},${cy}`} fill={CARD_HEX.blue} />
        <polygon points={`${c} ${cx + e},${cy} ${cx + e},${cy + e} ${cx},${cy + e}`} fill={CARD_HEX.yellow} />
        <polygon points={`${c} ${cx},${cy + e} ${cx - e},${cy + e} ${cx - e},${cy}`} fill={CARD_HEX.green} />
        {big && <path d={hexPath(cx, cy, r * 0.62)} fill="white" opacity={0.12} />}
      </g>
      <path d={d} fill="none" stroke={CREAM} strokeWidth={big ? 3 : 1.5} />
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
      <g fill="currentColor" stroke={INK} strokeWidth={4} strokeLinejoin="round" paintOrder="stroke" transform={`translate(${CX} ${CY}) scale(0.9) translate(-60 -86)`}>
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
          <rect key={rot} x={CX - 10} y={CY - 20} width={20} height={31} rx={4} transform={`rotate(${rot} ${CX} ${CY + 22})`} />
        ))}
      </g>
    </Chunky>
  );
}

/** Small label on an ink pill, in the lower part of the badge. */
function Caption({ text }: { text: string }) {
  const est = text.length * 5.9;
  const w = Math.min(est, 58);
  const y = CY + 29;
  return (
    <g>
      <rect x={CX - w / 2 - 5} y={y - 7.5} width={w + 10} height={15} rx={7.5} fill={INK} />
      <text
        x={CX}
        y={y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="9.5"
        fontWeight={900}
        fill="white"
        letterSpacing={0.6}
        {...(est > 58 ? { textLength: w, lengthAdjust: 'spacingAndGlyphs' as const } : {})}
      >
        {text}
      </text>
    </g>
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
          <ChunkyText text={n} size={72} y={CY - 2} />
          {(card.value === 6 || card.value === 9) && (
            <Chunky>
              <rect x={CX - 12} y={CY + 27} width={24} height={6} rx={3} fill="currentColor" stroke={INK} strokeWidth={3} paintOrder="stroke" />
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
          <SkipIcon r={11} cx={CX - 14} cy={CY - 8} />
          <SkipIcon r={11} cx={CX + 14} cy={CY - 8} />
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
          <g transform="translate(0 -10)">
            <CardFan />
          </g>
          <Caption text="DISCARD ALL" />
        </g>
      );
    case 'wild':
      return <WildHex uid={uid} />;
    case 'wild_draw4':
      return (
        <g>
          <WildHex uid={uid} />
          <ChunkyText text="+4" size={46} />
        </g>
      );
    case 'wild_reverse_draw4':
      return (
        <g>
          <WildHex uid={uid} />
          <ChunkyText text="+4" size={42} y={CY - 8} />
          <Caption text="⇄ REVERSE" />
        </g>
      );
    case 'wild_draw6':
      return (
        <g>
          <WildHex uid={uid} />
          <ChunkyText text="+6" size={46} />
        </g>
      );
    case 'wild_draw10':
      return (
        <g>
          <WildHex uid={uid} />
          <ChunkyText text="+10" size={38} />
        </g>
      );
    case 'wild_roulette':
      return (
        <g>
          <WildHex uid={uid} />
          <ChunkyText text="?" size={50} y={CY - 8} />
          <Caption text="ROULETTE" />
        </g>
      );
  }
}

/** Card body: vertical gradient plus faint diagonal "clash" stripes. */
function Body({ uid, top, bottom }: { uid: string; top: string; bottom: string }) {
  return (
    <g>
      <defs>
        <linearGradient id={`bg-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
        <pattern id={`st-${uid}`} width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
          <rect width="5" height="14" fill="rgb(255 255 255 / 0.08)" />
        </pattern>
      </defs>
      <rect x="6" y="6" width="108" height="168" rx="8" fill={`url(#bg-${uid})`} />
      <rect x="6" y="6" width="108" height="168" rx="8" fill={`url(#st-${uid})`} />
      <rect x="9.5" y="9.5" width="101" height="161" rx="5.5" fill="none" stroke="white" strokeOpacity={0.35} strokeWidth={1} />
    </g>
  );
}

/** Original card back: dark striped body, four-colour hexagon emblem with a lightning bolt, wordmark. */
function CardBack({ uid }: { uid: string }) {
  return (
    <g>
      <Body uid={uid} top={WILD_TOP} bottom={WILD_BOTTOM} />
      <WildHex uid={`${uid}b`} r={44} cy={84} />
      <path d={hexPath(CX, 84, 31)} fill={INK} stroke={CREAM} strokeWidth={2} />
      <Chunky fg={CREAM}>
        <path
          d="M66 60 L47 88 L58 88 L52 110 L73 80 L62 80 Z"
          fill="currentColor"
          stroke={INK}
          strokeWidth={3.5}
          strokeLinejoin="round"
          paintOrder="stroke"
        />
      </Chunky>
      <text x={CX} y="155" textAnchor="middle" fontSize="12" fontWeight={900} fontStyle="italic" fill={CREAM} letterSpacing={2}>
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
  const color = card?.color ?? null;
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
        {/* Cream rim with a fine ink edge. */}
        <rect x="1" y="1" width="118" height="178" rx="12" fill={CREAM} stroke={INK} strokeOpacity={0.6} strokeWidth={1.5} />
        {card ? (
          <>
            <Body uid={uid} top={color ? CARD_LIGHT[color] : WILD_TOP} bottom={color ? CARD_DEEP[color] : WILD_BOTTOM} />
            {color && <Badge />}
            <FgContext.Provider value={color ? CARD_FG[color] : 'white'}>
              <CenterArt card={card} uid={uid} />
            </FgContext.Provider>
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
                    <Chunky offset={2} fg="white">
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
                    <WildHex uid={`${uid}c${rot}`} cx={x + 9} cy={y + 14} r={11} />
                  )}
                  {glyphs && color && <Glyph color={color} x={x + 8} y={y + fs + 10} s={6} />}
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
