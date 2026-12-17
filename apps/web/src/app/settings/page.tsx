'use client';

import { useState } from 'react';
import { PageShell } from '@/components/page-shell';
import { ProfileEditor } from '@/components/profile-editor';
import { Button } from '@/components/ui/button';
import { Field, Panel, Segmented, Slider, Switch } from '@/components/ui/controls';
import { logout, updateServerProfile } from '@/lib/api';
import { clearOfflineData } from '@/lib/offline-db';
import { playSound } from '@/lib/sound';
import { useProfile, useSettings, type MotionPref } from '@/lib/stores';

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2.5">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-xs text-[var(--color-muted)]">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

export default function SettingsPage() {
  const s = useSettings();
  const { profile, setProfile } = useProfile();
  const [saved, setSaved] = useState(false);
  const [cleared, setCleared] = useState(false);

  return (
    <PageShell title="Settings">
      <div className="space-y-4">
        <Panel id="profile">
          <h2 className="mb-3 text-lg font-bold">Profile</h2>
          <ProfileEditor
            initial={profile}
            submitLabel={saved ? 'Saved ✓' : 'Save profile'}
            onSubmit={async (p) => {
              setProfile(p);
              await updateServerProfile(p);
              setSaved(true);
              setTimeout(() => setSaved(false), 1500);
            }}
          />
        </Panel>

        <Panel className="space-y-4">
          <h2 className="text-lg font-bold">Sound</h2>
          <Toggle label="Mute everything" checked={s.muted} onChange={(muted) => s.set({ muted })} />
          {(
            [
              ['master', 'Master volume'],
              ['sfx', 'Sound effects'],
              ['music', 'Music'],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={`${label} — ${Math.round(s[key] * 100)}%`}>
              <Slider
                aria-label={label}
                value={[Math.round(s[key] * 100)]}
                max={100}
                step={5}
                onValueChange={([v]) => s.set({ [key]: (v ?? 0) / 100 })}
                onValueCommit={() => playSound('click')}
              />
            </Field>
          ))}
        </Panel>

        <Panel>
          <h2 className="mb-2 text-lg font-bold">Gameplay & accessibility</h2>
          <Field label="Animations">
            <Segmented<MotionPref>
              label="Animations"
              value={s.motion}
              onChange={(motion) => s.set({ motion })}
              options={[
                { value: 'system', label: 'Follow device' },
                { value: 'reduced', label: 'Reduced' },
                { value: 'full', label: 'Full' },
              ]}
            />
          </Field>
          <div className="mt-2 divide-y divide-white/10">
            <Toggle label="Colour shapes on cards" hint="▲ red, ● blue, ■ green, ★ yellow — for colour-blind players." checked={s.colorBlindGlyphs} onChange={(colorBlindGlyphs) => s.set({ colorBlindGlyphs })} />
            <Toggle label="Sort my hand" hint="Group cards by colour and value." checked={s.sortHand} onChange={(sortHand) => s.set({ sortHand })} />
            <Toggle label="Vibration" hint="On your turn and when you draw a penalty (supported phones only)." checked={s.haptics} onChange={(haptics) => s.set({ haptics })} />
            <Toggle label="Show quick chat" hint="Hide preset messages and reactions from other players." checked={s.showChat} onChange={(showChat) => s.set({ showChat })} />
            <Toggle label="Confirm before leaving a match" checked={s.confirmLeave} onChange={(confirmLeave) => s.set({ confirmLeave })} />
          </div>
        </Panel>

        <Panel className="space-y-3">
          <h2 className="text-lg font-bold">Data</h2>
          <p className="text-sm text-[var(--color-muted)]">
            Card Clash stores your profile, settings and offline games on this device. Online play uses an anonymous guest
            session cookie — no email, no account.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={async () => {
                if (!window.confirm('Delete saved offline games and offline statistics on this device?')) return;
                await clearOfflineData();
                setCleared(true);
              }}
            >
              {cleared ? 'Offline data cleared' : 'Clear offline data'}
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!window.confirm('Sign out of your online guest identity and reset this device? Online statistics stay with the old identity.')) return;
                await logout();
                s.reset();
                useProfile.getState().clear();
                window.location.assign('/onboarding');
              }}
            >
              Reset identity
            </Button>
          </div>
        </Panel>
        <p className="text-center text-xs text-[var(--color-muted)]">Version {process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev'}</p>
      </div>
    </PageShell>
  );
}
