// Reed-Solomon over GF(256) as used by QR codes: generator roots alpha^0 .. alpha^(n-1), codeword = data || remainder.
// The decoder is used only to simulate readers (how many codeword errors a frame carries), not by the encoder.

import { gfDiv, gfExp, gfMul } from "./gf256.ts";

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

export type RsDecodeResult =
  | { ok: true; corrected: Uint8Array; errorPositions: number[] }
  | { ok: false; reason: "too-many-errors" };

function evalLowFirst(poly: Uint8Array | number[], x: number): number {
  let y = 0;
  for (let i = poly.length - 1; i >= 0; i--) y = gfMul(y, x) ^ (poly[i] ?? 0);
  return y;
}

/** Corrects up to floor(ecLength / 2) codeword errors in a full block (data || ec). */
export function rsDecode(block: Uint8Array, ecLength: number): RsDecodeResult {
  const n = block.length;
  const synd: number[] = [];
  let allZero = true;
  for (let i = 0; i < ecLength; i++) {
    const x = gfExp(i);
    let y = 0;
    for (const c of block) y = gfMul(y, x) ^ c;
    synd.push(y);
    if (y !== 0) allZero = false;
  }
  if (allZero) return { ok: true, corrected: block.slice(), errorPositions: [] };

  // Berlekamp-Massey, polynomials stored lowest degree first.
  let c: number[] = [1];
  let b: number[] = [1];
  let l = 0;
  let m = 1;
  let bScale = 1;
  for (let k = 0; k < ecLength; k++) {
    let d = synd[k] ?? 0;
    for (let i = 1; i <= l; i++) d ^= gfMul(c[i] ?? 0, synd[k - i] ?? 0);
    if (d === 0) {
      m++;
      continue;
    }
    const coef = gfDiv(d, bScale);
    const next = c.slice();
    for (let i = 0; i < b.length; i++) {
      const idx = i + m;
      while (next.length <= idx) next.push(0);
      next[idx] = (next[idx] ?? 0) ^ gfMul(coef, b[i] ?? 0);
    }
    if (2 * l <= k) {
      b = c;
      l = k + 1 - l;
      bScale = d;
      m = 1;
    } else {
      m++;
    }
    c = next;
  }
  if (2 * l > ecLength) return { ok: false, reason: "too-many-errors" };

  // Chien search: an error at index idx has locator X = alpha^(n - 1 - idx).
  const positions: number[] = [];
  for (let idx = 0; idx < n; idx++) {
    const p = n - 1 - idx;
    if (evalLowFirst(c, gfExp(-p)) === 0) positions.push(idx);
  }
  if (positions.length !== l) return { ok: false, reason: "too-many-errors" };

  // Forney with first consecutive root alpha^0: Y = X * Omega(X^-1) / Lambda'(X^-1).
  const omega: number[] = new Array<number>(ecLength).fill(0);
  for (let i = 0; i < ecLength; i++) {
    for (let j = 0; j <= i && j < c.length; j++) omega[i] = (omega[i] ?? 0) ^ gfMul(c[j] ?? 0, synd[i - j] ?? 0);
  }
  const deriv: number[] = [];
  for (let i = 1; i < c.length; i++) deriv.push(i % 2 === 1 ? (c[i] ?? 0) : 0);
  const corrected = block.slice();
  for (const idx of positions) {
    const p = n - 1 - idx;
    const xInv = gfExp(-p);
    const den = evalLowFirst(deriv, xInv);
    if (den === 0) return { ok: false, reason: "too-many-errors" };
    const mag = gfMul(gfExp(p), gfDiv(evalLowFirst(omega, xInv), den));
    corrected[idx] ^= mag;
  }
  // Re-check: the corrected block must be a codeword.
  for (let i = 0; i < ecLength; i++) {
    if (evalLowFirst(Array.from(corrected).reverse(), gfExp(i)) !== 0) return { ok: false, reason: "too-many-errors" };
  }
  return { ok: true, corrected, errorPositions: positions };
}
