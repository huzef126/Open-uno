'use client';

import { AVATARS, PROFILE_COLORS, PROFILE_COLOR_HEX, type AvatarId, type ProfileColor } from '@card-clash/game-config';
import { displayNameSchema } from '@card-clash/shared-types';
import { useEffect, useId, useState } from 'react';
import { Avatar } from '@/components/game/avatar';
import { Button } from '@/components/ui/button';
import type { LocalProfile } from '@/lib/stores';
import { cn } from '@/lib/utils';

export function ProfileEditor({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: LocalProfile | null;
  submitLabel: string;
  onSubmit: (p: LocalProfile) => Promise<void> | void;
}) {
  const [name, setName] = useState(initial?.displayName ?? '');
  const [avatar, setAvatar] = useState<AvatarId>(initial?.avatar ?? 'fox');
  const [color, setColor] = useState<ProfileColor>(initial?.color ?? 'emerald');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Until React hydrates, a click would do a native form submit (a reload that drops `?next=`).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const nameId = useId();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = displayNameSchema.safeParse(name);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid name');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit({ displayName: parsed.data, avatar, color });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="flex justify-center">
        <Avatar avatar={avatar} color={color} size={88} label={`${name || 'Your'} avatar preview`} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={nameId} className="text-sm font-semibold">
          Display name
        </label>
        <input
          id={nameId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={16}
          autoComplete="nickname"
          placeholder="e.g. Ace"
          aria-invalid={!!error}
          aria-describedby={`${nameId}-hint`}
          className="h-12 w-full rounded-xl bg-black/35 px-3 text-lg font-semibold ring-1 ring-white/15 placeholder:text-white/35 focus:ring-2 focus:ring-[var(--accent)]"
        />
        <p id={`${nameId}-hint`} className={cn('text-xs', error ? 'text-rose-300' : 'text-[var(--color-muted)]')}>
          {error ?? '2–16 characters. Other players see this name.'}
        </p>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Avatar</legend>
        <div className="grid grid-cols-6 gap-2">
          {AVATARS.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={a === avatar}
              aria-label={a}
              onClick={() => setAvatar(a)}
              className={cn('grid place-items-center rounded-xl p-1 ring-2 transition', a === avatar ? 'bg-white/20 ring-[var(--accent)]' : 'ring-transparent hover:bg-white/10')}
            >
              <Avatar avatar={a} color={color} size={40} />
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Colour</legend>
        <div className="flex flex-wrap gap-2">
          {PROFILE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={c === color}
              aria-label={c}
              onClick={() => setColor(c)}
              className={cn('size-10 rounded-full ring-2 ring-offset-2 ring-offset-transparent transition', c === color ? 'ring-white' : 'ring-transparent')}
              style={{ background: PROFILE_COLOR_HEX[c] }}
            />
          ))}
        </div>
      </fieldset>
      <Button type="submit" size="lg" className="w-full" disabled={saving || !mounted}>
        {saving ? 'Saving…' : submitLabel}
      </Button>
    </form>
  );
}
