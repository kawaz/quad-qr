// The quad symbol as a GF(2) affine system.
//
// Unknowns
//   - one variable per free cell of M (cells not fixed by finders / timing / shared alignment patterns)
//   - for each frame, 8 variables per data codeword the frame is allowed to read wrong (its true value is then
//     whatever the solution says, and Reed-Solomon restores it)
//
// What frame k reads at frame cell f: 0 (white) when f is under the cover, the fixed value when M's cell is fixed,
// otherwise the cell's variable. A data bit is that read value XOR the frame's mask bit at f.
//
// Equations of frame k (FrameConfig gives ec, mask, the error codewords E and the content bits)
//   - format (and version, version 7+) information: the cells of the required copies equal the frame's word
//   - content: message bit i equals content bit i (header, payload, terminator; padding after them is free)
//   - EC: for every EC codeword not in E, each bit equals the GF(2)-linear Reed-Solomon parity of the message bits
// A message bit is the data bit read at its position, or a free variable when its codeword is in E.
// Systematic RS means the message bits need no unknowns of their own, which keeps the system to roughly
// (free cells) x (4 x EC bits + content) instead of carrying all 4 messages as unknowns.

import { blockDataOffsets, streamSlots } from "../qr/codewords.ts";
import type { Matrix } from "../qr/encode.ts";
import { bitOf, formatBits, versionBits } from "../qr/info.ts";
import { maskBit } from "../qr/mask.ts";
import { rsEncode } from "../qr/rs.ts";
import { blockLayout, type EcLevel } from "../qr/tables.ts";
import { FRAME_COUNT, inCover, type QuadGeometry, quadGeometry } from "./geometry.ts";
import { flipBit, Gf2System } from "./gf2.ts";

export type FrameConfig = {
  ec: EcLevel;
  mask: number;
  /** Interleaved-stream codeword indices this frame may read wrong; at most floor(ec / 2) per block. */
  errorCodewords: readonly number[];
  /** Bits fixed from the start of the message (segments + terminator). */
  content: readonly number[];
};

/**
 * How the second format (and version) copy of each frame is treated. Copy 0 (around the frame's top-left finder)
 * is always drawn exactly.
 * - exact: copy 1 is drawn exactly too
 * - near: copy 1 may differ from the frame's word in up to NEAR_COPY_MISMATCHES bits. BCH(15,5) / BCH(18,6) have
 *   minimum distance 7 / 8, so such a copy still decodes to the frame's own word and to no other.
 * - free: copy 1 cells are left to the other frames
 */
export type SecondCopy = "exact" | "near" | "free";
export const NEAR_COPY_MISMATCHES = 3;

export type ModelOptions = {
  secondCopy: SecondCopy;
  /** Maximum size of FrameConfig.errorCodewords, used to reserve variables. */
  errorCodewordBudget: number;
};

export type Labeled = { row: Uint32Array; label: string };
/** hard: must all hold. soft: copy 1 rows under "near", of which up to NEAR_COPY_MISMATCHES per word may be dropped. */
export type FrameEquations = { hard: Labeled[]; soft: Labeled[][] };

const parityCache = new Map<string, number[][]>();

/** parity[e] = data bit indices whose XOR gives EC bit e of a block (bits counted MSB first within codewords). */
export function parityMatrix(dataLen: number, ecLen: number): number[][] {
  const key = `${dataLen}/${ecLen}`;
  const cached = parityCache.get(key);
  if (cached !== undefined) return cached;
  const parity: number[][] = Array.from({ length: ecLen * 8 }, () => []);
  const unit = new Uint8Array(dataLen);
  for (let q = 0; q < dataLen * 8; q++) {
    unit.fill(0);
    unit[q >>> 3] = 1 << (7 - (q & 7));
    const ec = rsEncode(unit, ecLen);
    for (let e = 0; e < ecLen * 8; e++) if ((((ec[e >>> 3] ?? 0) >>> (7 - (e & 7))) & 1) === 1) parity[e]?.push(q);
  }
  parityCache.set(key, parity);
  return parity;
}

export class QuadModel {
  readonly geo: QuadGeometry;
  readonly options: ModelOptions;
  /** Variable of each M cell, or -1 when fixed. */
  readonly cellVar: Int32Array;
  readonly varCell: number[];
  readonly nVars: number;

