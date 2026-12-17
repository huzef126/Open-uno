/** Randomness source. Online play injects a cryptographically secure implementation; tests inject a seeded one. */
export interface Rng {
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
}

/** Deterministic seeded generator (sfc32). For tests, simulations and AI rollouts only — never for online shuffles. */
export function seededRng(seed: number | string): Rng {
  let h = 1779033703 ^ String(seed).length;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const next32 = () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
  let a = next32();
  let b = next32();
  let c = next32();
  let d = next32();
  const sfc32 = () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) sfc32();
  return { int: (max) => Math.floor(sfc32() * max) };
}

/** Uniform random integers from the Web Crypto API (browser and Node ≥ 19), using rejection sampling. */
export function cryptoRng(): Rng {
  const buf = new Uint32Array(1);
  return {
    int(max) {
      if (max <= 0) throw new RangeError('max must be positive');
      const limit = Math.floor(0x100000000 / max) * max;
      let x: number;
      do {
        globalThis.crypto.getRandomValues(buf);
        x = buf[0]!;
      } while (x >= limit);
      return x % max;
    },
  };
}

/** Fisher–Yates shuffle in place. */
export function shuffleInPlace<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function randomToken(rng: Rng, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ID_ALPHABET[rng.int(ID_ALPHABET.length)];
  return out;
}
