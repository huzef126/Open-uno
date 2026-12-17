'use client';

import { QUICK_CHAT, REACTIONS, type QuickChatId, type ReactionId } from '@card-clash/game-config';
import type { ChatMessageDto, ReactionDto, RoomDto, RoomJoinedDto, MeInRoomDto } from '@card-clash/shared-types';
import { Check, Home, LogOut, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Confetti } from '@/components/game/confetti';
import { GameTable } from '@/components/game/game-table';
import { Lobby } from '@/components/lobby';
import { PageShell, RequireProfile } from '@/components/page-shell';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/controls';
import { OnlineController } from '@/game/online-controller';
import { ApiFailure, ensureSession } from '@/lib/api';
import { playSound } from '@/lib/sound';
import { connectSocket, emitAck, getSocket, syncClock } from '@/lib/socket';
import { useProfile, useSettings } from '@/lib/stores';

type Status =
  | { kind: 'connecting' }
  | { kind: 'ready' }
  | { kind: 'in-progress' }
  | { kind: 'error'; message: string }
  | { kind: 'closed'; reason: string };

function RoomPage() {
  const router = useRouter();
  const profile = useProfile((s) => s.profile)!;
  const showChat = useSettings((s) => s.showChat);
  const [code, setCode] = useState('');
  const [room, setRoom] = useState<RoomDto | null>(null);
  const [me, setMe] = useState<MeInRoomDto | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'connecting' });
  const [controller, setController] = useState<OnlineController | null>(null);
  const [bubbles, setBubbles] = useState<Record<number, string | null>>({});
  const [online, setOnline] = useState(true);
  const leaving = useRef(false);

  const applyJoined = useCallback((j: RoomJoinedDto) => {
    setRoom(j.room);
    setMe(j.me);
    setStatus({ kind: 'ready' });
  }, []);

  /** Re-attach to the room (after a refresh or a dropped connection), or join it for the first time. */
  const join = useCallback(
    async (roomCode: string, watch: boolean) => {
      const again = await emitAck<RoomJoinedDto>('game:reconnect', { code: roomCode });
      if (again.ok) return applyJoined(again.data);
      if (again.error.code === 'NOT_FOUND') return setStatus({ kind: 'error', message: 'This room has closed or the code is wrong.' });
      const r = await emitAck<RoomJoinedDto>(watch ? 'spectator:join' : 'room:join', watch ? { code: roomCode } : { code: roomCode, asSpectator: false });
      if (r.ok) return applyJoined(r.data);
      if (r.error.code === 'ROOM_IN_PROGRESS') return setStatus({ kind: 'in-progress' });
      setStatus({ kind: 'error', message: r.error.message });
    },
    [applyJoined],
  );

  useEffect(() => {
    const roomCode = decodeURIComponent(window.location.pathname.split('/').filter(Boolean).pop() ?? '').toUpperCase();
    const watch = new URLSearchParams(window.location.search).get('watch') === '1';
    setCode(roomCode);
    const socket = getSocket();
    const ctl = new OnlineController(socket);
    setController(ctl);

    const onRoom = (r: RoomDto) => setRoom(r);
    const onClosed = (p: { reason: string }) => {
      if (!leaving.current) setStatus({ kind: 'closed', reason: p.reason });
    };
    const bubble = (seat: number | null, text: string) => {
      if (seat === null) return;
      setBubbles((b) => ({ ...b, [seat]: text }));
      setTimeout(() => setBubbles((b) => (b[seat] === text ? { ...b, [seat]: null } : b)), 2800);
    };
    const onChat = (m: ChatMessageDto) => {
      if (!useSettings.getState().showChat) return;
      bubble(m.seat, QUICK_CHAT[m.messageId]);
      playSound('chat');
    };
    const onReaction = (m: ReactionDto) => {
      if (!useSettings.getState().showChat) return;
      bubble(m.seat, REACTIONS[m.reactionId]);
    };
    const onConnect = () => {
      setOnline(true);
      // Socket.IO reconnected after a drop: re-attach and receive the full current state.
      void syncClock().then((offset) => (ctl.clockOffset = offset));
      if (roomCode) void join(roomCode, watch);
    };
    const onDisconnect = () => setOnline(false);
    socket.on('room:updated', onRoom);
    socket.on('room:closed', onClosed);
    socket.on('chat:message', onChat);
    socket.on('chat:reaction', onReaction);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    void (async () => {
      try {
        await ensureSession(profile);
        if (socket.connected) onConnect();
        else await connectSocket();
      } catch (e) {
        setStatus({
          kind: 'error',
          message: e instanceof ApiFailure ? e.message : 'Could not connect to the game server. Check your connection and try again.',
        });
      }
    })();

    return () => {
      socket.off('room:updated', onRoom);
      socket.off('room:closed', onClosed);
      socket.off('chat:message', onChat);
      socket.off('chat:reaction', onReaction);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      ctl.dispose();
    };
  }, [join]); // eslint-disable-line react-hooks/exhaustive-deps

  const leave = async () => {
    leaving.current = true;
    await emitAck('room:leave', {});
    router.push('/');
  };

  const confirmLeave = async () => {
    const inMatch = room?.status === 'playing' && me?.seat !== null;
    if (inMatch && useSettings.getState().confirmLeave && !window.confirm('Leave the match? An AI will finish it for you and it counts as a loss.')) return;
    await leave();
  };

  if (status.kind === 'error' || status.kind === 'closed' || status.kind === 'in-progress') {
    return (
      <PageShell title={code ? `Room ${code}` : 'Room'}>
        <Panel className="space-y-3 text-center">
          <p>
            {status.kind === 'error'
              ? status.message
              : status.kind === 'in-progress'
                ? 'This match has already started.'
                : status.reason === 'kicked'
                  ? 'The host removed you from the room.'
                  : status.reason === 'expired'
                    ? 'The room expired after being idle.'
                    : 'The room has closed.'}
          </p>
          <div className="flex justify-center gap-2">
            {status.kind === 'in-progress' && (
              <Button onClick={() => window.location.assign(`/room/${code}?watch=1`)}>Watch instead</Button>
            )}
            <Button variant="secondary" asChild>
              <Link href="/">
                <Home /> Home
              </Link>
            </Button>
          </div>
        </Panel>
      </PageShell>
    );
  }

  if (!room || !me || status.kind === 'connecting') {
    return (
      <div className="felt grid min-h-dvh place-items-center text-[var(--color-muted)]" role="status">
        Connecting to room {code}…
      </div>
    );
  }

  const offlineBanner = !online && (
    <div role="status" className="fixed inset-x-0 top-0 z-[70] bg-amber-500 py-1 text-center text-sm font-semibold text-black">
      Connection lost — reconnecting…
    </div>
  );

  if (room.status === 'waiting') {
    return (
      <PageShell title="Lobby" back={null}>
        {offlineBanner}
        <Lobby room={room} me={me} onLeave={() => void leave()} />
      </PageShell>
    );
  }

  const myVote = room.rematch?.votes[me.guestId];
  return (
    <>
      {offlineBanner}
      {controller && (
        <GameTable
          controller={controller}
          onLeave={() => void confirmLeave()}
          chat={
            showChat && me.seat !== null
              ? {
                  onChat: (id: QuickChatId) => void emitAck('chat:quick-message', { id }),
                  onReact: (id: ReactionId) => void emitAck('chat:reaction', { id }),
                }
              : null
          }
          bubbles={bubbles}
          headerExtra={<span className="rounded-full bg-black/40 px-2 py-1 font-mono text-xs font-bold">{room.code}</span>}
          matchActions={() =>
            me.seat !== null && room.rematch ? (
              <>
                <span className="mr-auto self-center text-sm text-[var(--color-muted)]">
                  Rematch? {Object.values(room.rematch.votes).filter(Boolean).length} yes
                </span>
                <Button variant="secondary" onClick={() => void emitAck('rematch:vote', { accept: false })} disabled={myVote === false}>
                  <X /> Back to lobby
                </Button>
                <Button onClick={() => void emitAck('rematch:vote', { accept: true })} disabled={myVote === true} data-testid="rematch-yes">
                  <Check /> {myVote ? 'Waiting…' : 'Rematch'}
                </Button>
              </>
            ) : (
              <Button variant="secondary" onClick={() => void leave()}>
                <LogOut /> Leave
              </Button>
            )
          }
        />
      )}
      <Confetti controller={controller} />
    </>
  );
}

export default function Page() {
  return (
    <RequireProfile>
      <RoomPage />
    </RequireProfile>
  );
}