  constructor(version: number, options: ModelOptions) {
    this.geo = quadGeometry(version);
    this.options = options;
    const n2 = this.geo.size * this.geo.size;
    this.cellVar = new Int32Array(n2).fill(-1);
    this.varCell = [];
    for (let m = 0; m < n2; m++) {
      if ((this.geo.fixed[m] ?? -1) === -1) {
        this.cellVar[m] = this.varCell.length;
        this.varCell.push(m);
      }
    }
    this.nVars = this.varCell.length + FRAME_COUNT * options.errorCodewordBudget * 8;
  }

  get version(): number {
    return this.geo.version;
  }

  newSystem(): Gf2System {
    return new Gf2System(this.nVars);
  }

  /** Equations of frame k: hard rows in the order format copy 0, version copy 0, content, EC; soft rows per word. */
  frameEquations(k: number, cfg: FrameConfig): FrameEquations {
    const { size, layout } = this.geo;
    const map = this.geo.frameCell[k];
    if (map === undefined) throw new RangeError(`frame ${k} out of range`);
    const bl = blockLayout(this.version, cfg.ec);
    const errSet = new Set(cfg.errorCodewords);
    if (errSet.size > this.options.errorCodewordBudget) throw new RangeError(`frame ${k}: ${errSet.size} error codewords exceed the budget`);
    const slots = streamSlots(bl);
    const perBlock = new Array<number>(bl.dataPerBlock.length).fill(0);
    for (const i of errSet) {
      const s = slots[i];
      if (s === undefined) throw new RangeError(`frame ${k}: codeword ${i} out of range`);
      perBlock[s.block] = (perBlock[s.block] ?? 0) + 1;
    }
    perBlock.forEach((cnt, b) => {
      if (cnt > Math.floor(bl.ecPerBlock / 2)) throw new RangeError(`frame ${k}: block ${b} has ${cnt} error codewords, capacity ${Math.floor(bl.ecPerBlock / 2)}`);
    });

    const nVars = this.nVars;
    const eBase = this.varCell.length + k * this.options.errorCodewordBudget * 8;
    // Read value at a frame cell: variable index (or -1) and constant.
    const readVar = (f: number): number => {
      const r = Math.floor(f / size);
      const c = f % size;
      if (inCover(size, r, c)) return -1;
      return this.cellVar[map[f] ?? 0] ?? -1;
    };
    const readConst = (f: number): number => {
      const r = Math.floor(f / size);
      const c = f % size;
      if (inCover(size, r, c)) return 0;
      const fx = this.geo.fixed[map[f] ?? 0] ?? -1;
      return fx === -1 ? 0 : fx;
    };
    const out: Labeled[] = [];
    const soft: Labeled[][] = [];
    const cellRow = (f: number, value: number, label: string): Labeled => {
      const row = new Uint32Array((nVars >>> 5) + 1);
      const v = readVar(f);
      if (v >= 0) flipBit(row, v);
      if ((readConst(f) ^ value) === 1) flipBit(row, nVars);
      return { row, label };
    };
    const words: Array<{ name: string; cells: [number[], number[]]; word: number }> = [{ name: "format", cells: layout.formatCells, word: formatBits(cfg.ec, cfg.mask) }];
    if (this.version >= 7) words.push({ name: "version", cells: layout.versionCells, word: versionBits(this.version) });
    for (const { name, cells, word } of words) {
      cells[0].forEach((f, i) => out.push(cellRow(f, bitOf(word, i), `frame ${k} ${name} copy 0 bit ${i}`)));
      if (this.options.secondCopy === "free") continue;
      const second = cells[1].map((f, i) => cellRow(f, bitOf(word, i), `frame ${k} ${name} copy 1 bit ${i}`));
      if (this.options.secondCopy === "exact") out.push(...second);
      else soft.push(second);
    }

    // Stream bit b -> (variable, constant) after unmasking.
    const streamBitVar = (b: number): number => readVar(layout.bitCell[b] ?? 0);
    const streamBitConst = (b: number): number => {
      const f = layout.bitCell[b] ?? 0;
      return readConst(f) ^ maskBit(cfg.mask, Math.floor(f / size), f % size);
    };

    // Message bits (data codewords in block order).
    const offsets = blockDataOffsets(bl);
    const msgVar = new Int32Array(bl.totalData * 8).fill(-1);
    const msgConst = new Uint8Array(bl.totalData * 8);
    const ecStream: number[][] = bl.dataPerBlock.map(() => []);
    let eSlot = 0;
    slots.forEach((s, i) => {
      if (s.kind === "ec") {
        ecStream[s.block]?.push(i);
        return;
      }
      const base = ((offsets[s.block] ?? 0) + s.indexInBlock) * 8;
      if (errSet.has(i)) {
        for (let t = 0; t < 8; t++) msgVar[base + t] = eBase + eSlot * 8 + t;
        eSlot++;
        return;
      }
      for (let t = 0; t < 8; t++) {
        msgVar[base + t] = streamBitVar(i * 8 + t);
        msgConst[base + t] = streamBitConst(i * 8 + t);
      }
    });

    if (cfg.content.length > msgVar.length) throw new RangeError(`frame ${k}: content of ${cfg.content.length} bits exceeds ${msgVar.length}`);
    cfg.content.forEach((bit, i) => {
      const row = new Uint32Array((nVars >>> 5) + 1);
      const v = msgVar[i] ?? -1;
      if (v >= 0) flipBit(row, v);
      if (((msgConst[i] ?? 0) ^ bit) === 1) flipBit(row, nVars);
      out.push({ row, label: `frame ${k} content bit ${i}` });
    });

    bl.dataPerBlock.forEach((dataLen, b) => {
      const parity = parityMatrix(dataLen, bl.ecPerBlock);
      const msgBase = (offsets[b] ?? 0) * 8;
      (ecStream[b] ?? []).forEach((streamIndex, j) => {
        if (errSet.has(streamIndex)) return;
        for (let t = 0; t < 8; t++) {
          const row = new Uint32Array((nVars >>> 5) + 1);
          let c = streamBitConst(streamIndex * 8 + t);
          const sv = streamBitVar(streamIndex * 8 + t);
          if (sv >= 0) flipBit(row, sv);
          for (const q of parity[j * 8 + t] ?? []) {
            const v = msgVar[msgBase + q] ?? -1;
            if (v >= 0) flipBit(row, v);
            c ^= msgConst[msgBase + q] ?? 0;
          }
          if (c === 1) flipBit(row, nVars);
          out.push({ row, label: `frame ${k} block ${b} ec codeword ${j} bit ${t}` });
        }
      });
    });
    return { hard: out, soft };
  }

