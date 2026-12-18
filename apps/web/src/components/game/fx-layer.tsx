'use client';

import type { Color } from '@card-clash/game-config';
import { AnimatePresence, motion } from 'motion/react';
import { CARD_HEX, CardView } from './card';
import { PILE_CENTER } from './table-parts';

export type Fx =
  | { id: number; kind: 'fly'; dx: number; dy: number; count: number }
  | { id: number; kind: 'stamp'; text: string; tone: 'red' | 'gold' | 'blue' | 'green' | 'purple' }
  | { id: number; kind: 'ripple'; color: Color }
  /** A missed CLASH!: a hammer bonks the player who was caught (dx/dy: offset from the piles to them). */
  | { id: number; kind: 'hammer'; dx: number; dy: number; penalty: number; /** Start the label here instead of centring it (seats at the screen edge). */ labelLeft?: boolean };

const TONES: Record<Extract<Fx, { kind: 'stamp' }>['tone'], string> = {
  red: 'from-rose-400 via-rose-600 to-rose-800',
  gold: 'from-amber-200 via-amber-400 to-orange-600',
  blue: 'from-sky-300 via-sky-500 to-indigo-700',
  green: 'from-emerald-300 via-emerald-500 to-emerald-800',
  purple: 'from-fuchsia-300 via-violet-500 to-indigo-800',
};

/** How long each effect stays mounted (ms), so the table can drop it afterwards. */
export function fxDuration(fx: Fx): number {
  if (fx.kind === 'fly') return 1200 + Math.min(fx.count, 6) * 300;
  if (fx.kind === 'stamp') return 1700;
  if (fx.kind === 'hammer') return 1900;
  return 1100;
}

/**
 * Decorative effects drawn over the table. Everything here is aria-hidden: the same information is
 * announced through the live region, and nothing here shows private cards (flying cards are backs).
 */
export function FxLayer({ items }: { items: Fx[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30" aria-hidden="true">
      <div className="absolute" style={{ left: `${PILE_CENTER.x}%`, top: `${PILE_CENTER.y}%` }}>
        <AnimatePresence>
          {items.flatMap((fx) => {
            if (fx.kind === 'fly') {
              return Array.from({ length: Math.min(fx.count, 6) }, (_, i) => (
                <motion.div
                  key={`${fx.id}-${i}`}
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                  style={{ willChange: 'transform, opacity' }}
                  initial={{ x: 0, y: 0, scale: 1, rotate: 0, opacity: 0 }}
                  animate={{
                    // Lifts off the draw pile, arcs over and lands at the player who drew it.
                    x: [0, 0, fx.dx * 0.55, fx.dx],
                    y: [0, -18, fx.dy * 0.55 - 40, fx.dy],
                    scale: [1, 1.15, 1.1, 0.8],
                    rotate: [0, 0, (i % 2 ? 1 : -1) * 18, 0],
                    opacity: [0, 1, 1, 0],
                  }}
                  transition={{ duration: 1.05, delay: i * 0.3, ease: 'easeInOut', times: [0, 0.15, 0.6, 1] }}
                >
                  <CardView size="sm" />
                </motion.div>
              ));
            }
            if (fx.kind === 'hammer') {
              return (
                <div key={fx.id} className="absolute" style={{ transform: `translate(${fx.dx}px, ${fx.dy}px)` }}>
                  {/* The hammer winds up, swings down and bounces off. */}
                  <motion.div
                    className="absolute -left-2 -top-24 text-6xl [@media(max-height:480px)]:-top-16 [@media(max-height:480px)]:text-4xl"
                    style={{ transformOrigin: '85% 85%' }}
                    initial={{ rotate: 70, opacity: 0, scale: 0.6 }}
                    animate={{ rotate: [70, 85, -35, -10, -25, -25], opacity: [0, 1, 1, 1, 1, 0], scale: [0.6, 1, 1.1, 1, 1, 0.9] }}
                    transition={{ duration: 1.6, times: [0, 0.2, 0.38, 0.5, 0.62, 1], ease: 'easeInOut' }}
                  >
                    🔨
                  </motion.div>
                  {/* Impact: a burst and stars, then the penalty. */}
                  <motion.div
                    className="absolute size-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-amber-300"
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: [0, 0, 1.6], opacity: [0, 1, 0] }}
                    transition={{ duration: 1.2, times: [0, 0.32, 0.8] }}
                  />
                  {[0, 72, 144, 216, 288].map((a) => (
                    <motion.span
                      key={a}
                      className="absolute -translate-x-1/2 -translate-y-1/2 text-xl"
                      initial={{ x: 0, y: 0, opacity: 0 }}
                      animate={{ x: [0, 0, Math.cos((a * Math.PI) / 180) * 48], y: [0, 0, Math.sin((a * Math.PI) / 180) * 48], opacity: [0, 1, 0] }}
                      transition={{ duration: 1.1, times: [0, 0.34, 1] }}
                    >
                      ⭐
                    </motion.span>
                  ))}
                  <motion.div
                    className={`absolute whitespace-nowrap rounded-xl border-2 border-white bg-gradient-to-b from-rose-500 to-rose-700 px-2 py-0.5 text-lg font-black text-white shadow-lg ${fx.labelLeft ? '-left-6' : '-translate-x-1/2'}`}
                    initial={{ y: 10, opacity: 0, scale: 0.5 }}
                    animate={{ y: [10, 10, 34, 30], opacity: [0, 0, 1, 1], scale: [0.5, 0.5, 1.2, 1] }}
                    transition={{ duration: 1.3, times: [0, 0.35, 0.6, 1] }}
                  >
                    Forgot CLASH! +{fx.penalty}
                  </motion.div>
                </div>
              );
            }
            if (fx.kind === 'ripple') {
              return (
                <motion.div
                  key={fx.id}
                  className="absolute size-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-[6px]"
                  style={{ borderColor: CARD_HEX[fx.color], boxShadow: `0 0 30px ${CARD_HEX[fx.color]}` }}
                  initial={{ scale: 0.3, opacity: 0.9 }}
                  animate={{ scale: 5, opacity: 0 }}
                  transition={{ duration: 1, ease: 'easeOut' }}
                />
              );
            }
            return (
              <motion.div
                key={fx.id}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                initial={{ scale: 2.6, rotate: -18, opacity: 0 }}
                animate={{ scale: 1, rotate: -7, opacity: 1 }}
                exit={{ scale: 0.7, opacity: 0, y: -30 }}
                transition={{ type: 'spring', stiffness: 420, damping: 16 }}
              >
                <div
                  className={`whitespace-nowrap rounded-2xl border-[3px] border-white bg-gradient-to-b px-4 py-1 text-3xl font-black italic tracking-tight text-white shadow-[0_6px_0_rgb(0_0_0/0.35),0_12px_30px_rgb(0_0_0/0.5)] sm:text-5xl [@media(max-height:480px)]:text-2xl ${TONES[fx.tone]}`}
                  style={{ textShadow: '0 3px 0 rgb(0 0 0 / 0.35)' }}
                >
                  {fx.text}
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
