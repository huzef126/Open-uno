'use client';

import { COLOR_LABELS, type Card } from '@card-clash/game-config';
import type { PublicGameView, PublicPlayerView } from '@card-clash/game-engine';
import { Bot, Skull, WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';
import { Avatar, profileHex } from './avatar';
import { CARD_HEX, CardView } from './card';
import { cardLayoutId } from './hand';

export interface SeatPos {
  x: number;
  y: number;
}

/** The centre of the piles, in percent of the table area (also where effects start). */
export const PILE_CENTER = { x: 50, y: 47 } as const;

/** Opponent positions (percent of the table area), ordered by play order starting with the next seat. */
export const SEAT_LAYOUTS: Record<number, SeatPos[]> = {
  0: [],
  1: [{ x: 50, y: 11 }],
  2: [
    { x: 20, y: 14 },
    { x: 80, y: 14 },
  ],
  3: [
    { x: 11, y: 42 },
    { x: 50, y: 10 },
    { x: 89, y: 42 },
  ],
  4: [
    { x: 10, y: 50 },
    { x: 28, y: 11 },
    { x: 72, y: 11 },
    { x: 90, y: 50 },
  ],
  5: [
    { x: 9, y: 60 },
    { x: 14, y: 21 },
    { x: 50, y: 9 },
    { x: 86, y: 21 },
    { x: 91, y: 60 },
  ],
};

/**
 * Tall portrait screens (phones held upright): the table is much taller than wide, so side opponents sit
 * lower and the whole height is used instead of crowding the top.
 */
export const PORTRAIT_SEAT_LAYOUTS: Record<number, SeatPos[]> = {
  0: [],
  1: [{ x: 50, y: 12 }],
  2: [
    { x: 20, y: 16 },
    { x: 80, y: 16 },
  ],
  3: [
    { x: 13, y: 68 },
    { x: 50, y: 11 },
    { x: 87, y: 68 },
  ],
  4: [
    { x: 13, y: 70 },
    { x: 20, y: 18 },
    { x: 80, y: 18 },
    { x: 87, y: 70 },
  ],
  5: [
    { x: 12, y: 74 },
    { x: 14, y: 38 },
    { x: 50, y: 10 },
    { x: 86, y: 38 },
    { x: 88, y: 74 },
  ],
};

/**
 * Short landscape screens (phones on their side): the table area is only ~130px tall, so opponents sit in
 * two columns either side of the piles. Index = opponent count; 6 is the spectator view (everyone).
 */
export const SHORT_SEAT_LAYOUTS: Record<number, SeatPos[]> = {
  0: [],
  1: [{ x: 14, y: 30 }],
  2: [
    { x: 14, y: 30 },
    { x: 86, y: 30 },
  ],
  3: [
    { x: 14, y: 72 },
    { x: 14, y: 25 },
    { x: 86, y: 25 },
  ],
  4: [
    { x: 14, y: 72 },
    { x: 14, y: 25 },
    { x: 86, y: 25 },
    { x: 86, y: 72 },
  ],
  5: [
    { x: 13, y: 82 },
    { x: 13, y: 50 },
    { x: 13, y: 18 },
    { x: 87, y: 25 },
    { x: 87, y: 72 },
  ],
  6: [
    { x: 13, y: 82 },
    { x: 13, y: 50 },
    { x: 13, y: 18 },
    { x: 87, y: 18 },
    { x: 87, y: 50 },
    { x: 87, y: 82 },
  ],
};

/** A countdown drawn around a rounded-square portrait. */
export function SeatTimer({ fraction, size, urgent }: { fraction: number; size: number; urgent: boolean }) {
  const s = size + 12;
  return (
    <svg width={s} height={s} className="pointer-events-none absolute -left-[6px] -top-[6px]" aria-hidden="true">
      <rect x="3" y="3" width={s - 6} height={s - 6} rx={(s - 6) * 0.3} fill="none" stroke="rgb(0 0 0 / 0.35)" strokeWidth="5" />
      <rect
        x="3"
        y="3"
        width={s - 6}
        height={s - 6}
        rx={(s - 6) * 0.3}
        fill="none"
        stroke={urgent ? '#f43f5e' : '#fde047'}
        strokeWidth="5"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray="100"
        strokeDashoffset={100 * (1 - fraction)}
        style={{ transition: 'stroke-dashoffset 0.5s linear' }}
      />
    </svg>
  );
}

/** A coloured name plate under a portrait. */
export function NamePlate({ name, color, isBot, className }: { name: string; color: string; isBot?: boolean; className?: string }) {
  return (
    <div
      className={cn('max-w-full truncate rounded-full border-2 border-white/80 px-2 text-xs font-extrabold leading-[1.15rem] text-white shadow-[0_2px_0_rgb(0_0_0/0.35)] sm:text-sm', className)}
      style={{ background: `linear-gradient(${profileHex(color)}, color-mix(in srgb, ${profileHex(color)} 65%, #000))`, textShadow: '0 1px 0 rgb(0 0 0 / 0.45)' }}
    >
      {name}
      {isBot && <span className="sr-only"> (AI)</span>}
    </div>
  );
}

/**
 * Whose turn it is, in big type, with the remaining time as a bar. Gold and pulsing when it is yours;
 * in the player's own colour otherwise.
 */
export function TurnBanner({
  view,
  mySeat,
  timer,
  prompt,
  subtitle,
}: {
  view: PublicGameView;
  mySeat: number | null;
  timer: { fraction: number; seconds: number } | null;
  prompt: string;
  subtitle?: string;
}) {
  const over = view.phase === 'ROUND_FINISHED' || view.phase === 'MATCH_FINISHED';
  const cur = view.players[view.current];
  const mine = !over && view.current === mySeat;
  const label = over ? prompt : mine ? 'YOUR TURN' : `${cur?.name ?? '…'}’s turn`;
  const urgent = !!timer && timer.seconds <= 3;
  const bg = mine
    ? 'linear-gradient(#fff3a6, #fbbf24 55%, #d97706)'
    : over
      ? 'linear-gradient(#3f3a5a, #221d36)'
      : `linear-gradient(${profileHex(cur?.color ?? '')}, color-mix(in srgb, ${profileHex(cur?.color ?? '')} 60%, #000))`;
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center" data-testid="turn-banner" data-mine={mine || undefined}>
      <motion.div
        key={`${view.current}-${over}`}
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 18 }}
        className={cn(
          'relative max-w-full overflow-hidden rounded-full border-2 border-white px-3 py-0.5 text-center shadow-[0_3px_0_rgb(0_0_0/0.35)]',
          mine && 'turn-banner-mine',
        )}
        style={{ background: bg }}
      >
        <div className={cn('flex items-center gap-1.5 truncate text-sm font-black tracking-wide sm:text-base', mine ? 'text-[#3b1d00]' : 'text-white')}>
          {!over && cur && !mine && <Avatar avatar={cur.avatar} color={cur.color} size={18} framed />}
          <span className="truncate" style={mine ? undefined : { textShadow: '0 1px 0 rgb(0 0 0 / 0.45)' }}>
            {label}
          </span>
          {timer && !over && (
            <span className={cn('rounded-full px-1.5 text-xs tabular-nums', urgent ? 'bg-rose-600 text-white' : mine ? 'bg-black/15' : 'bg-black/30')}>
              {timer.seconds}s
            </span>
          )}
        </div>
        {timer && !over && (
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/25" aria-hidden="true">
            <div
              className={cn('h-full', urgent ? 'bg-rose-500' : mine ? 'bg-[#7c2d12]' : 'bg-white')}
              style={{ width: `${timer.fraction * 100}%`, transition: 'width 0.5s linear' }}
            />
          </div>
        )}
      </motion.div>
      {subtitle && <div className="mt-0.5 max-w-full truncate text-[11px] font-semibold text-white/75 sm:text-xs">{subtitle}</div>}
    </div>
  );
}