  /** Module matrix of M from a solution vector. */
  materialize(x: Uint8Array): Matrix {
    const n2 = this.geo.size * this.geo.size;
    const modules = new Uint8Array(n2);
    for (let m = 0; m < n2; m++) {
      const fx = this.geo.fixed[m] ?? -1;
      modules[m] = fx !== -1 ? fx : (x[this.cellVar[m] ?? 0] ?? 0);
    }
    return { size: this.geo.size, modules };
  }
}

/** What a reader sees in frame k: M rotated, with the covered corner painted white. */
export function frameView(m: Matrix, k: number): Matrix {
  const geo = quadGeometry((m.size - 17) / 4);
  const map = geo.frameCell[k];
  if (map === undefined) throw new RangeError(`frame ${k} out of range`);
  const modules = new Uint8Array(m.size * m.size);
  for (let f = 0; f < modules.length; f++) {
    const r = Math.floor(f / m.size);
    const c = f % m.size;
    modules[f] = inCover(m.size, r, c) ? 0 : (m.modules[map[f] ?? 0] ?? 0);
  }
  return { size: m.size, modules };
}

/** M with the covered corner of frame k painted white, in M's own orientation (what gets printed and photographed). */
export function coverCorner(m: Matrix, k: number): Matrix {
  const geo = quadGeometry((m.size - 17) / 4);
  const map = geo.frameCell[k];
  if (map === undefined) throw new RangeError(`frame ${k} out of range`);
  const modules = m.modules.slice();
  for (let r = m.size - 8; r < m.size; r++) for (let c = m.size - 8; c < m.size; c++) modules[map[r * m.size + c] ?? 0] = 0;
  return { size: m.size, modules };
}
