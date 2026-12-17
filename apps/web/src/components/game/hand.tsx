'use client';

import { COLORS, cardPoints, isSameRank, type Card } from '@card-clash/game-config';
import { AnimatePresence, motion, useAnimate } from 'motion/react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { CardView } from './card';

const KIND_ORDER = ['number', 'skip', 'reverse', 'draw2', 'draw4', 'skip_all', 'discard_all'];

export function sortHand(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const ca = a.color ? COLORS.indexOf(a.color) : 9;
    const cb = b.color ? COLORS.indexOf(b.color) : 9;
    if (ca !== cb) return ca - cb;
    const ka = KIND_ORDER.indexOf(a.kind);
    const kb = KIND_ORDER.indexOf(b.kind);
    if (ka !== kb) return ka - kb;
    return (a.value ?? cardPoints(a)) - (b.value ?? cardPoints(b));
  });
}

/** Width of the hand area, kept up to date. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Shared id that lets a card you play travel from your hand to the discard pile. */
export const cardLayoutId = (id: string) => `card-${id}`;

/**
 * Exit of a card leaving the hand. The card now on top of the discard pile hands over to it (the pile copy
 * travels from here); anything else (multi-play extras, swaps) rises and fades.
 */
function exitVariants(id: string) {
  return {
    exit: (discardTopId: string | null) =>
      discardTopId === id
        ? { opacity: 0, transition: { duration: 0 } }
        : { y: -220, scale: 0.75, opacity: 0, transition: { duration: 0.5, ease: 'easeIn' as const } },
  };
}

interface HandCardProps {
  card: Card;
  index: number;
  width: number;
  marginLeft: number;
  tiltTransform: string;
  canPlay: boolean;
  selected: boolean;
  lift: number;
  /** Seconds to wait before flying in from the draw pile; null when the card was already in hand. */
  arrivalDelay: number | null;
  glyphs: boolean;
  interactive: boolean;
  dimmed: boolean;
  discardTopId: string | null;
  onCardTap: (card: Card) => void;
  onDragPlay: (card: Card) => void;
}

const HandCard = memo(function HandCard({
  card,
  index,
  width,
  marginLeft,
  tiltTransform,
  canPlay,
  selected,
  lift,
  arrivalDelay,
  glyphs,
  interactive,
  dimmed,
  discardTopId,
  onCardTap,
  onDragPlay,
}: HandCardProps) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  // Keep the back face only while the card is flipping in.
  const [arriving, setArriving] = useState(arrivalDelay !== null);

  // A newly drawn card starts on the draw pile, face down, then flies into its slot and flips over.
  useLayoutEffect(() => {
    if (arrivalDelay === null) return;
    const el = scope.current;
    const pile = document.querySelector('[data-testid="draw-pile"]');
    if (!el || !pile) return setArriving(false);
    const from = pile.getBoundingClientRect();
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = to.width ? from.width / to.width : 1;
    el.style.opacity = '0';
    const controls = animate(
      el,
      { opacity: [1, 1], x: [dx, dx * 0.4, 0], y: [dy, dy * 0.4 - 50, 0], scale: [s, 1.15, 1], rotateY: [180, 180, 0], rotate: [-8, -4, 0] },
      // Travels face down, flips face up as it drops into its slot.
      { duration: 1, delay: arrivalDelay, ease: 'easeInOut', times: [0, 0.6, 1] },
    );
    void controls.then(() => setArriving(false));
    return () => controls.stop();
    // Runs once, when the card arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <motion.button
      layoutId={cardLayoutId(card.id)}
      type="button"
      custom={discardTopId}
      initial={false}
      animate={{ y: lift, opacity: 1 }}
      exit="exit"
      variants={exitVariants(card.id)}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
      drag={interactive && canPlay ? 'y' : false}
      dragConstraints={{ top: -160, bottom: 0 }}
      dragElastic={0.2}
      dragSnapToOrigin
      onDragEnd={(_, info) => {
        if (info.offset.y < -70) onDragPlay(card);
      }}
      onClick={() => onCardTap(card)}
      role="option"
      aria-selected={selected}
      aria-disabled={!canPlay}
      className="relative shrink-0 rounded-[var(--radius-card)] focus-visible:z-50"
      style={{ zIndex: arriving ? 100 + index : index, width, marginLeft, perspective: 800 }}
      data-card-id={card.id}
      data-playable={canPlay || undefined}
    >
      <div ref={scope} style={{ transformStyle: 'preserve-3d' }}>
        <span className="block" style={{ transform: tiltTransform, transformOrigin: '50% 100%', backfaceVisibility: 'hidden' }}>
          <CardView card={card} size="fill" glyphs={glyphs} playable={interactive && canPlay} selected={selected} dimmed={dimmed} />
        </span>
        {arriving && (
          <span className="absolute inset-0 block" style={{ transform: 'rotateY(180deg)', backfaceVisibility: 'hidden' }} aria-hidden="true">
            <CardView size="fill" />
          </span>
        )}
      </div>
    </motion.button>
  );
});

