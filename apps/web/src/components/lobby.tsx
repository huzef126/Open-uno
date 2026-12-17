'use client';

import type { RoomDto, MeInRoomDto } from '@card-clash/shared-types';
import { Bot, Check, Copy, Crown, Eye, LogOut, Play, Share2, UserMinus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/game/avatar';
import { MatchSettings, type MatchSettingsValue } from '@/components/match-settings';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/controls';
import { emitAck } from '@/lib/socket';
import { cn } from '@/lib/utils';

function toSettings(room: RoomDto): MatchSettingsValue {
  return {
    mode: room.settings.mode,
    matchFormat: room.settings.matchFormat,
    turnTimerSec: room.settings.turnTimerSec,
    aiDifficulty: room.settings.aiDifficulty,
    players: room.settings.maxPlayers,
    allowSpectators: room.settings.allowSpectators,
    bots: 0,
    rules: room.settings.mode === 'custom' ? room.rules : {},
  };
}

export function Lobby({ room, me, onLeave }: { room: RoomDto; me: MeInRoomDto; onLeave: () => void }) {
  const isHost = room.hostId === me.guestId;
  const mySeat = me.seat !== null ? room.seats[me.seat] : null;
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<MatchSettingsValue>(() => toSettings(room));
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the form in sync with the server (another host change, or validation).
  useEffect(() => setDraft(toSettings(room)), [room]);

  const act = async (event: Parameters<typeof emitAck>[0], payload: unknown = {}) => {
    const r = await emitAck(event, payload);
    if (!r.ok) setError(r.error.message);
    else setError(null);
  };

  const onSettings = (v: MatchSettingsValue) => {
    setDraft(v);
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      void act('room:update-settings', {
        mode: v.mode,
        maxPlayers: v.players,
        matchFormat: v.matchFormat,
        turnTimerSec: v.turnTimerSec,
        allowSpectators: v.allowSpectators,
        aiDifficulty: v.aiDifficulty,
        rules: v.mode === 'custom' ? v.rules : {},
      });
    }, 350);
  };

  const link = typeof window !== 'undefined' ? `${window.location.origin}/room/${room.code}` : '';
  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title: 'Card Clash', text: `Join my Card Clash room: ${room.code}`, url: link }).catch(() => undefined);
    } else {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  const seated = room.seats.filter(Boolean).length;
  const everyoneReady = room.seats.every((s) => !s || s.isHost || s.isReady);

  return (
    <div className="space-y-4">
      <Panel className="flex flex-col items-center gap-2 text-center">
        <div className="text-xs uppercase tracking-widest text-[var(--color-muted)]">Room code</div>
        <div className="font-mono text-5xl font-black tracking-[0.25em]" data-testid="room-code">
          {room.code}
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(room.code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy code'}
          </Button>
          <Button variant="secondary" size="sm" onClick={share}>
            <Share2 /> Invite
          </Button>
        </div>
        {me.spectator && (
          <p className="flex items-center gap-1 text-sm text-[var(--color-muted)]">
            <Eye className="size-4" /> You are watching. The match will appear here when it starts.
          </p>
        )}
      </Panel>

      <Panel>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold">
            Players {seated}/{room.settings.maxPlayers}
          </h2>
          {room.spectatorCount > 0 && (
            <span className="flex items-center gap-1 text-xs text-[var(--color-muted)]">
              <Eye className="size-3.5" /> {room.spectatorCount} watching
            </span>
          )}
        </div>
        <ul className="space-y-1.5" data-testid="lobby-seats">
          {room.seats.map((s, i) =>
            s ? (
              <li key={i} className={cn('flex items-center gap-3 rounded-xl px-3 py-2', s.guestId === me.guestId ? 'bg-white/15' : 'bg-white/5')}>
                <Avatar avatar={s.avatar} color={s.color} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate font-semibold">
                    {s.name}
                    {s.isHost && <Crown className="size-4 text-amber-300" aria-label="Host" />}
                    {s.kind === 'bot' && <Bot className="size-4 text-sky-300" aria-label="AI player" />}
                  </div>
                  <div className="text-xs text-[var(--color-muted)]">
                    {s.kind === 'bot'
                      ? `AI · ${s.botDifficulty}`
                      : !s.connected
                        ? 'Reconnecting…'
                        : s.isHost
                          ? 'Host'
                          : s.isReady
                            ? 'Ready'
                            : 'Not ready'}
                  </div>
                </div>
                {s.kind === 'human' && !s.isHost && (
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-bold', s.isReady ? 'bg-emerald-500 text-black' : 'bg-white/10')}>
                    {s.isReady ? 'Ready' : '…'}
                  </span>
                )}
                {isHost && s.kind === 'bot' && (
                  <Button size="sm" variant="ghost" aria-label={`Remove ${s.name}`} onClick={() => act('room:remove-bot', { seat: i })}>
                    <X />
                  </Button>
                )}
                {isHost && s.kind === 'human' && s.guestId !== me.guestId && (
                  <>
                    <Button size="sm" variant="ghost" aria-label={`Make ${s.name} host`} onClick={() => act('room:transfer-host', { guestId: s.guestId })}>
                      <Crown />
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Remove ${s.name} from the room`} onClick={() => act('room:kick-player', { guestId: s.guestId })}>
                      <UserMinus />
                    </Button>
                  </>
                )}
              </li>
            ) : (
              <li key={i} className="flex items-center gap-3 rounded-xl border border-dashed border-white/15 px-3 py-2 text-sm text-[var(--color-muted)]">
                <span className="flex-1">Empty seat</span>
                {isHost && (
                  <Button size="sm" variant="secondary" onClick={() => act('room:add-bot', { difficulty: room.settings.aiDifficulty })}>
                    <Bot /> Add AI
                  </Button>
                )}
              </li>
            ),
          )}
        </ul>
      </Panel>

      <Panel>
        <h2 className="mb-3 font-bold">Match settings {isHost ? '' : '(host decides)'}</h2>
        <MatchSettings value={draft} onChange={onSettings} variant="lobby" disabled={!isHost} />
      </Panel>

      {error && (
        <p role="alert" className="rounded-xl bg-rose-950/60 p-3 text-sm text-rose-200 ring-1 ring-rose-500/40">
          {error}
        </p>
      )}

      <div className="sticky bottom-2 z-10 grid gap-2 sm:grid-cols-2">
        {isHost ? (
          <Button size="lg" onClick={() => act('game:start')} disabled={seated < 2 || !everyoneReady} data-testid="start-match">
            <Play /> {seated < 2 ? 'Need 2+ players' : everyoneReady ? 'Start match' : 'Waiting for ready…'}
          </Button>
        ) : mySeat ? (
          <Button size="lg" variant={mySeat.isReady ? 'secondary' : 'primary'} onClick={() => act('room:ready', { ready: !mySeat.isReady })} data-testid="ready-toggle">
            <Check /> {mySeat.isReady ? 'Not ready' : 'I’m ready'}
          </Button>
        ) : (
          <div />
        )}
        <Button size="lg" variant="ghost" onClick={onLeave}>
          <LogOut /> Leave room
        </Button>
      </div>
    </div>
  );
}
