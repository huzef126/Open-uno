'use client';

import { CARD_LABELS, COLOR_LABELS, isWild, type Card, type Color, type QuickChatId, type ReactionId } from '@card-clash/game-config';
import { ROUND_BREAK_MS, type GameEvent, type LegalSummary, type PublicGameView } from '@card-clash/game-engine';
import { motion } from 'motion/react';
import { ArrowLeft, Eye, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { describeEvent, phasePrompt } from '@/game/describe';
import type { GameController, Intent, TableSnapshot } from '@/game/types';
import { playSound, shout, vibrate, type SoundId } from '@/lib/sound';
import { useActivity, useSettings } from '@/lib/stores';
import { cn } from '@/lib/utils';
import { Avatar } from './avatar';
import { cardImage } from './card';
import { allCardFaces } from './card-art';
import { FxLayer, fxDuration, type Fx } from './fx-layer';
import { Hand, companions } from './hand';
import { useGameLandscape, useDeadline, useGameEvents, useMediaQuery, useTable } from './hooks';
import { ChallengePrompt, ColorPicker, MatchSummary, RoundSummary, SwapPicker } from './overlays';
import { HowToPlayButton } from './how-to-play';
import { QuickChatButton } from './quick-chat';
import { CenterPiles, NamePlate, OpponentSeat, PILE_CENTER, PORTRAIT_SEAT_LAYOUTS, SEAT_LAYOUTS, SHORT_SEAT_LAYOUTS, SeatTimer, TurnBanner, type SeatPos } from './table-parts';

type Stamp = Omit<Extract<Fx, { kind: 'stamp' }>, 'id' | 'kind'>;

/** The big word that pops over the piles for an event, if any. */
function stampFor(e: GameEvent): Stamp | null {
  switch (e.type) {
    case 'card-played': {
      const c = e.cards[0];
      if (!c) return null;
      switch (c.kind) {
        case 'skip':
          return { text: 'SKIP!', tone: 'red' };
        case 'skip_all':
          return { text: 'SKIP ALL!', tone: 'red' };
        case 'reverse':
          return { text: 'REVERSE!', tone: 'blue' };
        case 'wild_reverse_draw4':
          return { text: 'REVERSE!', tone: 'purple' };
        case 'wild_roulette':
          return { text: 'ROULETTE!', tone: 'purple' };
        case 'discard_all':
          return { text: 'DISCARD ALL!', tone: 'green' };
        case 'wild':
          return { text: 'WILD!', tone: 'purple' };
        default:
          return e.jumpIn ? { text: 'JUMP IN!', tone: 'gold' } : null;
      }
    }
    case 'penalty-stacked':
      return { text: `+${e.amount}`, tone: 'gold' };
    case 'penalty-applied':
      return { text: `+${e.amount}`, tone: 'red' };
    case 'clash-declared':
      return { text: 'CLASH!', tone: 'red' };
    case 'clash-caught':
      return { text: 'CAUGHT!', tone: 'gold' };
    case 'hands-rotated':
    case 'hands-swapped':
      return { text: 'SWAP!', tone: 'blue' };
    case 'player-eliminated':
      return { text: 'KNOCKED OUT!', tone: 'red' };
    case 'deck-reshuffled':
      return { text: 'SHUFFLE!', tone: 'green' };
    default:
      return null;
  }
}

type Hint = { text: string; tone: 'go' | 'warn' | 'wait' };

/** One short line telling the player exactly what they can do right now. */
function handHint(view: PublicGameView, mySeat: number, legal: LegalSummary, playableCount: number, jumpInCount: number): Hint | null {
  if (view.phase === 'ROUND_FINISHED' || view.phase === 'MATCH_FINISHED') return null;
  const me = view.players[mySeat];
  if (!me || me.eliminated) return { text: 'You are out of this round — watch the others play', tone: 'wait' };
  if (legal.catchTargets.length) return { text: 'Someone forgot to call CLASH! — tap Catch! on them', tone: 'warn' };
  const myTurn = view.current === mySeat;
  if (legal.canDeclareClash) {
    return myTurn && me.cardCount === 2
      ? { text: 'Two cards left — tap CLASH! before you play', tone: 'warn' }
      : { text: 'Quick — tap CLASH! before someone catches you', tone: 'warn' };
  }
  if (!myTurn) {
    if (jumpInCount) return { text: 'You have the exact same card — tap it to jump in!', tone: 'go' };
    return { text: `Waiting for ${view.players[view.current]?.name ?? '…'}…`, tone: 'wait' };
  }
  const top = view.discardTop[view.discardTop.length - 1];
  const colour = view.activeColor ? COLOR_LABELS[view.activeColor] : null;
  const topName = top ? (top.kind === 'number' ? String(top.value) : CARD_LABELS[top.kind]) : null;
  const penalty = view.pendingPenalty?.amount ?? 0;
  switch (view.phase) {
    case 'PLAYER_TURN':
      if (playableCount) {
        const match = colour && topName && top && !isWild(top) ? `Match ${colour} or ${topName}` : colour ? `Match ${colour}` : 'Your move';
        return { text: `${match} — tap a glowing card`, tone: 'go' };
      }
      return legal.canDraw ? { text: 'No card matches — tap DRAW', tone: 'go' } : null;
    case 'AFTER_DRAW':
      return playableCount ? { text: 'You can play the card you drew — tap it, or PASS', tone: 'go' } : { text: 'No luck — tap PASS', tone: 'go' };
    case 'DRAW_PENALTY':
      return playableCount
        ? { text: `Stack a draw card to pass it on, or TAKE +${penalty}`, tone: 'go' }
        : { text: `You must take +${penalty} — tap TAKE`, tone: 'warn' };
    case 'AWAITING_COLOR':
    case 'AWAITING_ROULETTE':
      return { text: 'Pick a colour', tone: 'go' };
    case 'AWAITING_SWAP':
      return { text: 'Pick a player to swap hands with', tone: 'go' };
    case 'AWAITING_CHALLENGE':
      return { text: 'Challenge the Draw Four, or take the cards', tone: 'go' };
    default:
      return null;
  }
}

function prefersReducedMotion(pref: string): boolean {
  if (pref === 'reduced') return true;
  if (pref === 'full') return false;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const SPECTATOR_LAYOUT_6: SeatPos[] = [
  { x: 9, y: 62 },
  { x: 13, y: 22 },
  { x: 37, y: 9 },
  { x: 63, y: 9 },
  { x: 87, y: 22 },
  { x: 91, y: 62 },
];

export interface GameTableProps {
  controller: GameController;
  onLeave: () => void;
  matchActions: (snap: TableSnapshot) => ReactNode;
  chat?: { onChat: (id: QuickChatId) => void; onReact: (id: ReactionId) => void } | null;
  bubbles?: Record<number, string | null>;
  headerExtra?: ReactNode;
}

function soundFor(e: GameEvent, mySeat: number | null): SoundId | null {
  switch (e.type) {
    case 'card-played': {
      const c = e.cards[0];
      if (!c) return 'play';
      if (c.kind === 'skip' || c.kind === 'skip_all') return 'skip';
      if (c.kind === 'reverse') return 'reverse';
      return isWild(c) ? 'wild' : 'play';
    }
    case 'cards-drawn':
      return e.count >= 4 ? 'penalty' : 'draw';
    case 'clash-declared':
      return 'clash';
    case 'clash-caught':
      return 'caught';
    case 'hands-rotated':
    case 'hands-swapped':
      return 'swap';
    case 'player-eliminated':
      return 'eliminated';
    case 'deck-reshuffled':
      return 'shuffle';
    case 'turn-changed':
      return e.seat === mySeat ? 'turn' : null;
    case 'round-finished':
      return e.summary.winner === mySeat ? 'win' : 'lose';
    case 'match-finished':
      return e.winner === mySeat ? 'win' : 'lose';
    default:
      return null;
  }
}

export function GameTable({ controller, onLeave, matchActions, chat, bubbles, headerExtra }: GameTableProps) {
  const snap = useTable(controller);
  const settings = useSettings();
  const setInMatch = useActivity((s) => s.setInMatch);
  const [selected, setSelected] = useState<string[]>([]);
  const [announce, setAnnounce] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fromOffset, setFromOffset] = useState({ x: 0, y: 220 });
  const [fx, setFx] = useState<Fx[]>([]);
  const tableRef = useRef<HTMLDivElement>(null);
  const fxId = useRef(0);

  const addFx = useCallback((item: Fx extends infer F ? (F extends Fx ? Omit<F, 'id'> : never) : never) => {
    const full = { ...item, id: ++fxId.current } as Fx;
    setFx((list) => [...list.slice(-8), full]);
    setTimeout(() => setFx((list) => list.filter((x) => x.id !== full.id)), fxDuration(full));
  }, []);

  const view = snap?.view ?? null;
  const me = snap?.me ?? null;
  const mySeat = me?.seat ?? null;
  const n = view?.players.length ?? 0;

  const askRotate = useGameLandscape(!!view);
  const [portraitOk, setPortraitOk] = useState(false);
  const sideSeats = useMediaQuery('(orientation: landscape) and (max-height: 880px)');
  const smallSeats = useMediaQuery('(orientation: landscape) and (max-height: 720px)');
  const compact = useMediaQuery('(max-height: 480px) and (orientation: landscape)');
  const tall = useMediaQuery('(orientation: portrait) and (min-height: 740px)');
  const narrow = useMediaQuery('(max-width: 420px)');

  // Opponents in play order starting from the next seat (spectators see everyone).
  const seats = useMemo(() => {
    if (!view) return [] as { seat: number; pos: SeatPos }[];
    const layouts = sideSeats ? SHORT_SEAT_LAYOUTS : tall ? PORTRAIT_SEAT_LAYOUTS : SEAT_LAYOUTS;
    if (mySeat === null) {
      const layout = sideSeats ? (SHORT_SEAT_LAYOUTS[n] ?? []) : n === 6 ? SPECTATOR_LAYOUT_6 : (SEAT_LAYOUTS[n] ?? []);
      return view.players.map((p, i) => ({ seat: p.seat, pos: layout[i] ?? { x: 50, y: 10 } }));
    }
    const layout = layouts[n - 1] ?? [];
    return Array.from({ length: n - 1 }, (_, i) => ({ seat: (mySeat + i + 1) % n, pos: layout[i]! }));
  }, [view, mySeat, n, sideSeats, tall]);

  // Stop the page behind the table from scrolling (address-bar bounce, stray overflow).
  useEffect(() => {
    document.documentElement.dataset.inGame = '';
    return () => {
      delete document.documentElement.dataset.inGame;
    };
  }, []);

  // Warm the image cache with every card face, so a card never appears blank the first time it is seen.
  useEffect(() => {
    for (const face of allCardFaces()) new Image().src = cardImage(face);
  }, []);

  useEffect(() => {
    if (!view) return;
    document.body.dataset.theme = view.rules.mode;
    return () => {
      delete document.body.dataset.theme;
    };
  }, [view?.rules.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setInMatch(!!view && view.phase !== 'MATCH_FINISHED');
    return () => setInMatch(false);
  }, [view?.phase, setInMatch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drop selections that are no longer in hand or playable.
  useEffect(() => {
    if (!me) return setSelected([]);
    setSelected((sel) => sel.filter((id) => me.hand.some((c) => c.id === id)));
  }, [me?.hand]); // eslint-disable-line react-hooks/exhaustive-deps

  useGameEvents(controller, (e) => {
    const v = controller.getSnapshot()?.view;
    const s = soundFor(e, mySeat);
    if (s) playSound(s);
    if (e.type === 'clash-declared') shout('Clash!');
    if (e.type === 'turn-changed' && e.seat === mySeat) vibrate(30);
    if (e.type === 'cards-drawn' && e.seat === mySeat && e.count >= 4) vibrate([40, 40, 80]);
    const el = tableRef.current;
    // Pixel offset from the piles to a seat (or to my hand below the table).
    const offsetTo = (seat: number) => {
      const pos = seats.find((x) => x.seat === seat)?.pos;
      if (seat === mySeat || !pos || !el) return { x: 0, y: (el?.clientHeight ?? 400) * ((100 - PILE_CENTER.y) / 100) + 60 };
      return { x: ((pos.x - PILE_CENTER.x) / 100) * el.clientWidth, y: ((pos.y - PILE_CENTER.y) / 100) * el.clientHeight };
    };
    if (e.type === 'card-played') setFromOffset(offsetTo(e.seat));
    const reduce = prefersReducedMotion(settings.motion);
    if (!reduce) {
      if (e.type === 'cards-drawn' && e.count > 0) {
        // Your own new cards fly from the pile into your hand themselves.
        if (e.seat !== mySeat) {
          const o = offsetTo(e.seat);
          addFx({ kind: 'fly', dx: o.x, dy: o.y, count: e.count });
        }
      }
      if (e.type === 'color-chosen') addFx({ kind: 'ripple', color: e.color });
      if (e.type === 'clash-caught') {
        const o = offsetTo(e.seat);
        // For your own seat, land on your avatar rather than the middle of your hand.
        const mine = e.seat === mySeat;
        addFx({ kind: 'hammer', dx: mine ? -(el?.clientWidth ?? 0) * 0.42 : o.x, dy: o.y, penalty: e.penalty, labelLeft: mine || o.x < -(el?.clientWidth ?? 0) * 0.3 });
      }
    }
    const stamp = e.type === 'turn-changed' && e.seat === mySeat ? ({ text: 'YOUR TURN!', tone: 'gold' } as const) : stampFor(e);
    if (stamp) addFx({ kind: 'stamp', ...stamp });
    if (!v) return;
    const text = describeEvent(e, v, mySeat);
    // Moves are not shown as text on screen; they are only announced to screen readers.
    if (text) setAnnounce(text);
  });

  const send = useCallback(
    async (intent: Intent) => {
      if (busy) return;
      setBusy(true);
      try {
        const r = await controller.send(intent);
        if (!r.ok) {
          setError(r.code === 'STALE_VERSION' ? 'The table moved on — try again.' : r.message);
          vibrate(60);
          setTimeout(() => setError(null), 2600);
        } else {
          setSelected([]);
        }
      } finally {
        setBusy(false);
      }
    },
    [controller, busy],
  );

  // Remember which cards were in your hand, so a card that leaves it for the pile can travel there.
  const handIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    handIds.current = new Set(me?.hand.map((c) => c.id) ?? []);
  }, [me?.hand]);
  const topId = view?.discardTop[view.discardTop.length - 1]?.id ?? null;
  // Decided once per top card, the moment it appears (later renders must not switch its animation).
  const topOrigin = useRef<{ id: string | null; fromHand: boolean }>({ id: null, fromHand: false });
  if (topOrigin.current.id !== topId) topOrigin.current = { id: topId, fromHand: !!topId && handIds.current.has(topId) };
  const topFromHand = topOrigin.current.fromHand;

  const colorCounts = useMemo(() => {
    const out: Partial<Record<Color, number>> = {};
    for (const c of me?.hand ?? []) if (c.color) out[c.color] = (out[c.color] ?? 0) + 1;
    return out;
  }, [me?.hand]);

  const legal = me?.legal;
  const canAct = !!me && !me.stale && !busy;
  const playable = useMemo(() => new Set(canAct ? (legal?.playable ?? []) : []), [legal, canAct]);
  const jumpIn = useMemo(() => new Set(canAct ? (legal?.jumpIn ?? []) : []), [legal, canAct]);

  const playCards = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      // The first card must be playable on the pile; the rest share its rank.
      const first = ids.find((id) => playable.has(id) || jumpIn.has(id)) ?? ids[0]!;
      void send({ type: 'play', cardIds: [first, ...ids.filter((id) => id !== first)] });
    },
    [send, playable, jumpIn],
  );

  const onCardTap = useCallback(
    (card: Card) => {
      if (!me || !canAct) return;
      if (jumpIn.has(card.id)) return playCards([card.id]);
      if (selected.includes(card.id)) return playCards(selected);
      if (selected.length) {
        // Adding to a multi-play selection.
        const base = me.hand.find((c) => c.id === selected[0]);
        if (base && companions(base, me.hand, playable).some((c) => c.id === card.id)) {
          setSelected((s) => [...s, card.id]);
          return;
        }
      }
      if (!playable.has(card.id)) {
        setError(me.legal.isActing ? "That card doesn't match." : "It's not your turn.");
        setTimeout(() => setError(null), 1500);
        return;
      }
      const multi = view?.rules.multiPlay && view.phase === 'PLAYER_TURN' && companions(card, me.hand, playable).length > 0;
      if (multi) setSelected([card.id]);
      else playCards([card.id]);
    },
    [me, canAct, jumpIn, selected, playable, playCards, view],
  );

  // Keyboard shortcuts: D draw, P pass, A accept, C call CLASH!, Esc clear selection.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement || ev.metaKey || ev.ctrlKey || document.querySelector('[role="dialog"]')) return;
      const k = ev.key.toLowerCase();
      if (k === 'd' && legal?.canDraw && canAct) void send({ type: 'draw' });
      else if (k === 'p' && legal?.canPass && canAct) void send({ type: 'pass' });
      else if (k === 'a' && legal?.canAcceptPenalty && canAct) void send({ type: 'accept' });
      else if (k === 'c' && legal?.canDeclareClash && canAct) void send({ type: 'declare-clash' });
      else if (k === 'escape') setSelected([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [legal, canAct, send]);

  const totalMs = view?.phase === 'ROUND_FINISHED' ? ROUND_BREAK_MS : (view?.rules.turnTimerSec ?? 0) * 1000;
  const timer = useDeadline(view?.deadline ?? null, totalMs, snap?.clockOffset ?? 0);

  if (!snap || !view) {
    return (
      <div className="fixed inset-0 grid place-items-center text-[var(--color-muted)]" role="status">
        Loading table…
      </div>
    );
  }

  const meP = mySeat !== null ? view.players[mySeat] : null;
  const turnLive = !['ROUND_FINISHED', 'MATCH_FINISHED'].includes(view.phase);
  const myTurn = view.current === mySeat && turnLive;
  const pending = view.pending;
  const showColor = !!legal && canAct && (legal.chooseColor || legal.chooseRouletteColor);
  const showSwap = !!legal && canAct && legal.swapTargets.length > 0;
  const showChallenge = !!legal && canAct && legal.canChallenge && pending?.kind === 'challenge';
  const result = snap.result;
  // While a choice panel is open over the table, it does the explaining.
  const hint = me && legal && !showColor && !showChallenge ? handHint(view, mySeat!, legal, playable.size, jumpIn.size) : null;
  const hintEl = hint && (
    <motion.div
      key={hint.text}
      initial={{ y: 8, opacity: 0, scale: 0.95 }}
      animate={{ y: 0, opacity: 1, scale: 1 }}
      className={cn(
        'max-w-full rounded-full px-3 py-1 text-center text-sm font-extrabold shadow-[0_3px_0_rgb(0_0_0/0.3)] sm:text-base',
        compact && 'truncate px-2 py-0.5 text-xs sm:text-xs',
        hint.tone === 'go' && 'border-2 border-white bg-gradient-to-b from-amber-200 to-amber-400 text-[#3b1d00]',
        hint.tone === 'warn' && 'border-2 border-white bg-gradient-to-b from-rose-500 to-rose-700 text-white',
        hint.tone === 'wait' && 'bg-black/45 text-white/85',
      )}
      data-testid="hand-hint"
    >
      {hint.text}
    </motion.div>
  );

  return (
    // Pinned to the visible screen (not 100dvh, which some mobile browsers size past their toolbars).
    <div className="table-room safe-pad fixed inset-0 grid select-none grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden" data-theme={view.rules.mode} data-testid="game-table">
      {/* Header */}
      <header className="relative z-20 flex items-center gap-2 px-1">
        <Button variant="ghost" size="icon" onClick={onLeave} aria-label="Leave game">
          <ArrowLeft />
        </Button>
        <TurnBanner
          view={view}
          mySeat={mySeat}
          timer={turnLive ? timer : null}
          prompt={phasePrompt(view, mySeat)}
        />
        {headerExtra}
        <HowToPlayButton />
        <span className="sr-only">
          {view.rules.mode === 'no_mercy' ? 'No Mercy' : view.rules.mode === 'classic' ? 'Classic' : 'Custom'}, round {view.round}
        </span>
        {snap.spectatorCount > 0 && (
          <span className="flex items-center gap-1 rounded-full bg-black/40 px-2 py-1 text-xs" aria-label={`${snap.spectatorCount} watching`}>
            <Eye className="size-3.5" /> {snap.spectatorCount}
          </span>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={settings.muted ? 'Unmute sound' : 'Mute sound'}
          onClick={() => settings.set({ muted: !settings.muted })}
        >
          {settings.muted ? <VolumeX /> : <Volume2 />}
        </Button>
      </header>

      {/* Table */}
      <div ref={tableRef} className="relative min-h-0">
        <div className="table-oval pointer-events-none" aria-hidden="true">
          <div className="table-watermark z-[1]">CARD CLASH</div>
        </div>
        {seats.map(({ seat, pos }) => {
          const p = view.players[seat]!;
          return (
            <OpponentSeat
              key={seat}
              player={p}
              pos={pos}
              active={view.current === seat && turnLive}
              dimmed={turnLive && view.current !== seat}
              timer={view.current === seat ? timer : null}
              connection={snap.connection?.[seat]}
              canCatch={!!legal && canAct && legal.catchTargets.includes(seat)}
              onCatch={() => void send({ type: 'catch-clash', target: seat })}
              bubble={bubbles?.[seat] ?? null}
              compact={smallSeats || (sideSeats && n >= 5)}
              maxFan={narrow ? 4 : 6}
            />
          );
        })}
        <CenterPiles
          view={view}
          canDraw={!!legal?.canDraw && canAct}
          onDraw={() => void send({ type: 'draw' })}
          glyphs={settings.colorBlindGlyphs}
          fromOffset={fromOffset}
          fromHand={topFromHand}
        />
        <FxLayer items={fx} />
        <div className="sr-only" aria-live="polite" role="status">
          {announce}
        </div>
        {error && (
          <div role="alert" className="absolute left-1/2 top-2 z-30 -translate-x-1/2 animate-shake rounded-xl bg-rose-600 px-3 py-1.5 text-sm font-semibold shadow-lg">
            {error}
          </div>
        )}
      </div>

      {/* Bottom: my seat, actions, hand */}
      <footer className="relative z-20">
        {me && meP ? (
          <>
            {myTurn && <div className="hand-glow pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[85%]" aria-hidden="true" />}
            {hint && !compact && <div className="mb-1.5 flex justify-center px-2">{hintEl}</div>}
            <div className="flex flex-wrap items-center justify-center gap-2 px-2">
              <div className="relative mr-auto flex items-center gap-2">
                <div className={cn('relative rounded-[28%]', myTurn && 'seat-glow')}>
                  <Avatar avatar={meP.avatar} color={meP.color} size={compact ? 32 : 42} framed />
                  {myTurn && timer && <SeatTimer fraction={timer.fraction} size={compact ? 32 : 42} urgent={timer.seconds <= 5} />}
                </div>
                <div className="flex min-w-0 flex-col items-start gap-0.5 leading-tight">
                  <NamePlate name={meP.name} color={meP.color} className="max-w-[8rem]" />
                  <div className="text-xs font-semibold text-white/80">
                    {view.rules.matchFormat === 'points' ? `${meP.points} pts` : `${meP.roundWins} round wins`}
                    {myTurn && timer ? (
                      <span className={cn('ml-1 rounded-full px-1.5 font-black tabular-nums', timer.seconds <= 5 ? 'bg-rose-600 text-white' : 'bg-amber-300 text-black')}>
                        {timer.seconds}s
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
              {hint && compact && <div className="min-w-0 flex-1">{hintEl}</div>}
              {selected.length > 0 && (
                <>
                  <button type="button" className="game-btn game-btn-green" onClick={() => playCards(selected)} disabled={!canAct}>
                    Play {selected.length}
                  </button>
                  <button type="button" className="game-btn game-btn-slate" onClick={() => setSelected([])}>
                    Cancel
                  </button>
                </>
              )}
              {legal?.canAcceptPenalty && (
                <button
                  type="button"
                  className="game-btn game-btn-red"
                  data-attention={playable.size === 0}
                  onClick={() => void send({ type: 'accept' })}
                  disabled={!canAct}
                  data-testid="accept-penalty"
                >
                  Take +{view.pendingPenalty?.amount ?? 0}
                </button>
              )}
              {legal?.canDraw && (
                <button
                  type="button"
                  className="game-btn game-btn-blue"
                  data-attention={playable.size === 0}
                  onClick={() => void send({ type: 'draw' })}
                  disabled={!canAct}
                  data-testid="draw-button"
                >
                  Draw
                </button>
              )}
              {legal?.canPass && (
                <button
                  type="button"
                  className="game-btn game-btn-slate"
                  data-attention={playable.size === 0}
                  onClick={() => void send({ type: 'pass' })}
                  disabled={!canAct}
                  data-testid="pass-button"
                >
                  Pass
                </button>
              )}
              {chat && <QuickChatButton onChat={chat.onChat} onReact={chat.onReact} />}
              <button
                type="button"
                className="clash-btn ml-1 size-14 text-sm sm:size-[4.5rem] sm:text-base [@media(max-height:480px)]:size-11 [@media(max-height:480px)]:text-[10px]"
                onClick={() => {
                  if (legal?.canDeclareClash && canAct) return void send({ type: 'declare-clash' });
                  // Not a dead button: say when calling is possible.
                  setError(meP.clashDeclared ? 'You already called CLASH!' : 'Call CLASH! when you have 2 cards and can play one — or right after playing down to 1.');
                  setTimeout(() => setError(null), 2400);
                }}
                aria-disabled={!legal?.canDeclareClash || !canAct}
                data-live={!!legal?.canDeclareClash && canAct}
                title={legal?.canDeclareClash ? 'Call CLASH! now (C)' : 'Call CLASH! when you are about to have one card left'}
                data-testid="clash-button"
              >
                <span className="relative">CLASH!</span>
              </button>
            </div>
            {bubbles?.[mySeat!] && (
              <div className="absolute -top-8 left-4 rounded-xl bg-white px-2 py-1 text-xs font-bold text-black shadow">{bubbles[mySeat!]}</div>
            )}
            <Hand
              cards={me.hand}
              playable={playable}
              jumpIn={jumpIn}
              selected={selected}
              sorted={settings.sortHand}
              glyphs={settings.colorBlindGlyphs}
              interactive={canAct}
              myTurn={myTurn}
              short={compact}
              onCardTap={onCardTap}
              onDragPlay={onCardTap}
              discardTopId={topId}
            />
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 p-4 text-sm text-[var(--color-muted)]">
            <Eye className="size-4" /> You are watching this match.
            {chat && <QuickChatButton onChat={chat.onChat} onReact={chat.onReact} disabled />}
          </div>
        )}
      </footer>

      <ColorPicker
        open={showColor}
        roulette={!!legal?.chooseRouletteColor}
        glyphs={settings.colorBlindGlyphs}
        counts={colorCounts}
        onPick={(color) => void send({ type: 'choose-color', color })}
      />
      <SwapPicker open={showSwap} view={view} targets={legal?.swapTargets ?? []} onPick={(target) => void send({ type: 'swap', target })} />
      {pending?.kind === 'challenge' && (
        <ChallengePrompt
          open={showChallenge}
          view={view}
          amount={pending.amount}
          offender={pending.offender}
          onChallenge={() => void send({ type: 'challenge' })}
          onAccept={() => void send({ type: 'accept' })}
        />
      )}
      {view.phase === 'ROUND_FINISHED' && (
        <RoundSummary
          view={view}
          mySeat={mySeat}
          canReady={!!legal?.canReady && !busy}
          onReady={() => void send({ type: 'round-ready' })}
          secondsLeft={timer?.seconds ?? null}
        />
      )}
      {view.phase === 'MATCH_FINISHED' && result && <MatchSummary result={result} mySeat={mySeat} actions={matchActions(snap)} />}
      {askRotate && !portraitOk && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/85 p-6 text-center" role="dialog" aria-label="Turn your phone" data-testid="rotate-prompt">
          <div className="flex flex-col items-center gap-4">
            <RotateCw className="size-14 text-amber-300" aria-hidden="true" />
            <div className="text-xl font-black">Turn your phone sideways</div>
            <div className="max-w-xs text-sm text-white/75">The table is built for landscape. Rotate your phone to play.</div>
            <button type="button" className="game-btn game-btn-slate" onClick={() => setPortraitOk(true)}>
              Play upright anyway
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
