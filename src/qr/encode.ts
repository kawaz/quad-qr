// Standard single-orientation QR encoder (three finders). It is the ground truth the quad model is built on:
// every frame of a quad symbol must look to a reader like a symbol this encoder could have produced.

import { buildCodewords } from "./codewords.ts";
import { bitOf, formatBits, versionBits } from "./info.ts";
import { type Layout, layoutFor, Role } from "./layout.ts";
import { maskBit } from "./mask.ts";
import { dataCodewords, type Segment, segmentBitLength } from "./segments.ts";
import { blockLayout, type EcLevel, MAX_VERSION, MIN_VERSION, symbolSize } from "./tables.ts";

export type Matrix = { size: number; modules: Uint8Array };

export type EncodeOptions = {
  ec: EcLevel;
  /** Fixed version; the smallest fitting one when omitted. */
  version?: number;
  /** Fixed mask; chosen by the ISO penalty rules when omitted. */
  mask?: number;
};

export type EncodeResult = { matrix: Matrix; version: number; mask: number; ec: EcLevel };

/** Draws function patterns, format / version information and the codeword stream with the given mask. */
export function drawSymbol(layout: Layout, codewords: Uint8Array, ec: EcLevel, mask: number): Matrix {
  const size = layout.size;
  const modules = new Uint8Array(size * size);
  const fmt = formatBits(ec, mask);
  const ver = layout.version >= 7 ? versionBits(layout.version) : 0;
  for (let cell = 0; cell < size * size; cell++) {
    const r = Math.floor(cell / size);
    const c = cell % size;
    const idx = layout.index[cell] ?? -1;
    switch (layout.role[cell]) {
      case Role.finder:
      case Role.timing:
      case Role.alignment:
      case Role.dark:
        modules[cell] = layout.patternValue[cell] ?? 0;
        break;
      case Role.format:
        modules[cell] = bitOf(fmt, idx % 15);
        break;
      case Role.version:
        modules[cell] = bitOf(ver, idx % 18);
        break;
      case Role.data: {
        const byte = codewords[idx >>> 3] ?? 0;
        modules[cell] = ((byte >>> (7 - (idx & 7))) & 1) ^ maskBit(mask, r, c);
        break;
      }
      case Role.remainder:
        modules[cell] = maskBit(mask, r, c);
        break;
    }
  }
  return { size, modules };
}

export function encode(segments: Segment[], opts: EncodeOptions): EncodeResult {
  const version = opts.version ?? smallestVersion(segments, opts.ec);
  const layout = blockLayout(version, opts.ec);
  const message = dataCodewords(segments, version, layout.totalData);
  if (message === undefined) throw new RangeError(`content does not fit in version ${version}-${opts.ec}`);
  const codewords = buildCodewords(message, version, opts.ec);
  const geo = layoutFor(version);
  const masks = opts.mask === undefined ? [0, 1, 2, 3, 4, 5, 6, 7] : [opts.mask];
  let best: { matrix: Matrix; mask: number; score: number } | undefined;
  for (const mask of masks) {
    const matrix = drawSymbol(geo, codewords, opts.ec, mask);
    const score = masks.length === 1 ? 0 : penalty(matrix);
    if (best === undefined || score < best.score) best = { matrix, mask, score };
  }
  if (best === undefined) throw new Error("no mask evaluated");
  return { matrix: best.matrix, version, mask: best.mask, ec: opts.ec };
}

function smallestVersion(segments: Segment[], ec: EcLevel): number {
  for (let v = MIN_VERSION; v <= MAX_VERSION; v++) {
    const bits = segments.reduce((a, s) => a + segmentBitLength(s, v), 0);
    if (bits <= blockLayout(v, ec).totalData * 8) return v;
  }
  throw new RangeError(`content does not fit in version ${MAX_VERSION}-${ec}`);
}

/** ISO/IEC 18004 7.8.3 mask penalty (N1 runs, N2 blocks, N3 finder-like, N4 balance). */
export function penalty(m: Matrix): number {
  const n = m.size;
  const get = (r: number, c: number): number => m.modules[r * n + c] ?? 0;
  let score = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      let run = 1;
      const line: number[] = [];
      for (let j = 0; j < n; j++) line.push(pass === 0 ? get(i, j) : get(j, i));
      for (let j = 1; j <= n; j++) {
        if (j < n && line[j] === line[j - 1]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      const s = line.join("");
      for (const pat of ["10111010000", "00001011101"]) {
        for (let k = s.indexOf(pat); k !== -1; k = s.indexOf(pat, k + 1)) score += 40;
      }
    }
  }
  for (let r = 0; r + 1 < n; r++) {
    for (let c = 0; c + 1 < n; c++) {
      const v = get(r, c);
      if (v === get(r + 1, c) && v === get(r, c + 1) && v === get(r + 1, c + 1)) score += 3;
    }
  }
  let dark = 0;
  for (const x of m.modules) dark += x;
  score += 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n));
  return score;
}

export function emptyMatrix(version: number): Matrix {
  const size = symbolSize(version);
  return { size, modules: new Uint8Array(size * size) };
}
