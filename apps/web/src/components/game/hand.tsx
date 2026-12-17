'use client';

import { COLORS, cardPoints, isSameRank, type Card } from '@card-clash/game-config';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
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

export function Hand({
  cards,
  playable,
  jumpIn,
  selected,
  sorted,
  glyphs,
  interactive,
  myTurn,
  short,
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
  onCardTap: (card: Card) => void;
  onDragPlay: (card: Card) => void;
}) {
  const list = useMemo(() => (sorted ? sortHand(cards) : cards), [cards, sorted]);
  const n = list.length;
  const [ref, width] = useWidth<HTMLDivElement>();

  // Card size follows the screen; the overlap shrinks until every card fits on one row.
  // Leave room at both ends for the tilt and the glow of the outer cards.
  const avail = Math.max(0, width - 40);
  const cardW = short ? 56 : Math.round(Math.min(104, Math.max(64, avail * 0.23)));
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
      <div className={cn('flex items-end', scrolls && 'px-1')}>
        <AnimatePresence initial={false} mode="popLayout">
          {list.map((card, i) => {
            const canPlay = playable.has(card.id) || jumpIn.has(card.id);
            const isSel = selected.includes(card.id);
            const lift = isSel ? -26 : canPlay && interactive ? -14 : 0;
            return (
              <motion.button
                key={card.id}
                type="button"
                layout
                initial={{ y: 80, opacity: 0 }}
                animate={{ y: lift, opacity: 1 }}
                exit={{ y: -140, opacity: 0, scale: 0.8 }}
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                drag={interactive && canPlay ? 'y' : false}
                dragConstraints={{ top: -160, bottom: 0 }}
                dragElastic={0.2}
                dragSnapToOrigin
                onDragEnd={(_, info) => {
                  if (info.offset.y < -70) onDragPlay(card);
                }}
                onClick={() => onCardTap(card)}
                role="option"
                aria-selected={isSel}
                aria-disabled={!canPlay}
                className="relative shrink-0 rounded-[var(--radius-card)] focus-visible:z-50"
                style={{ zIndex: i, width: cardW, marginLeft: i > 0 ? step - cardW : 0 }}
                data-card-id={card.id}
                data-playable={canPlay || undefined}
              >
                <span
                  className="block"
                  style={{ transform: `translateY(${(sag * (i - mid) ** 2).toFixed(1)}px) rotate(${((i - mid) * tilt).toFixed(2)}deg)`, transformOrigin: '50% 100%' }}
                >
                  <CardView
                    card={card}
                    size="fill"
                    glyphs={glyphs}
                    playable={interactive && canPlay}
                    selected={isSel}
                    dimmed={myTurn && interactive && anyPlayable && !canPlay}
                  />
                </span>
              </motion.button>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}

/** Cards that may be played together with `first` (multi-play of identical ranks). */
export function companions(first: Card, hand: Card[], playable: Set<string>): Card[] {
  return hand.filter((c) => c.id !== first.id && isSameRank(c, first) && (playable.has(c.id) || c.color !== null));
}