export const Hand = memo(function Hand({
  cards,
  playable,
  jumpIn,
  selected,
  sorted,
  glyphs,
  interactive,
  myTurn,
  short,
  discardTopId,
  onCardTap,
  onDragPlay,
}: {
  cards: Card[];
  playable: Set<string>;
  jumpIn: Set<string>;
  selected: string[];
  sorted: boolean;
  glyphs: boolean;
  interactive: boolean;
  /** Fade the cards you cannot play only while it is your turn. */
  myTurn: boolean;
  /** Short landscape screen: smaller cards. */
  short: boolean;
  /** Top of the discard pile: the card that just left the hand hands over to it. */
  discardTopId: string | null;
  onCardTap: (card: Card) => void;
  onDragPlay: (card: Card) => void;
}) {
  const list = useMemo(() => (sorted ? sortHand(cards) : cards), [cards, sorted]);
  const n = list.length;
  const [ref, width] = useWidth<HTMLDivElement>();

  // Cards that just arrived (a draw, or a fresh deal) fly in one after another.
  // Nothing is drawn until the hand has been measured, so only count cards as seen from then on.
  const known = useRef<Set<string>>(new Set());
  const arrival = new Map<string, number>();
  if (width > 0) {
    let k = 0;
    const fresh = cards.filter((c) => !known.current.has(c.id)).length;
    for (const c of cards) if (!known.current.has(c.id)) arrival.set(c.id, k++ * (fresh > 3 ? 0.22 : 0.4));
  }
  useEffect(() => {
    if (width > 0) known.current = new Set(cards.map((c) => c.id));
  }, [cards, width]);

  // Card size follows the screen; the overlap shrinks until every card fits on one row.
  // Leave room at both ends for the tilt and the glow of the outer cards.
  const avail = Math.max(0, width - 40);
  const cardW = short ? 56 : Math.round(Math.min(96, Math.max(64, avail * 0.23)));
  const minStep = Math.round(cardW * 0.3);
  const fitStep = n > 1 ? (avail - cardW) / (n - 1) : cardW;
  const step = Math.max(minStep, Math.min(cardW * 0.78, fitStep));
  const scrolls = n > 1 && fitStep < minStep;

  const anyPlayable = playable.size > 0 || jumpIn.size > 0;
  // A gentle arc: cards tilt away from the middle and the ends sit a little lower.
  const mid = (n - 1) / 2;
  const tilt = n > 1 && !scrolls ? Math.min(3, 24 / n) : 0;
  const sag = mid > 0 && !scrolls ? Math.min(6, n * 0.6) / (mid * mid) : 0;

  return (
    <div
      ref={ref}
      className={cn(
        'no-scrollbar flex w-full items-end px-5 pb-3 pt-5 [@media(max-height:480px)]:pb-2 [@media(max-height:480px)]:pt-3',
        scrolls ? 'overflow-x-auto' : 'justify-center overflow-visible',
      )}
      role="listbox"
      aria-label={`Your hand, ${n} cards`}
      aria-orientation="horizontal"
      data-testid="hand"
    >
      {width > 0 && (
        <div className={cn('flex items-end', scrolls && 'px-1')}>
          <AnimatePresence initial={false} custom={discardTopId}>
            {list.map((card, i) => {
              const canPlay = playable.has(card.id) || jumpIn.has(card.id);
              const isSel = selected.includes(card.id);
              return (
                <HandCard
                  key={card.id}
                  card={card}
                  index={i}
                  width={cardW}
                  marginLeft={i > 0 ? step - cardW : 0}
                  tiltTransform={`translateY(${(sag * (i - mid) ** 2).toFixed(1)}px) rotate(${((i - mid) * tilt).toFixed(2)}deg)`}
                  canPlay={canPlay}
                  selected={isSel}
                  lift={isSel ? -26 : canPlay && interactive ? -14 : 0}
                  arrivalDelay={arrival.get(card.id) ?? null}
                  glyphs={glyphs}
                  interactive={interactive}
                  dimmed={myTurn && interactive && anyPlayable && !canPlay}
                  discardTopId={discardTopId}
                  onCardTap={onCardTap}
                  onDragPlay={onDragPlay}
                />
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
});

/** Cards that may be played together with `first` (multi-play of identical ranks). */
export function companions(first: Card, hand: Card[], playable: Set<string>): Card[] {
  return hand.filter((c) => c.id !== first.id && isSameRank(c, first) && (playable.has(c.id) || c.color !== null));
}
