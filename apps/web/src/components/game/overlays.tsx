'use client';

import { COLORS, COLOR_LABELS, type Color } from '@card-clash/game-config';
import type { PublicGameView } from '@card-clash/game-engine';
import type { MatchResultDto } from '@card-clash/shared-types';
import { Crown, Trophy } from 'lucide-react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn, formatDuration } from '@/lib/utils';
import { Avatar } from './avatar';
import { CARD_HEX } from './card';

const GLYPH: Record<Color, string> = { red: '▲', blue: '●', green: '■', yellow: '★' };

export function ColorPicker({
  open,
  roulette,
  onPick,
  glyphs,
}: {
  open: boolean;
  roulette: boolean;
  onPick: (c: Color) => void;
  glyphs: boolean;
}) {
  return (
    <Dialog open={open}>
      <DialogContent hideClose onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogTitle>{roulette ? 'Colour Roulette' : 'Choose a colour'}</DialogTitle>
        <DialogDescription>
          {roulette
            ? 'Pick a colour. You will reveal cards from the deck until that colour turns up — and keep every revealed card.'
            : 'The next player must match this colour.'}
        </DialogDescription>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => onPick(c)}
              className="flex h-20 items-center justify-center gap-2 rounded-2xl text-lg font-black shadow-lg ring-2 ring-white/30 transition hover:scale-[1.03] active:scale-95"
              style={{ background: CARD_HEX[c], color: c === 'yellow' ? '#1a1300' : 'white' }}
              data-testid={`color-${c}`}
            >
              {glyphs && <span aria-hidden="true">{GLYPH[c]}</span>}
              {COLOR_LABELS[c]}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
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
  return (
    <Dialog open={open}>
      <DialogContent hideClose onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogTitle>Wild Draw Four!</DialogTitle>
        <DialogDescription>
          {name} played a Wild Draw Four. If you think they had a card of the current colour, challenge: if you are right
          they draw 4 instead; if you are wrong you draw 6.
        </DialogDescription>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Button variant="danger" size="lg" onClick={onChallenge}>
            Challenge
          </Button>
          <Button variant="secondary" size="lg" onClick={onAccept}>
            Draw {amount}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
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
