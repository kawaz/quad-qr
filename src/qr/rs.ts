// Reed-Solomon over GF(256) as used by QR codes: generator roots alpha^0 .. alpha^(n-1), codeword = data || remainder.

import { gfExp, gfMul } from "./gf256.ts";

const generatorCache = new Map<number, Uint8Array>();

/** Generator polynomial coefficients, highest degree first, monic (length degree + 1). */
export function rsGenerator(degree: number): Uint8Array {
  const cached = generatorCache.get(degree);
  if (cached !== undefined) return cached;
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = gfExp(i);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  generatorCache.set(degree, poly);
  return poly;
}

/** Error correction codewords for one block. */
export function rsEncode(data: Uint8Array, ecLength: number): Uint8Array {
  const gen = rsGenerator(ecLength);
  const rem = new Uint8Array(ecLength);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLength - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < ecLength; i++) rem[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return rem;
}
