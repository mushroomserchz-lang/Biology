import type { RandomSource } from './genetics';

export class CryptoRandomSource implements RandomSource {
  private spareGaussian: number | null = null;

  next(): number {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    return values[0]! / 4294967296;
  }

  int(minInclusive: number, maxInclusive: number): number {
    if (maxInclusive < minInclusive) {
      throw new Error('maxInclusive must be greater than or equal to minInclusive');
    }
    return minInclusive + Math.floor(this.next() * (maxInclusive - minInclusive + 1));
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Cannot pick from an empty collection');
    return items[this.int(0, items.length - 1)]!;
  }

  gaussian(): number {
    if (this.spareGaussian !== null) {
      const value = this.spareGaussian;
      this.spareGaussian = null;
      return value;
    }
    let u = 0;
    let v = 0;
    while (u <= 1e-12) u = this.next();
    v = this.next();
    const magnitude = Math.sqrt(-2 * Math.log(u));
    this.spareGaussian = magnitude * Math.sin(2 * Math.PI * v);
    return magnitude * Math.cos(2 * Math.PI * v);
  }
}

export function createCryptoRandom(): RandomSource {
  return new CryptoRandomSource();
}

export function secureRandomFloat(): number {
  const values = new Uint32Array(1);
  globalThis.crypto.getRandomValues(values);
  return values[0]! / 4294967296;
}

export function secureRandomToken(length = 8): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}
