// Decoder for an upright module matrix (no image processing). It models what a reader does after it has
// located the finders: format information, unmasking, deinterleaving, Reed-Solomon correction, segment parsing.
// Used to check quad frames in tests without depending on external readers.

import { deinterleave } from "./codewords.ts";
import type { Matrix } from "./encode.ts";
import { formatBits } from "./info.ts";
import { layoutFor } from "./layout.ts";
import { maskBit } from "./mask.ts";
import { rsDecode } from "./rs.ts";
import { parseMessage } from "./segments.ts";
import { blockLayout, EC_LEVELS, type EcLevel } from "./tables.ts";

export type DecodeResult =
  | { ok: true; text: string; ec: EcLevel; mask: number; formatCopy: number; formatDistance: number; errorsPerBlock: number[] }
  | { ok: false; reason: string };

function popcount(x: number): number {
  let n = 0;
  for (let y = x; y !== 0; y &= y - 1) n++;
  return n;
}

export function decodeMatrix(m: Matrix): DecodeResult {
  const version = (m.size - 17) / 4;
  if (!Number.isInteger(version)) return { ok: false, reason: `size ${m.size} is not a QR size` };
  const layout = layoutFor(version);
  // Format: the (ec, mask) whose word is nearest to either copy, accepted within distance 3 (BCH(15,5) corrects 3).
  let best: { ec: EcLevel; mask: number; dist: number; copy: number } | undefined;
  layout.formatCells.forEach((cells, copy) => {
    let word = 0;
    cells.forEach((cell, i) => {
      word |= (m.modules[cell] ?? 0) << i;
    });
    for (const ec of EC_LEVELS) {
      for (let mask = 0; mask < 8; mask++) {
        const d = popcount(word ^ formatBits(ec, mask));
        if (best === undefined || d < best.dist) best = { ec, mask, dist: d, copy };
      }
    }
  });
  if (best === undefined || best.dist > 3) return { ok: false, reason: "format information unreadable" };
  const { ec, mask } = best;
  const bl = blockLayout(version, ec);
  const stream = new Uint8Array(bl.totalCodewords);
  for (let b = 0; b < layout.bitCell.length; b++) {
    const cell = layout.bitCell[b] ?? 0;
    const bit = (m.modules[cell] ?? 0) ^ maskBit(mask, Math.floor(cell / m.size), cell % m.size);
    stream[b >>> 3] = (stream[b >>> 3] ?? 0) | (bit << (7 - (b & 7)));
  }
  const blocks = deinterleave(stream, bl);
  const message = new Uint8Array(bl.totalData);
  const errorsPerBlock: number[] = [];
  let off = 0;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i] ?? new Uint8Array(0);
    const res = rsDecode(block, bl.ecPerBlock);
    if (!res.ok) return { ok: false, reason: `block ${i}: too many errors` };
    errorsPerBlock.push(res.errorPositions.length);
    const len = bl.dataPerBlock[i] ?? 0;
    message.set(res.corrected.subarray(0, len), off);
    off += len;
  }
  const parsed = parseMessage(message, version);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  return { ok: true, text: parsed.text, ec, mask, formatCopy: best.copy, formatDistance: best.dist, errorsPerBlock };
}