export function OpponentSeat({
  player,
  pos,
  active,
  dimmed = false,
  timer,
  connection,
  canCatch,
  onCatch,
  bubble,
  compact = false,
  maxFan = 6,
}: {
  player: PublicPlayerView;
  pos: SeatPos;
  active: boolean;
  /** Someone else is acting: fade this seat so the active one stands out. */
  dimmed?: boolean;
  timer: { fraction: number; seconds: number } | null;
  connection?: { connected: boolean; aiControlled: boolean };
  canCatch: boolean;
  onCatch: () => void;
  bubble?: string | null;
  /** Short landscape screens: a one-line seat without the card fan. */
  compact?: boolean;
  /** Most face-down cards drawn in the fan (fewer on narrow phones so the fan stays on screen). */
  maxFan?: number;
}) {
  const fan = compact ? 0 : Math.min(player.cardCount, maxFan);
  const avatarSize = compact ? 30 : 46;
  return (
    <div
      className={cn(
        'absolute z-10 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 transition-[opacity,filter] duration-300',
        dimmed && 'brightness-[0.7] saturate-50',
        active && 'z-[15]',
        compact
          ? 'w-[7.5rem] flex-row text-left [--seat-half:3.75rem] [--seat-vhalf:1.25rem]'
          : 'w-[5.5rem] flex-col text-center [--seat-half:2.9rem] [--seat-vhalf:3.4rem] sm:w-28 sm:[--seat-half:3.5rem]',
      )}
      // Keep the whole seat on screen on narrow or short tables.
      style={{
        left: `clamp(var(--seat-half), ${pos.x}%, calc(100% - var(--seat-half)))`,
        top: `clamp(var(--seat-vhalf), ${pos.y}%, calc(100% - var(--seat-vhalf)))`,
      }}
      data-testid={`seat-${player.seat}`}
    >
      <div className="relative shrink-0">
        <div className={cn('rounded-[28%]', active && 'seat-glow')}>
          <Avatar avatar={player.avatar} color={player.color} size={avatarSize} framed className={cn(player.eliminated && 'opacity-50 grayscale')} />
        </div>
        {active && timer && <SeatTimer fraction={timer.fraction} size={avatarSize} urgent={timer.seconds <= 5} />}
        <motion.span
          key={player.cardCount}
          initial={{ scale: 1.5 }}
          animate={{ scale: 1 }}
          role="img"
          aria-label={`${player.cardCount} cards`}
          className={cn(
            'absolute -right-2.5 -top-2 grid h-5 min-w-5 place-items-center rounded-full border-2 border-white px-1 text-[11px] font-black tabular-nums shadow',
            player.cardCount === 1 ? 'bg-amber-400 text-black' : 'bg-[#1b1530] text-white',
          )}
        >
          {player.cardCount}
        </motion.span>
        {player.eliminated && <Skull className="absolute -bottom-1 -right-1 size-5 rounded-full bg-black p-0.5 text-rose-400" aria-label="Eliminated" />}
        {connection?.aiControlled && !player.isBot && (
          <Bot className="absolute -left-1.5 -top-1.5 size-5 rounded-full bg-black p-0.5 text-sky-300" aria-label="AI is playing for this player" />
        )}
        {connection && !connection.connected && !connection.aiControlled && (
          <WifiOff className="absolute -left-1.5 -top-1.5 size-5 rounded-full bg-black p-0.5 text-amber-300" aria-label="Reconnecting" />
        )}
        <AnimatePresence>
          {bubble && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.8 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              className="absolute -top-9 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-xl bg-white px-2 py-1 text-xs font-bold text-black shadow-lg"
            >
              {bubble}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className={cn('flex min-w-0 gap-1', compact ? 'flex-1 flex-col items-start' : 'w-full flex-col items-center')}>
        <NamePlate name={player.name} color={player.color} isBot={player.isBot} />
        {fan > 0 && (
          <div className="flex h-9 items-start pt-0.5" aria-hidden="true">
            {Array.from({ length: fan }, (_, i) => {
              const mid = (fan - 1) / 2;
              return (
                <div
                  key={i}
                  className={cn(i > 0 && '-ml-5')}
                  style={{ transform: `translateY(${Math.abs(i - mid) * 1.5}px) rotate(${(i - mid) * 9}deg)`, transformOrigin: '50% 120%' }}
                >
                  <CardView size="xs" />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className={cn('flex flex-wrap justify-center gap-1', compact && 'absolute -bottom-4 left-0')}>
        {player.clashDeclared && (
          <motion.span
            initial={{ scale: 2, rotate: -12 }}
            animate={{ scale: 1, rotate: -4 }}
            className="rounded-md border-2 border-white bg-gradient-to-b from-rose-500 to-rose-700 px-1.5 text-[10px] font-black text-white shadow"
          >
            CLASH!
          </motion.span>
        )}
        {canCatch && (
          <button
            type="button"
            onClick={onCatch}
            className="animate-shake rounded-lg border-2 border-white bg-rose-500 px-2 py-0.5 text-xs font-black text-white shadow-lg"
          >
            Catch!
          </button>
        )}
      </div>
    </div>
  );
}

export function CenterPiles({
  view,
  canDraw,
  onDraw,
  glyphs,
  fromOffset,
  fromHand,
}: {
  view: PublicGameView;
  canDraw: boolean;
  onDraw: () => void;
  glyphs: boolean;
  /** Where the newest discard should fly in from (px offset from the pile). */
  fromOffset: { x: number; y: number };
  /** The top card was just played from your hand: it travels from its spot there (shared layout id). */
  fromHand: boolean;
}) {
  const top: Card | undefined = view.discardTop[view.discardTop.length - 1];
  const under = view.discardTop.slice(-3, -1);
  const color = view.activeColor;
  const spin = fromOffset.x >= 0 ? -200 : 200;
  return (
    // Above the footer, so a card you play stays on top while it travels up from your hand.
    <div className="absolute z-[25] flex -translate-x-1/2 -translate-y-1/2 items-center gap-5 sm:gap-8" style={{ left: `${PILE_CENTER.x}%`, top: `${PILE_CENTER.y}%` }}>
      <span
        role="img"
        aria-label={view.direction === 1 ? 'Play goes clockwise' : 'Play goes counter-clockwise'}
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-lg font-bold text-white/80"
      >
        {view.direction === 1 ? '\u21bb' : '\u21ba'}
      </span>
      <button
        type="button"
        onClick={onDraw}
        disabled={!canDraw}
        className={cn('relative rounded-[var(--radius-card)] transition', canDraw && 'ring-2 ring-amber-300 hover:-translate-y-1')}
        data-testid="draw-pile"
      >
        <span aria-hidden="true" className="block">
          <CardView size="pile" className="absolute left-1.5 top-1.5 opacity-60" />
          <CardView size="pile" className="absolute left-0.5 top-0.5 opacity-80" />
          <CardView size="pile" className="relative" />
        </span>
        <span className="sr-only">Draw pile, </span>
        <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full border-2 border-white/80 bg-[#1b1530] px-2 text-xs font-black tabular-nums">
          {view.drawCount}
        </span>
        <span className="sr-only"> cards{canDraw ? ' — tap to draw' : ''}</span>
      </button>

      <div className="relative" aria-live="polite">
        <div
          className="absolute -inset-3 rounded-2xl transition-[box-shadow] duration-500"
          style={{ boxShadow: color ? `0 0 0 3px ${CARD_HEX[color]}cc, 0 0 30px 8px ${CARD_HEX[color]}77` : undefined }}
          aria-hidden="true"
        />
        {under.map((c, i) => (
          <CardView
            key={c.id}
            card={c}
            size="pile"
            glyphs={glyphs}
            className="absolute left-0 top-0"
            style={{ transform: `rotate(${(i - 1) * 9 + 4}deg)` }}
            aria-hidden
          />
        ))}
        <AnimatePresence initial={false}>
          {top &&
            (fromHand ? (
              <motion.div
                key={top.id}
                layoutId={cardLayoutId(top.id)}
                // Solid the whole way: the hand copy vanishes as this one takes over.
                layoutCrossfade={false}
                initial={false}
                transition={{ layout: { duration: 0.8, ease: [0.25, 0.8, 0.3, 1] } }}
                className="relative"
                data-testid="discard-top"
              >
                <CardView card={top} size="pile" glyphs={glyphs} chosenColor={color} />
              </motion.div>
            ) : (
              // An opponent's card: flies in from their seat face down and flips over as it lands.
              <motion.div
                key={top.id}
                initial={{ x: fromOffset.x, y: fromOffset.y, scale: 0.6, rotate: spin, rotateY: 180, opacity: 1 }}
                animate={{
                  x: [fromOffset.x, fromOffset.x * 0.35, 0],
                  y: [fromOffset.y, fromOffset.y * 0.35 - 50, 0],
                  scale: [0.6, 1.25, 1],
                  rotate: [spin, spin * 0.25, 0],
                  // Travels face down, flips over as it lands.
                  rotateY: [180, 180, 0],
                }}
                transition={{ duration: 1.05, ease: 'easeInOut', times: [0, 0.6, 1] }}
                className="relative"
                style={{ transformStyle: 'preserve-3d', transformPerspective: 800 }}
                data-testid="discard-top"
              >
                <div style={{ backfaceVisibility: 'hidden' }}>
                  <CardView card={top} size="pile" glyphs={glyphs} chosenColor={color} />
                </div>
                <div className="absolute inset-0" style={{ transform: 'rotateY(180deg)', backfaceVisibility: 'hidden' }} aria-hidden="true">
                  <CardView size="pile" />
                </div>
              </motion.div>
            ))}
        </AnimatePresence>
        {color && (
          <span
            className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-white/80 px-2 text-xs font-black text-white"
            style={{ background: CARD_HEX[color], textShadow: '0 1px 0 rgb(0 0 0 / 0.5)' }}
          >
            {COLOR_LABELS[color]}
          </span>
        )}
      </div>

      {view.pendingPenalty && (
        <motion.div
          key={view.pendingPenalty.amount}
          initial={{ scale: 2.2, rotate: -15, opacity: 0 }}
          animate={{ scale: 1, rotate: -6, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 14 }}
          className="absolute -top-11 left-1/2 -translate-x-1/2 rounded-xl border-2 border-white bg-gradient-to-b from-rose-500 to-rose-700 px-3 py-0.5 text-xl font-black shadow-lg"
          role="img"
          aria-label={`Pending penalty: draw ${view.pendingPenalty.amount}`}
        >
          +{view.pendingPenalty.amount}
        </motion.div>
      )}
    </div>
  );
}
