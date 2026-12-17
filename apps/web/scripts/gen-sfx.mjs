// Synthesises Card Clash's original sound effects as small 16-bit mono WAV files (no samples, no third-party audio).
// Deterministic: the same output on every run. Usage: node scripts/gen-sfx.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sounds');
mkdirSync(outDir, { recursive: true });

let seed = 1234567;
const rand = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

function wav(samples, rate) {
  const data = Buffer.alloc(samples.length * 2);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const norm = peak > 0 ? 0.89 / peak : 1;
  samples.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s * norm)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const RATE = 22050;
const buf = (sec) => new Float32Array(Math.ceil(sec * RATE));
const osc = {
  sine: (p) => Math.sin(2 * Math.PI * p),
  square: (p) => (p % 1 < 0.5 ? 1 : -1) * 0.6,
  tri: (p) => 1 - 4 * Math.abs((p % 1) - 0.5),
  saw: (p) => 2 * (p % 1) - 1,
};

/** Add a tone with a frequency sweep and an attack/decay envelope. */
function tone(out, { start = 0, dur, f0, f1 = f0, type = 'sine', vol = 1, attack = 0.005, curve = 3 }) {
  const s0 = Math.floor(start * RATE);
  const n = Math.floor(dur * RATE);
  let phase = 0;
  for (let i = 0; i < n && s0 + i < out.length; i++) {
    const t = i / n;
    const f = f0 * Math.pow(f1 / f0, t);
    phase += f / RATE;
    const env = Math.min(1, i / (attack * RATE)) * Math.pow(1 - t, curve);
    out[s0 + i] += osc[type](phase) * env * vol;
  }
}

/** Filtered noise burst (one-pole low-pass, cutoff sweeps from c0 to c1). */
function noise(out, { start = 0, dur, vol = 1, c0 = 0.5, c1 = c0, curve = 2, attack = 0.002 }) {
  const s0 = Math.floor(start * RATE);
  const n = Math.floor(dur * RATE);
  let y = 0;
  for (let i = 0; i < n && s0 + i < out.length; i++) {
    const t = i / n;
    const a = c0 + (c1 - c0) * t;
    y += a * (rand() * 2 - 1 - y);
    const env = Math.min(1, i / (attack * RATE)) * Math.pow(1 - t, curve);
    out[s0 + i] += y * env * vol;
  }
}

const note = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI note → Hz

