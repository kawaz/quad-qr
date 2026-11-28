// Test-only independent QR decoder for versions 5-9 (EC level L, byte mode).
// Used by unit tests to verify every generated quad frame decodes cleanly and stays within the promised RS margin.

import { formatBitsL, layoutFor, maskBit } from "../src/qr/layout.ts";
import { blockLayout, type Matrix, streamSlots } from "../src/qr/tables.ts";

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255] ?? 0;
}

const gfMul = (a: number, b: number): number => (a === 0 || b === 0 ? 0 : (EXP[(LOG[a] ?? 0) + (LOG[b] ?? 0)] ?? 0));
const gfDiv = (a: number, b: number): number => (a === 0 ? 0 : (EXP[((LOG[a] ?? 0) + 255 - (LOG[b] ?? 0)) % 255] ?? 0));
const gfExp = (e: number): number => EXP[((e % 255) + 255) % 255] ?? 0;

function evalLowFirst(poly: Uint8Array | number[], x: number): number {
  let y = 0;
  for (let i = poly.length - 1; i >= 0; i--) y = gfMul(y, x) ^ (poly[i] ?? 0);
  return y;
}

export function rsDecode(block: Uint8Array, ecLength: number): { ok: true; corrected: Uint8Array; errors: number } | { ok: false } {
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
  if (allZero) return { ok: true, corrected: block.slice(), errors: 0 };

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
  if (2 * l > ecLength) return { ok: false };

  const positions: number[] = [];
  for (let idx = 0; idx < n; idx++) {
    if (evalLowFirst(c, gfExp(-(n - 1 - idx))) === 0) positions.push(idx);
  }
  if (positions.length !== l) return { ok: false };

  const omega: number[] = Array.from({ length: ecLength }, () => 0);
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
    if (den === 0) return { ok: false };
    corrected[idx] = (corrected[idx] ?? 0) ^ gfMul(gfExp(p), gfDiv(evalLowFirst(omega, xInv), den));
  }
  for (let i = 0; i < ecLength; i++) {
    if (evalLowFirst(Array.from(corrected).reverse(), gfExp(i)) !== 0) return { ok: false };
  }
  return { ok: true, corrected, errors: positions.length };
}

function popcount(x: number): number {
  let n = 0;
  for (let y = x; y !== 0; y &= y - 1) n++;
  return n;
}

export type DecodeResult =
  | { ok: true; text: string; mask: number; formatDistances: [number, number]; errorsPerBlock: number[] }
  | { ok: false; reason: string };

export function decodeMatrix(m: Matrix): DecodeResult {
  const version = (m.size - 17) / 4;
  if (!Number.isInteger(version)) return { ok: false, reason: "invalid size" };
  const layout = layoutFor(version);
  const words = layout.formatCells.map((cells) => cells.reduce((w, cell, i) => w | ((m.modules[cell] ?? 0) << i), 0));
  let best: { mask: number; d0: number; d1: number } | undefined;
  for (let mask = 0; mask < 8; mask++) {
    const ref = formatBitsL(mask);
    const d0 = popcount((words[0] ?? 0) ^ ref);
    const d1 = popcount((words[1] ?? 0) ^ ref);
    if (best === undefined || Math.min(d0, d1) < Math.min(best.d0, best.d1)) best = { mask, d0, d1 };
  }
  if (best === undefined || Math.min(best.d0, best.d1) > 3) return { ok: false, reason: "unreadable format" };

  const bl = blockLayout(version);
  const stream = new Uint8Array(bl.totalCodewords);
  for (let b = 0; b < layout.bitCell.length; b++) {
    const cell = layout.bitCell[b] ?? 0;
    const bit = (m.modules[cell] ?? 0) ^ maskBit(best.mask, Math.floor(cell / m.size), cell % m.size);
    stream[b >>> 3] = (stream[b >>> 3] ?? 0) | (bit << (7 - (b & 7)));
  }
  const blocks = Array.from({ length: bl.blocks }, () => new Uint8Array(bl.dataPerBlock + bl.ecPerBlock));
  streamSlots(bl).forEach((s, i) => {
    const blk = blocks[s.block];
    if (blk !== undefined) blk[s.kind === "data" ? s.indexInBlock : bl.dataPerBlock + s.indexInBlock] = stream[i] ?? 0;
  });

  const message = new Uint8Array(bl.totalData);
  const errorsPerBlock: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const res = rsDecode(blocks[i] ?? new Uint8Array(0), bl.ecPerBlock);
    if (!res.ok) return { ok: false, reason: `block ${i} RS decode failed` };
    errorsPerBlock.push(res.errors);
    message.set(res.corrected.subarray(0, bl.dataPerBlock), i * bl.dataPerBlock);
  }

  // Parse byte-mode stream up to terminator.
  let pos = 0;
  const total = message.length * 8;
  const read = (n: number): number => {
    let val = 0;
    for (let i = 0; i < n; i++, pos++) val = (val << 1) | (((message[pos >>> 3] ?? 0) >>> (7 - (pos & 7))) & 1);
    return val;
  };
  const bytes: number[] = [];
  while (pos + 4 <= total) {
    const mode = read(4);
    if (mode === 0) break;
    if (mode !== 0b0100) return { ok: false, reason: `unexpected mode ${mode}` };
    const count = read(8);
    if (pos + count * 8 > total) return { ok: false, reason: "byte segment overruns message" };
    for (let i = 0; i < count; i++) bytes.push(read(8));
  }
  return { ok: true, text: new TextDecoder().decode(new Uint8Array(bytes)), mask: best.mask, formatDistances: [best.d0, best.d1], errorsPerBlock };
}
