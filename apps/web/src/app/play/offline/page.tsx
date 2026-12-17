'use client';

import { AVATARS, BOT_NAMES, MODE_LABELS, PROFILE_COLORS, validateRuleSet } from '@card-clash/game-config';
import { createMatch, cryptoRng, shuffleInPlace } from '@card-clash/game-engine';
import { Play, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DEFAULT_MATCH, MatchSettings, effectiveRules, type MatchSettingsValue } from '@/components/match-settings';
import { PageShell, RequireProfile } from '@/components/page-shell';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/controls';
import { deleteGame, listGames, saveGame, type OfflineSave } from '@/lib/offline-db';
import { useProfile } from '@/lib/stores';
import { newId } from '@/lib/utils';

const LAST_KEY = 'cc-offline-setup';

function OfflineSetup() {
  const router = useRouter();
  const profile = useProfile((s) => s.profile)!;
  const [value, setValue] = useState<MatchSettingsValue>({ ...DEFAULT_MATCH, turnTimerSec: 0 });
  const [saves, setSaves] = useState<OfflineSave[] | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    try {
      const last = localStorage.getItem(LAST_KEY);
      if (last) setValue({ ...DEFAULT_MATCH, ...(JSON.parse(last) as Partial<MatchSettingsValue>) });
    } catch {
      /* ignore corrupt settings */
    }
    void listGames().then(setSaves).catch(() => setSaves([]));
  }, []);

  const rules = effectiveRules(value);
  const issues = validateRuleSet(rules, value.players);

  const start = async () => {
    if (issues.length) return;
    setStarting(true);
    localStorage.setItem(LAST_KEY, JSON.stringify(value));
    const rng = cryptoRng();
    const names = shuffleInPlace([...BOT_NAMES], rng);
    const avatars = shuffleInPlace(AVATARS.filter((a) => a !== profile.avatar), rng);
    const colors = shuffleInPlace(PROFILE_COLORS.filter((c) => c !== profile.color), rng);
    const id = newId().slice(0, 16);
    const participants = [
      { id: 'me', name: profile.displayName, avatar: profile.avatar, color: profile.color, isBot: false },
      ...Array.from({ length: value.players - 1 }, (_, i) => ({
        id: `bot-${i}`,
        name: names[i]!,
        avatar: avatars[i % avatars.length]!,
        color: colors[i % colors.length]!,
        isBot: true,
      })),
    ];
    const { state } = createMatch({ matchId: id, rules, participants }, { rng, now: Date.now() });
    const save: OfflineSave = { id, createdAt: Date.now(), updatedAt: Date.now(), difficulty: value.aiDifficulty, state, recorded: false };
    await saveGame(save);
    router.push(`/play/offline/${id}`);
  };

  return (
    <PageShell title="Play vs Computer">
      <div className="space-y-4">
        {saves && saves.length > 0 && (
          <Panel>
            <h2 className="mb-2 font-bold">Continue a game</h2>
            <ul className="space-y-2">
              {saves.slice(0, 5).map((s) => (
                <li key={s.id} className="flex items-center gap-2 rounded-xl bg-white/5 p-2">
                  <div className="flex-1 text-sm">
                    <div className="font-semibold">
                      {MODE_LABELS[s.state.rules.mode]} · {s.state.players.length} players · round {s.state.round}
                    </div>
                    <div className="text-xs text-[var(--color-muted)]">
                      {s.state.players[0]?.hand.length ?? 0} cards in hand · saved {new Date(s.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <Button size="sm" onClick={() => router.push(`/play/offline/${s.id}`)}>
                    <Play /> Resume
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Delete saved game"
                    onClick={async () => {
                      await deleteGame(s.id);
                      setSaves((all) => all?.filter((x) => x.id !== s.id) ?? null);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel>
          <MatchSettings value={value} onChange={setValue} variant="offline" />
        </Panel>
        <Button size="lg" className="w-full" onClick={start} disabled={starting || issues.length > 0} data-testid="start-offline">
          {starting ? 'Dealing…' : 'Start game'}
        </Button>
      </div>
    </PageShell>
  );
}

export default function Page() {
  return (
    <RequireProfile>
      <OfflineSetup />
    </RequireProfile>
  );
}
