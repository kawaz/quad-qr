// Decoder for an upright module matrix (no image processing), for tests and measurements: what a reader does after
// it has located the finders (format information, unmasking, deinterleaving, Reed-Solomon correction, the byte
// segment). It reads the symbols this tool makes (EC level L, one byte segment) and refuses anything else.

import type { BlockLayout } from "../../src/qr/tables.ts";
import { streamSlots } from "../../src/qr/codewords.ts";
import { gfDiv, gfExp, gfMul } from "../../src/qr/gf256.ts";
import { EC_INDICATORS, formatBits } from "../../src/qr/info.ts";
import { layoutFor, type Matrix } from "../../src/qr/layout.ts";
import { maskBit } from "../../src/qr/mask.ts";
import { blockLayout, MAX_VERSION, MIN_VERSION } from "../../src/qr/tables.ts";

export type DecodeResult = { ok: true; text: string; mask: number; errorsPerBlock: number[] } | { ok: false; reason: string };

function popcount(x: number): number {
  let n = 0;
  for (let y = x; y !== 0; y &= y - 1) n++;
  return n;
}

export function decodeMatrix(m: Matrix): DecodeResult {
  const version = (m.size - 17) / 4;
  if (!Number.isInteger(version) || version < MIN_VERSION || version > MAX_VERSION) return { ok: false, reason: `size ${m.size} is not a supported version` };
  const layout = layoutFor(version);
  // Format: the (EC level, mask) whose word is nearest to either copy, accepted within distance 3 (BCH(15,5) corrects 3).
  let best: { ec: number; mask: number; dist: number } | undefined;
  for (const cells of layout.formatCells) {
    const word = cells.reduce((w, cell, i) => w | ((m.modules[cell] ?? 0) << i), 0);
    for (const ec of EC_INDICATORS) {
      for (let mask = 0; mask < 8; mask++) {
        const d = popcount(word ^ formatBits(mask, ec));
        if (best === undefined || d < best.dist) best = { ec, mask, dist: d };
      }
    }
  }
  if (best === undefined || best.dist > 3) return { ok: false, reason: "format information unreadable" };
  if (best.ec !== EC_INDICATORS[0]) return { ok: false, reason: "not EC level L" };
  const { mask } = best;
  const bl = blockLayout(version);
  const stream = new Uint8Array(bl.totalCodewords);
  for (let b = 0; b < layout.bitCell.length; b++) {
    const cell = layout.bitCell[b] ?? 0;
    const bit = (m.modules[cell] ?? 0) ^ maskBit(mask, Math.floor(cell / m.size), cell % m.size);
    stream[b >>> 3] = (stream[b >>> 3] ?? 0) | (bit << (7 - (b & 7)));
  }
  const message = new Uint8Array(bl.totalData);
  const errorsPerBlock: number[] = [];
  let off = 0;
  for (const [i, block] of deinterleave(stream, bl).entries()) {
    const res = rsDecode(block, bl.ecPerBlock);
    if (!res.ok) return { ok: false, reason: `block ${i}: too many errors` };
    errorsPerBlock.push(res.errorPositions.length);
    const len = bl.dataPerBlock[i] ?? 0;
    message.set(res.corrected.subarray(0, len), off);
    off += len;
  }
  // One byte segment: mode 0100, an 8-bit count, the bytes.
  const bit = (pos: number): number => ((message[pos >>> 3] ?? 0) >>> (7 - (pos & 7))) & 1;
  const read = (pos: number, n: number): number => Array.from({ length: n }, (_, i) => bit(pos + i)).reduce((v, b) => (v << 1) | b, 0);
  if (read(0, 4) !== 0b0100) return { ok: false, reason: "not a byte segment" };
  const count = read(4, 8);
  if (12 + count * 8 > bl.totalData * 8) return { ok: false, reason: "byte segment overruns the data" };
  const bytes = Uint8Array.from({ length: count }, (_, i) => read(12 + i * 8, 8));
  return { ok: true, text: new TextDecoder().decode(bytes), mask, errorsPerBlock };
}

/** Per-block data || ec codewords of an interleaved stream. */
function deinterleave(stream: Uint8Array, layout: BlockLayout): Uint8Array[] {
  const blocks = layout.dataPerBlock.map((len) => new Uint8Array(len + layout.ecPerBlock));
  streamSlots(layout).forEach((slot, i) => {
    const block = blocks[slot.block];
    if (block === undefined) return;
    const len = layout.dataPerBlock[slot.block] ?? 0;
    block[slot.kind === "data" ? slot.indexInBlock : len + slot.indexInBlock] = stream[i] ?? 0;
  });
  return blocks;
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
