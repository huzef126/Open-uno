'use client';

import { COLORS, COLOR_LABELS, type Color } from '@card-clash/game-config';
import type { PublicGameView } from '@card-clash/game-engine';
import type { MatchResultDto } from '@card-clash/shared-types';
import { Crown, Trophy } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn, formatDuration } from '@/lib/utils';
import { Avatar } from './avatar';
import { CARD_HEX } from './card';

const GLYPH: Record<Color, string> = { red: '▲', blue: '●', green: '■', yellow: '★' };

/** One donut slice of the colour wheel, from angle a0 to a1 (degrees, clockwise from 12 o'clock). */
function ringSlice(a0: number, a1: number, r0: number, r1: number) {
  const pt = (a: number, r: number) => {
    const t = ((a - 90) * Math.PI) / 180;
    return `${(100 + r * Math.cos(t)).toFixed(2)} ${(100 + r * Math.sin(t)).toFixed(2)}`;
  };
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${pt(a0, r1)} A${r1} ${r1} 0 ${large} 1 ${pt(a1, r1)} L${pt(a1, r0)} A${r0} ${r0} 0 ${large} 0 ${pt(a0, r0)} Z`;
}

/**
 * Colour choice as a wheel over the table: no backdrop, so your hand stays in view while you decide.
 * One slice per colour (however many the game has), each showing how many cards of it you hold.
 */
export function ColorPicker({
  open,
  roulette,
  onPick,
  glyphs,
  counts,
}: {
  open: boolean;
  roulette: boolean;
  onPick: (c: Color) => void;
  glyphs: boolean;
  /** Cards of each colour in your hand. */
  counts?: Partial<Record<Color, number>>;
}) {
  const n = COLORS.length;
  const span = 360 / n;
  const gap = 3;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-label={roulette ? 'Colour Roulette: pick a colour' : 'Choose a colour'}
          className="pointer-events-none fixed inset-x-0 top-[40%] z-50 flex -translate-y-1/2 justify-center [@media(max-height:480px)]:top-[38%]"
          initial={{ opacity: 0, scale: 0.5, rotate: -90 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          exit={{ opacity: 0, scale: 0.6 }}
          transition={{ type: 'spring', stiffness: 220, damping: 20 }}
        >
          <svg viewBox="0 0 200 200" className="pointer-events-auto size-56 drop-shadow-[0_10px_24px_rgb(0_0_0/0.6)] sm:size-64 [@media(max-height:480px)]:size-44">
            {COLORS.map((c, i) => {
              const a0 = i * span + gap / 2;
              const a1 = (i + 1) * span - gap / 2;
              const mid = ((((a0 + a1) / 2 - 90) * Math.PI) / 180);
              const tx = 100 + 70 * Math.cos(mid);
              const ty = 100 + 70 * Math.sin(mid);
              const ink = c === 'yellow' ? '#1a1300' : 'white';
              const held = counts?.[c] ?? 0;
              const pick = () => onPick(c);
              return (
                <motion.g
                  key={c}
                  role="button"
                  tabIndex={0}
                  aria-label={`${COLOR_LABELS[c]}${counts ? `, ${held} in your hand` : ''}`}
                  data-testid={`color-${c}`}
                  className="cursor-pointer outline-none [&:focus-visible>path]:stroke-[5]"
                  style={{ transformBox: 'view-box', transformOrigin: '100px 100px' }}
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={pick}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      pick();
                    }
                  }}
                >
                  <path d={ringSlice(a0, a1, 44, 96)} fill={CARD_HEX[c]} stroke="white" strokeWidth={3} />
                  <text x={tx} y={ty - 4} textAnchor="middle" dominantBaseline="central" fontSize="15" fontWeight={900} fill={ink}>
                    {glyphs ? `${GLYPH[c]} ` : ''}
                    {COLOR_LABELS[c]}
                  </text>
                  {counts && (
                    <text x={tx} y={ty + 13} textAnchor="middle" dominantBaseline="central" fontSize="11" fontWeight={800} fill={ink} opacity={0.85}>
                      {held} {held === 1 ? 'card' : 'cards'}
                    </text>
                  )}
                </motion.g>
              );
            })}
            <circle cx="100" cy="100" r="40" fill="#14121f" stroke="white" strokeWidth={3} />
            <text x="100" y="94" textAnchor="middle" fontSize="12" fontWeight={900} fill="white">
              {roulette ? 'ROULETTE' : 'PICK A'}
            </text>
            <text x="100" y="110" textAnchor="middle" fontSize="12" fontWeight={900} fill="white">
              {roulette ? 'colour' : 'COLOUR'}
            </text>
          </svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function SwapPicker({
  open,
  view,
  targets,
  onPick,
}: {
  open: boolean;
  view: PublicGameView;
  targets: number[];
  onPick: (seat: number) => void;
}) {
  return (
    <Dialog open={open}>
      <DialogContent hideClose onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogTitle>Swap hands</DialogTitle>
        <DialogDescription>You played a 7 — trade your whole hand with another player.</DialogDescription>
        <div className="mt-4 grid gap-2">
          {targets.map((seat) => {
            const p = view.players[seat]!;
            return (
              <button
                key={seat}
                type="button"
                onClick={() => onPick(seat)}
                className="flex items-center gap-3 rounded-xl bg-white/8 p-3 text-left ring-1 ring-white/10 hover:bg-white/15"
              >
                <Avatar avatar={p.avatar} color={p.color} size={36} />
                <span className="flex-1 font-semibold">{p.name}</span>
                <span className="rounded-full bg-black/50 px-2 text-sm font-bold">{p.cardCount} cards</span>
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ChallengePrompt({
  open,
  view,
  amount,
  offender,
  onChallenge,
  onAccept,
}: {
  open: boolean;
  view: PublicGameView;
  amount: number;
  offender: number;
  onChallenge: () => void;
  onAccept: () => void;
}) {
  const name = view.players[offender]?.name ?? 'They';
  // A panel over the table, not a modal: no backdrop, so you can check your own hand before deciding.
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-labelledby="challenge-title"
          aria-describedby="challenge-desc"
          className="pointer-events-none fixed inset-x-0 top-[38%] z-50 flex -translate-y-1/2 justify-center px-3 [@media(max-height:480px)]:top-[34%]"
          initial={{ opacity: 0, y: -20, scale: 0.85 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, scale: 0.9 }}
          transition={{ type: 'spring', stiffness: 260, damping: 22 }}
          data-testid="challenge-prompt"
        >
          <div className="pointer-events-auto w-full max-w-sm rounded-2xl border-2 border-white/80 bg-[#14121f]/95 p-4 text-center shadow-[0_12px_30px_rgb(0_0_0/0.6)] [@media(max-height:480px)]:max-w-md [@media(max-height:480px)]:p-2.5">
            <h2 id="challenge-title" className="text-xl font-black [@media(max-height:480px)]:text-base">
              Wild Draw Four from {name}!
            </h2>
            <p id="challenge-desc" className="mt-1 text-sm text-white/80 [@media(max-height:480px)]:text-xs">
              Think they had a card of the current colour? Challenge: if you are right they draw {amount}; if you are wrong you draw {amount + 2}.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 [@media(max-height:480px)]:mt-2">
              <button type="button" className="game-btn game-btn-red" onClick={onChallenge} data-testid="challenge-button">
                Challenge
              </button>
              <button type="button" className="game-btn game-btn-slate" onClick={onAccept} data-testid="decline-challenge">
                Draw {amount}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function RoundSummary({
  view,
  mySeat,
  canReady,
  onReady,
  secondsLeft,
}: {
  view: PublicGameView;
  mySeat: number | null;
  canReady: boolean;
  onReady: () => void;
  secondsLeft: number | null;
}) {
  const last = view.history[view.history.length - 1];
  if (!last) return null;
  const winner = view.players[last.winner]!;
  const scoring = view.rules.matchFormat === 'points';
  const order = [...view.players].sort((a, b) => (scoring ? b.points - a.points : b.roundWins - a.roundWins));
  return (
    <Dialog open>
      <DialogContent hideClose onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <div className="flex flex-col items-center text-center">
          <motion.div initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }}>
            <Avatar avatar={winner.avatar} color={winner.color} size={64} />
          </motion.div>
          <DialogTitle className="mt-2">
            {last.winner === mySeat ? 'You won the round!' : `${winner.name} won round ${last.round}`}
          </DialogTitle>
          <DialogDescription>
            {last.reason === 'last_standing'
              ? 'Last player standing.'
              : last.reason === 'stalemate'
                ? 'The deck ran dry — fewest cards wins.'
                : 'Emptied their hand.'}
            {scoring && last.points > 0 && ` +${last.points} points.`}
          </DialogDescription>
        </div>
        <ol className="mt-4 space-y-1.5">
          {order.map((p) => (
            <li key={p.seat} className={cn('flex items-center gap-3 rounded-xl px-3 py-2', p.seat === mySeat ? 'bg-white/15' : 'bg-white/5')}>
              <Avatar avatar={p.avatar} color={p.color} size={28} />
              <span className="flex-1 truncate font-semibold">{p.name}</span>
              <span className="text-sm text-[var(--color-muted)]">{last.cardsRemaining[p.seat]} left</span>
              <span className="w-16 text-right font-bold tabular-nums">
                {scoring ? `${p.points} pts` : `${p.roundWins} ${p.roundWins === 1 ? 'win' : 'wins'}`}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="text-sm text-[var(--color-muted)]">
            {secondsLeft !== null ? `Next round in ${secondsLeft}s` : 'Waiting for players…'}
          </span>
          <Button onClick={onReady} disabled={!canReady} data-testid="round-ready">
            {canReady ? 'Ready' : 'Waiting…'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MatchSummary({
  result,
  mySeat,
  actions,
}: {
  result: MatchResultDto;
  mySeat: number | null;
  actions: ReactNode;
}) {
  const winner = result.standings.find((s) => s.seat === result.winnerSeat);
  const iWon = result.winnerSeat === mySeat;
  return (
    <Dialog open>
      <DialogContent hideClose onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <div className="flex flex-col items-center text-center" data-testid="match-summary">
          <motion.div initial={{ scale: 0.4, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring' }}>
            <Trophy className={cn('size-14', iWon ? 'text-amber-300' : 'text-white/70')} />
          </motion.div>
          <DialogTitle className="mt-2 text-2xl">{iWon ? 'Victory!' : `${winner?.name ?? 'Someone'} wins!`}</DialogTitle>
          <DialogDescription>
            {result.rounds} round{result.rounds === 1 ? '' : 's'} · {formatDuration(result.durationMs)}
          </DialogDescription>
        </div>
        <ol className="mt-4 space-y-1.5">
          {result.standings.map((s, i) => (
            <li key={s.seat} className={cn('flex items-center gap-3 rounded-xl px-3 py-2', s.seat === mySeat ? 'bg-white/15' : 'bg-white/5')}>
              <span className="w-5 text-center font-black">{i === 0 ? <Crown className="size-4 text-amber-300" /> : i + 1}</span>
              <Avatar avatar={s.avatar} color="slate" size={28} />
              <span className="flex-1 truncate font-semibold">
                {s.name}
                {s.isBot && <span className="ml-1 text-xs text-[var(--color-muted)]">AI</span>}
              </span>
              <span className="font-bold tabular-nums">
                {s.points > 0 ? `${s.points} pts` : `${s.roundWins} ${s.roundWins === 1 ? 'win' : 'wins'}`}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-5 flex flex-wrap justify-end gap-2">{actions}</div>
      </DialogContent>
    </Dialog>
  );
}
