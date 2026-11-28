// Single-pass quad-QR solver: fixed EC level L, shared mask across all four frames, byte-mode contents.
//
// 1. Resolve all single-cell constraints directly into known[]:
//    - fixed patterns (finders, timing, shared alignments)
//    - format copy 0 (exact), format copy 1 & version copy 1 (<= MAX_INFO_MISMATCHES bits off; BCH corrects 3)
//    - content bits: every codeword touching the fingertip disc is left to Reed-Solomon; any remaining content
//      codeword that clashes with known[] is also left to Reed-Solomon; surviving content bits are committed to known[].
// 2. Fill remaining per-block error budget (floor(ecPerBlock / 2) - margin) with tail EC codewords.
// 3. Solve the remaining EC parity equations once over GF(2), then materialize (avoiding false version copy 0 on v7-9).

import { bitOf, formatBitsL, layoutFor, maskBit, versionBits } from "../qr/layout.js";
import { parityMatrix } from "../qr/rs.js";
import { blockLayout, byteContentBits, type Matrix, streamSlots } from "../qr/tables.js";
import { FRAME_COUNT, frameView, quadGeometry } from "./geometry.js";
import { flipBit, Gf2System } from "./gf2.js";

/** Free error-correction codewords per block kept for camera noise and finger offset. */
export const TARGET_MARGIN = 3;
/** Max differing bits allowed on soft info copies (format copy 1, version copy 1); leaves >= 1 bit of BCH margin. */
const MAX_INFO_MISMATCHES = 2;
/** Shared mask order: balanced, low-info-mismatch masks first. */
const MASK_ORDER = [6, 5, 0, 4, 2, 1, 7, 3] as const;

const ALL_VERSION_WORDS = Array.from({ length: 34 }, (_, i) => versionBits(i + 7));

function popcount(x: number): number {
  let n = 0;
  for (let y = x; y !== 0; y &= y - 1) n++;
  return n;
}