const sounds = {
  play() {
    const o = buf(0.12);
    noise(o, { dur: 0.07, c0: 0.6, c1: 0.15, vol: 0.7 });
    tone(o, { dur: 0.1, f0: 900, f1: 380, vol: 0.5 });
    return o;
  },
  draw() {
    const o = buf(0.16);
    noise(o, { dur: 0.15, c0: 0.08, c1: 0.35, vol: 0.9, attack: 0.03, curve: 1.5 });
    return o;
  },
  shuffle() {
    const o = buf(0.6);
    for (let i = 0; i < 10; i++) noise(o, { start: i * 0.05 + rand() * 0.01, dur: 0.04, c0: 0.4, c1: 0.2, vol: 0.6 + rand() * 0.3 });
    return o;
  },
  turn() {
    const o = buf(0.45);
    tone(o, { dur: 0.25, f0: note(76), vol: 0.6 });
    tone(o, { start: 0.11, dur: 0.32, f0: note(81), vol: 0.6 });
    return o;
  },
  clash() {
    const o = buf(0.5);
    [72, 76, 79, 84].forEach((n, i) => tone(o, { start: i * 0.06, dur: 0.28, f0: note(n), type: 'square', vol: 0.35, curve: 2 }));
    noise(o, { dur: 0.08, c0: 0.7, vol: 0.3 });
    return o;
  },
  caught() {
    const o = buf(0.5);
    tone(o, { dur: 0.45, f0: 620, f1: 180, type: 'saw', vol: 0.4, curve: 1.2 });
    tone(o, { dur: 0.45, f0: 630, f1: 185, type: 'saw', vol: 0.3, curve: 1.2 });
    return o;
  },
  penalty() {
    const o = buf(0.55);
    tone(o, { dur: 0.25, f0: 140, f1: 60, vol: 0.9, curve: 2 });
    [67, 63, 60].forEach((n, i) => tone(o, { start: 0.06 + i * 0.12, dur: 0.18, f0: note(n), type: 'tri', vol: 0.5 }));
    return o;
  },
  skip() {
    const o = buf(0.3);
    tone(o, { dur: 0.12, f0: note(79), type: 'tri', vol: 0.6 });
    tone(o, { start: 0.12, dur: 0.15, f0: note(72), type: 'tri', vol: 0.6 });
    return o;
  },
  reverse() {
    const o = buf(0.35);
    tone(o, { dur: 0.16, f0: 400, f1: 900, type: 'tri', vol: 0.6, curve: 0.8 });
    tone(o, { start: 0.15, dur: 0.18, f0: 900, f1: 400, type: 'tri', vol: 0.6 });
    return o;
  },
  wild() {
    const o = buf(0.55);
    [84, 88, 91, 96, 91, 100].forEach((n, i) => tone(o, { start: i * 0.05, dur: 0.22, f0: note(n), vol: 0.35 }));
    return o;
  },
  swap() {
    const o = buf(0.45);
    noise(o, { dur: 0.42, c0: 0.05, c1: 0.6, vol: 0.8, attack: 0.15, curve: 1.5 });
    return o;
  },
  eliminated() {
    const o = buf(0.9);
    tone(o, { dur: 0.85, f0: 320, f1: 70, type: 'tri', vol: 0.8, curve: 1.3 });
    noise(o, { dur: 0.3, c0: 0.1, vol: 0.4 });
    return o;
  },
  win() {
    const o = buf(1.1);
    [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36]].forEach(([n, s]) => tone(o, { start: s, dur: 0.7, f0: note(n), type: 'tri', vol: 0.5, curve: 1.5 }));
    tone(o, { start: 0.36, dur: 0.7, f0: note(88), vol: 0.3, curve: 1.5 });
    return o;
  },
  lose() {
    const o = buf(0.9);
    [[67, 0], [63, 0.2], [60, 0.4]].forEach(([n, s]) => tone(o, { start: s, dur: 0.45, f0: note(n), type: 'tri', vol: 0.55, curve: 1.5 }));
    return o;
  },
  click() {
    const o = buf(0.03);
    noise(o, { dur: 0.02, c0: 0.9, vol: 0.5, curve: 4 });
    tone(o, { dur: 0.025, f0: 2000, vol: 0.3 });
    return o;
  },
  tick() {
    const o = buf(0.04);
    tone(o, { dur: 0.035, f0: 1800, type: 'square', vol: 0.3, curve: 5 });
    return o;
  },
  chat() {
    const o = buf(0.12);
    tone(o, { dur: 0.1, f0: 600, f1: 1300, vol: 0.6, curve: 2 });
    return o;
  },
};

for (const [name, fn] of Object.entries(sounds)) {
  const data = wav(fn(), RATE);
  writeFileSync(path.join(outDir, `${name}.wav`), data);
}

// Calm looping background music: a 4-chord progression with soft pads and a gentle pulse (16 kHz to keep it small).
{
  const MR = 16000;
  const bars = 4;
  const barSec = 2.4;
  const total = bars * barSec;
  const o = new Float32Array(Math.ceil(total * MR));
  const chords = [
    [57, 60, 64],
    [53, 57, 60],
    [48, 52, 55],
    [55, 59, 62],
  ];
  chords.forEach((ch, b) => {
    const s0 = b * barSec;
    for (const n of ch) {
      const f = note(n);
      for (let i = 0; i < barSec * MR; i++) {
        const t = i / MR;
        const env = Math.min(1, t / 0.4) * Math.min(1, (barSec - t) / 0.4);
        const idx = Math.floor((s0 + t) * MR);
        o[idx] += (osc.tri(f * t) * 0.6 + osc.sine(f * 2 * t) * 0.2) * env * 0.25;
      }
    }
    // Gentle bass pulse on every beat.
    for (let beat = 0; beat < 4; beat++) {
      const f = note(ch[0] - 12);
      const start = s0 + beat * (barSec / 4);
      for (let i = 0; i < 0.5 * MR; i++) {
        const t = i / MR;
        const idx = Math.floor((start + t) * MR);
        if (idx < o.length) o[idx] += osc.sine(f * t) * Math.pow(1 - t / 0.5, 2) * 0.35;
      }
    }
  });
  writeFileSync(path.join(outDir, 'music-loop.wav'), wav(Array.from(o), MR));
}

console.log(`Wrote ${Object.keys(sounds).length + 1} sounds to ${path.relative(process.cwd(), outDir)}`);
