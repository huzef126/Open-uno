'use client';

import { Howl, Howler } from 'howler';
import { useSettings } from './stores';

export const SOUNDS = [
  'play',
  'draw',
  'shuffle',
  'turn',
  'clash',
  'caught',
  'penalty',
  'skip',
  'reverse',
  'wild',
  'swap',
  'eliminated',
  'win',
  'lose',
  'click',
  'tick',
  'chat',
] as const;
export type SoundId = (typeof SOUNDS)[number];

let sfx: Map<SoundId, Howl> | null = null;
let music: Howl | null = null;
let unlocked = false;

function load() {
  if (sfx || typeof window === 'undefined') return;
  sfx = new Map(SOUNDS.map((id) => [id, new Howl({ src: [`/sounds/${id}.wav`], preload: true, volume: 1 })]));
  music = new Howl({ src: ['/sounds/music-loop.wav'], loop: true, preload: false, html5: false });
}

function applyVolumes() {
  const s = useSettings.getState();
  Howler.mute(s.muted);
  Howler.volume(s.master);
  if (music) music.volume(s.music);
}

/** Browsers block audio until a user gesture; call from the first tap. */
export function unlockAudio() {
  if (unlocked || typeof window === 'undefined') return;
  unlocked = true;
  load();
  applyVolumes();
  useSettings.subscribe(applyVolumes);
}

export function playSound(id: SoundId, rate = 1) {
  if (!unlocked) return;
  const s = useSettings.getState();
  if (s.muted || s.sfx <= 0) return;
  const h = sfx?.get(id);
  if (!h) return;
  const sid = h.play();
  h.volume(s.sfx, sid);
  if (rate !== 1) h.rate(rate, sid);
}

/**
 * Shout a short word with the device's built-in speech voice (works offline, no audio file needed).
 * Respects mute and the effects volume; silently does nothing where speech is unavailable.
 */
export function shout(text: string) {
  if (!unlocked || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const s = useSettings.getState();
  if (s.muted || s.sfx <= 0 || s.master <= 0) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.15;
    u.pitch = 1.35;
    u.volume = Math.min(1, s.sfx * s.master);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch {
    // Speech is a nice-to-have.
  }
}

export function startMusic() {
  if (!unlocked) return;
  load();
  if (!music) return;
  if (music.state() === 'unloaded') music.load();
  if (!music.playing()) music.play();
  applyVolumes();
}

export function stopMusic() {
  music?.stop();
}

export function vibrate(pattern: number | number[]) {
  if (!useSettings.getState().haptics) return;
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern);
}