/** True when version copy 0 (left free on v7-9) falls within 3 bits of a wrong version word. */
function hasWrongVersionCopy(view: Matrix, version: number): boolean {
  if (version < 7) return false;
  const cells = layoutFor(version).versionCells[0];
  let word = 0;
  cells.forEach((cell, i) => {
    word |= (view.modules[cell] ?? 0) << i;
  });
  const own = versionBits(version);
  return ALL_VERSION_WORDS.some((other) => other !== own && popcount(word ^ other) <= 3);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SolveResult = { matrix: Matrix; mask: number };

export function solveQuad(version: number, texts: readonly string[], margin: number): SolveResult | undefined {
  const geo = quadGeometry(version);
  const { size, layout } = geo;
  const bl = blockLayout(version);
  const cap = Math.floor(bl.ecPerBlock / 2) - margin;
  if (cap < 0) return undefined;

  const contentBits: number[][] = [];
  for (const text of texts) {
    const bits = byteContentBits(text, bl.totalData * 8);
    if (bits === undefined) return undefined;
    contentBits.push(bits);
  }

  const slots = streamSlots(bl);
  const msgToStream = new Int32Array(bl.totalData);
  slots.forEach((s, i) => {
    if (s.kind === "data") msgToStream[s.block * bl.dataPerBlock + s.indexInBlock] = i;
  });

  // Every codeword with a bit under the fingertip disc must be corrected by Reed-Solomon.
  const covSet = new Set<number>();
  for (let b = 0; b < bl.totalCodewords * 8; b++) {
    if (geo.covered[layout.bitCell[b] ?? 0] === 1) covSet.add(b >>> 3);
  }
  const covPerBlock = Array.from({ length: bl.blocks }, () => 0);
  for (const cw of covSet) {
    const b = slots[cw]?.block ?? 0;
    covPerBlock[b] = (covPerBlock[b] ?? 0) + 1;
    if ((covPerBlock[b] ?? 0) > cap) return undefined;
  }

  const verWord = version >= 7 ? versionBits(version) : 0;

  for (const mask of MASK_ORDER) {
    // Step 1: fixed patterns + format / version info into known[].
    const known = geo.fixed.slice();
    const fmtWord = formatBitsL(mask);
    let ok = true;
    for (let k = 0; k < FRAME_COUNT && ok; k++) {
      const map = geo.frameCell[k];
      if (map === undefined) continue;
      for (let i = 0; i < layout.formatCells[0].length; i++) {
        const m = map[layout.formatCells[0][i] ?? 0] ?? 0;
        const want = bitOf(fmtWord, i);
        if (known[m] !== -1 && known[m] !== want) {
          ok = false;
          break;
        }
        known[m] = want;
      }
    }
    if (!ok) continue;
    for (let k = 0; k < FRAME_COUNT && ok; k++) {
      const map = geo.frameCell[k];
      if (map === undefined) continue;
      const softCopies: Array<[number[], number]> = [[layout.formatCells[1], fmtWord]];
      if (version >= 7) softCopies.push([layout.versionCells[1], verWord]);
      for (const [cells, word] of softCopies) {
        let miss = 0;
        for (let i = 0; i < cells.length; i++) {
          const m = map[cells[i] ?? 0] ?? 0;
          const want = bitOf(word, i);
          if (known[m] !== -1 && known[m] !== want) miss++;
          else known[m] = want;
        }
        if (miss > MAX_INFO_MISMATCHES) {
          ok = false;
          break;
        }
      }
    }
    if (!ok) continue;

    // Step 2: commit content bits codeword-by-codeword; clashing codewords join errSets.
    const errSets = Array.from({ length: FRAME_COUNT }, () => new Set<number>(covSet));
    const usedPerBlock = Array.from({ length: FRAME_COUNT }, () => covPerBlock.slice());
    const addErr = (k: number, cw: number): boolean => {
      const set = errSets[k];
      const used = usedPerBlock[k];
      const b = slots[cw]?.block;
      if (set === undefined || used === undefined || b === undefined) return false;
      if (set.has(cw)) return true;
      if ((used[b] ?? 0) >= cap) return false;
      set.add(cw);
      used[b] = (used[b] ?? 0) + 1;
      return true;
    };

    // First drop content codewords clashing with fixed/info constants, then resolve content-vs-content round-robin.
    for (let k = 0; k < FRAME_COUNT && ok; k++) {
      const map = geo.frameCell[k];
      const bits = contentBits[k] ?? [];
      if (map === undefined) continue;
      for (let q = 0; q < bits.length; q++) {
        const cw = msgToStream[q >>> 3] ?? 0;
        if (errSets[k]?.has(cw)) continue;
        const f = layout.bitCell[cw * 8 + (q & 7)] ?? 0;
        const m = map[f] ?? 0;
        const want = (bits[q] ?? 0) ^ maskBit(mask, Math.floor(f / size), f % size);
        if (known[m] !== -1 && known[m] !== want && !addErr(k, cw)) {
          ok = false;
          break;
        }
      }
    }
    if (!ok) continue;

    const maxContentCw = Math.max(...contentBits.map((b) => Math.ceil(b.length / 8)));
    for (let mcw = 0; mcw < maxContentCw && ok; mcw++) {
      const cw = msgToStream[mcw] ?? 0;
      for (let k = 0; k < FRAME_COUNT && ok; k++) {
        const bits = contentBits[k] ?? [];
        const base = mcw * 8;
        if (base >= bits.length || errSets[k]?.has(cw)) continue;
        const map = geo.frameCell[k];
        if (map === undefined) continue;
        const end = Math.min(8, bits.length - base);
        let clash = false;
        for (let t = 0; t < end; t++) {
          const f = layout.bitCell[cw * 8 + t] ?? 0;
          const m = map[f] ?? 0;
          const want = (bits[base + t] ?? 0) ^ maskBit(mask, Math.floor(f / size), f % size);
          if (known[m] !== -1 && known[m] !== want) {
            clash = true;
            break;
          }
        }
        if (clash) {
          if (!addErr(k, cw)) ok = false;
        } else {
          for (let t = 0; t < end; t++) {
            const f = layout.bitCell[cw * 8 + t] ?? 0;
            known[map[f] ?? 0] = (bits[base + t] ?? 0) ^ maskBit(mask, Math.floor(f / size), f % size);
          }
        }
      }
    }
    if (!ok) continue;

    // Step 3: fill remaining per-block error budget with tail EC codewords.
    for (let k = 0; k < FRAME_COUNT; k++) {
      for (let i = slots.length - 1; i >= 0; i--) {
        if (slots[i]?.kind === "ec") addErr(k, i);
      }
    }

    // Step 4: build and solve the GF(2) system for the remaining EC parity equations.
    const cellVar = new Int32Array(size * size).fill(-1);
    let nVars = 0;
    for (let m = 0; m < size * size; m++) if (known[m] === -1) cellVar[m] = nVars++;
    const dataErrVar = Array.from({ length: FRAME_COUNT }, () => new Map<number, number>());
    for (let k = 0; k < FRAME_COUNT; k++) {
      for (const cw of errSets[k] ?? []) {
        if (slots[cw]?.kind === "data") {
          dataErrVar[k]?.set(cw, nVars);
          nVars += 8;
        }
      }
    }

    const parity = parityMatrix(bl.dataPerBlock, bl.ecPerBlock);
    const sys = new Gf2System(nVars);
    for (let k = 0; k < FRAME_COUNT && ok; k++) {
      const map = geo.frameCell[k];
      const bits = contentBits[k] ?? [];
      if (map === undefined) continue;
      for (let q = 0; q < bits.length; q++) {
        const base = dataErrVar[k]?.get(msgToStream[q >>> 3] ?? 0);
        if (base === undefined) continue;
        const row = sys.newRow();
        flipBit(row, base + (q & 7));
        if (bits[q] === 1) flipBit(row, nVars);
        if (sys.add(row) === "inconsistent") {
          ok = false;
          break;
        }
      }
      if (!ok) break;

      const msgVar = new Int32Array(bl.totalData * 8).fill(-1);
      const msgConst = new Uint8Array(bl.totalData * 8);
      const ecStream: number[][] = Array.from({ length: bl.blocks }, () => []);
      slots.forEach((s, i) => {
        if (s.kind === "ec") {
          ecStream[s.block]?.push(i);
          return;
        }
        const mcw = s.block * bl.dataPerBlock + s.indexInBlock;
        const base = dataErrVar[k]?.get(i);
        if (base !== undefined) {
          for (let t = 0; t < 8; t++) msgVar[mcw * 8 + t] = base + t;
          return;
        }
        for (let t = 0; t < 8; t++) {
          const f = layout.bitCell[i * 8 + t] ?? 0;
          const m = map[f] ?? 0;
          const mb = maskBit(mask, Math.floor(f / size), f % size);
          if (known[m] !== -1) msgConst[mcw * 8 + t] = (known[m] ?? 0) ^ mb;
          else {
            msgVar[mcw * 8 + t] = cellVar[m] ?? -1;
            msgConst[mcw * 8 + t] = mb;
          }
        }
      });

      for (let b = 0; b < bl.blocks && ok; b++) {
        const msgBase = b * bl.dataPerBlock * 8;
        const ecList = ecStream[b] ?? [];
        for (let j = 0; j < ecList.length && ok; j++) {
          const si = ecList[j] ?? 0;
          if (errSets[k]?.has(si)) continue;
          for (let t = 0; t < 8; t++) {
            const row = sys.newRow();
            const f = layout.bitCell[si * 8 + t] ?? 0;
            const m = map[f] ?? 0;
            let c = maskBit(mask, Math.floor(f / size), f % size);
            if (known[m] !== -1) c ^= known[m] ?? 0;
            else flipBit(row, cellVar[m] ?? 0);
            for (const q of parity[j * 8 + t] ?? []) {
              const v = msgVar[msgBase + q] ?? -1;
              if (v >= 0) flipBit(row, v);
              c ^= msgConst[msgBase + q] ?? 0;
            }
            if (c === 1) flipBit(row, nVars);
            if (sys.add(row) === "inconsistent") {
              ok = false;
              break;
            }
          }
        }
      }
    }
    if (!ok) continue;

    // Step 5: materialize; redraw unconstrained cells until no free version copy 0 reads as another version.
    for (let seed = 1; seed <= 16; seed++) {
      const rand = mulberry32(seed);
      const sol = sys.solve(() => (rand() < 0.5 ? 0 : 1));
      const modules = new Uint8Array(size * size);
      for (let m = 0; m < size * size; m++) modules[m] = known[m] !== -1 ? (known[m] ?? 0) : (sol[cellVar[m] ?? 0] ?? 0);
      const matrix: Matrix = { size, modules };
      if ([0, 1, 2, 3].some((k) => hasWrongVersionCopy(frameView(matrix, k), version))) continue;
      return { matrix, mask };
    }
  }
  return undefined;
}
