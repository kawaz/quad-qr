// The quad symbol as a GF(2) affine system.
//
// Unknowns
//   - one variable per free cell of M (cells not fixed by finders / timing / shared alignment patterns)
//   - for each frame, 8 variables per data codeword the frame is allowed to read wrong (its true value is then
//     whatever the solution says, and Reed-Solomon restores it)
//
// What frame k reads at frame cell f: the fixed value when M's cell is fixed, otherwise the cell's variable. Under the
// cover the value is unknown (a finger, its shadow, whatever the camera sees): every codeword with a bit there is
// left to Reed-Solomon, so no equation of frame k reads a covered cell. (With the "white" cover fill the covered
// cells read as 0 instead, and only the codewords whose content disagrees with that need correcting.) A data bit is
// the read value XOR the frame's mask bit at f.
//
// Equations of frame k (FrameConfig gives ec, mask, the error codewords E and the content bits)
//   - format (and version, version 7+) information: the cells of the required copies equal the frame's word
//   - content: message bit i equals content bit i (header, payload, terminator; padding after them is free)
//   - EC: for every EC codeword not in E, each bit equals the GF(2)-linear Reed-Solomon parity of the message bits
// A message bit is the data bit read at its position, or a free variable when its codeword is in E.
// Systematic RS means the message bits need no unknowns of their own, which keeps the system to roughly
// (free cells) x (4 x EC bits + content) instead of carrying all 4 messages as unknowns.

import * as v from "valibot";
import { blockDataOffsets, streamSlots } from "../qr/codewords.ts";
import type { Matrix } from "../qr/encode.ts";
import { bitOf, formatBits, versionBits } from "../qr/info.ts";
import { maskBit } from "../qr/mask.ts";
import { rsEncode } from "../qr/rs.ts";
import { blockLayout, type EcLevel } from "../qr/tables.ts";
import { layoutFor } from "../qr/layout.ts";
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
 * How one copy of the format (or version) information of a frame is drawn.
 * - exact: every bit equals the frame's word
 * - near: up to NEAR_COPY_MISMATCHES bits may differ. BCH(15,5) / BCH(18,6) have minimum distance 7 / 8, so such a
 *   copy still decodes to the frame's own word and to no other.
 * - free: the copy's cells are left to the other frames
 * Copy 0 of the format sits around the frame's top-left finder, copy 1 is split between the other two finders;
 * version copy 0 sits next to the top-right finder, copy 1 next to the bottom-left one.
 */
export const CopyModeSchema = v.picklist(["exact", "near", "free"]);
export type CopyMode = v.InferOutput<typeof CopyModeSchema>;
/** [copy 0, copy 1]; at least one copy must be readable (not free). */
export const CopyPairSchema = v.pipe(
  v.tuple([CopyModeSchema, CopyModeSchema]),
  v.check(([a, b]) => a !== "free" || b !== "free", "at least one copy must be exact or near"),
);
export type CopyPair = v.InferOutput<typeof CopyPairSchema>;
export type InfoCopies = { format: CopyPair; version: CopyPair };
export const NEAR_COPY_MISMATCHES = 3;

/**
 * Format copy 1 crosses the other frames' timing lines and copy 0 of the neighbours, so it is near. Version copy 0
 * of frame k+1 lies on 6 cells of frame k's format copy 0 and copy 1 of frame k-1 on 6 more; no format word agrees
 * with the version word there at versions 7, 8 and 10 (only H / mask 7 at 9). Readers take the version from
 * whichever copy decodes (docs/findings/2026-11-27-stage3-4-capacity.md), so copy 0 is left to the other frames and
 * copy 1 is near. A free copy is checked after solving so that it never decodes to a wrong word (wrongInfoCopies).
 */
export const DEFAULT_INFO_COPIES: InfoCopies = { format: ["exact", "near"], version: ["free", "near"] };

/**
 * What a reader is assumed to see under the cover.
 * - any: anything (finger, shadow, noise); every codeword with a bit under the cover is a planned error
 * - white: light modules; a covered content bit that agrees with white XOR mask costs nothing
 */
export const CoverFillSchema = v.picklist(["any", "white"]);
export type CoverFill = v.InferOutput<typeof CoverFillSchema>;
/** size: side of the covered square in modules (geometry.ts: MIN_COVER_SIZE ... maxCoverSize). */
export type CoverModel = { size: number; fill: CoverFill };

export type ModelOptions = {
  info: InfoCopies;
  cover: CoverModel;
  /** Maximum size of FrameConfig.errorCodewords, used to reserve variables. */
  errorCodewordBudget: number;
};

/** owner: interleaved-stream index of the codeword the row belongs to (content bit or EC bit), -1 for info rows. */
export type Labeled = { row: Uint32Array; label: string; owner: number };
/** exact: must all hold. soft: rows of each "near" copy, of which up to NEAR_COPY_MISMATCHES per copy may be dropped. */
export type InfoEquations = { exact: Labeled[]; soft: Labeled[][] };
export type DataEquations = { content: Labeled[]; ec: Labeled[] };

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
    this.geo = quadGeometry(version, options.cover.size);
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

  private frameMap(k: number): Int32Array {
    const map = this.geo.frameCell[k];
    if (map === undefined) throw new RangeError(`frame ${k} out of range`);
    return map;
  }

  /** True when frame cell f lies under the frame's cover. */
  covered(f: number): boolean {
    const { size, coverSize } = this.geo;
    return inCover(size, coverSize, Math.floor(f / size), f % size);
  }

  /** Variable read at frame cell f of frame k, or -1 when the frame reads a constant there (white cover fill). */
  private readVar(k: number, f: number): number {
    if (this.covered(f)) return -1;
    return this.cellVar[this.frameMap(k)[f] ?? 0] ?? -1;
  }

  /** Constant part of the value read at frame cell f of frame k (0 under a white cover, the fixed value, or 0). */
  private readConst(k: number, f: number): number {
    if (this.covered(f)) return 0;
    const fx = this.geo.fixed[this.frameMap(k)[f] ?? 0] ?? -1;
    return fx === -1 ? 0 : fx;
  }

  private newRow(): Uint32Array {
    return new Uint32Array((this.nVars >>> 5) + 1);
  }

  /** Format (and version, 7+) rows of frame k for EC level ec and mask, split by the copy modes of the options. */
  infoEquations(k: number, ec: EcLevel, mask: number): InfoEquations {
    const { layout } = this.geo;
    const cellRow = (f: number, value: number, label: string): Labeled => {
      const row = this.newRow();
      const v = this.readVar(k, f);
      if (v >= 0) flipBit(row, v);
      if ((this.readConst(k, f) ^ value) === 1) flipBit(row, this.nVars);
      return { row, label, owner: -1 };
    };
    const exact: Labeled[] = [];
    const soft: Labeled[][] = [];
    const words: Array<{ name: string; cells: [number[], number[]]; word: number; modes: CopyPair }> = [
      { name: "format", cells: layout.formatCells, word: formatBits(ec, mask), modes: this.options.info.format },
    ];
    if (this.version >= 7) words.push({ name: "version", cells: layout.versionCells, word: versionBits(this.version), modes: this.options.info.version });
    for (const { name, cells, word, modes } of words) {
      modes.forEach((mode, copy) => {
        if (mode === "free") return;
        const rows = (cells[copy] ?? []).map((f, i) => cellRow(f, bitOf(word, i), `frame ${k} ${name} copy ${copy} bit ${i}`));
        if (mode === "exact") exact.push(...rows);
        else soft.push(rows);
      });
    }
    return { exact, soft };
  }

  /**
   * Per stream codeword of frame k: content bits that the frame reads as a constant (covered corner, another
   * frame's timing) and that disagree with the content after unmasking. Only such codewords must be read wrong;
   * a content bit on a constant that happens to agree costs nothing.
   */
  constantMismatches(k: number, ec: EcLevel, mask: number, content: readonly number[]): number[] {
    const { size, layout } = this.geo;
    const bl = blockLayout(this.version, ec);
    const offsets = blockDataOffsets(bl);
    const out = new Array<number>(bl.totalCodewords).fill(0);
    streamSlots(bl).forEach((s, i) => {
      if (s.kind !== "data") return;
      const base = ((offsets[s.block] ?? 0) + s.indexInBlock) * 8;
      for (let t = 0; t < 8 && base + t < content.length; t++) {
        const f = layout.bitCell[i * 8 + t] ?? 0;
        if (this.readVar(k, f) >= 0) continue;
        const read = this.readConst(k, f) ^ maskBit(mask, Math.floor(f / size), f % size);
        if (read !== content[base + t]) out[i] = (out[i] ?? 0) + 1;
      }
    });
    return out;
  }

  /** Content and EC rows of frame k (the format rows come from infoEquations). */
  dataEquations(k: number, cfg: FrameConfig): DataEquations {
    const { size, layout } = this.geo;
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
    if (this.options.cover.fill === "any") {
      // An equation on a covered cell would assume a value the reader may not see.
      const exposed = layout.bitCell.findIndex((f, b) => b < bl.totalCodewords * 8 && this.covered(f) && !errSet.has(b >>> 3));
      if (exposed !== -1) throw new RangeError(`frame ${k}: codeword ${exposed >>> 3} lies under the cover but is not a planned error`);
    }

    const nVars = this.nVars;
    const eBase = this.varCell.length + k * this.options.errorCodewordBudget * 8;
    // Stream bit b -> (variable, constant) after unmasking.
    const streamBitVar = (b: number): number => this.readVar(k, layout.bitCell[b] ?? 0);
    const streamBitConst = (b: number): number => {
      const f = layout.bitCell[b] ?? 0;
      return this.readConst(k, f) ^ maskBit(cfg.mask, Math.floor(f / size), f % size);
    };

    // Message bits (data codewords in block order) and the stream codeword each comes from.
    const offsets = blockDataOffsets(bl);
    const msgVar = new Int32Array(bl.totalData * 8).fill(-1);
    const msgConst = new Uint8Array(bl.totalData * 8);
    const msgOwner = new Int32Array(bl.totalData);
    const ecStream: number[][] = bl.dataPerBlock.map(() => []);
    let eSlot = 0;
    slots.forEach((s, i) => {
      if (s.kind === "ec") {
        ecStream[s.block]?.push(i);
        return;
      }
      const cw = (offsets[s.block] ?? 0) + s.indexInBlock;
      msgOwner[cw] = i;
      if (errSet.has(i)) {
        for (let t = 0; t < 8; t++) msgVar[cw * 8 + t] = eBase + eSlot * 8 + t;
        eSlot++;
        return;
      }
      for (let t = 0; t < 8; t++) {
        msgVar[cw * 8 + t] = streamBitVar(i * 8 + t);
        msgConst[cw * 8 + t] = streamBitConst(i * 8 + t);
      }
    });

    if (cfg.content.length > msgVar.length) throw new RangeError(`frame ${k}: content of ${cfg.content.length} bits exceeds ${msgVar.length}`);
    const content: Labeled[] = cfg.content.map((bit, i) => {
      const row = this.newRow();
      const v = msgVar[i] ?? -1;
      if (v >= 0) flipBit(row, v);
      if (((msgConst[i] ?? 0) ^ bit) === 1) flipBit(row, nVars);
      return { row, label: `frame ${k} content bit ${i}`, owner: msgOwner[i >>> 3] ?? -1 };
    });

    const ec: Labeled[] = [];
    bl.dataPerBlock.forEach((dataLen, b) => {
      const parity = parityMatrix(dataLen, bl.ecPerBlock);
      const msgBase = (offsets[b] ?? 0) * 8;
      (ecStream[b] ?? []).forEach((streamIndex, j) => {
        if (errSet.has(streamIndex)) return;
        for (let t = 0; t < 8; t++) {
          const row = this.newRow();
          let c = streamBitConst(streamIndex * 8 + t);
          const sv = streamBitVar(streamIndex * 8 + t);
          if (sv >= 0) flipBit(row, sv);
          for (const q of parity[j * 8 + t] ?? []) {
            const v = msgVar[msgBase + q] ?? -1;
            if (v >= 0) flipBit(row, v);
            c ^= msgConst[msgBase + q] ?? 0;
          }
          if (c === 1) flipBit(row, nVars);
          ec.push({ row, label: `frame ${k} block ${b} ec codeword ${j} bit ${t}`, owner: streamIndex });
        }
      });
    });
    return { content, ec };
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

function popcount(x: number): number {
  let n = 0;
  for (let y = x; y !== 0; y &= y - 1) n++;
  return n;
}

const ALL_FORMAT_WORDS = (["L", "M", "Q", "H"] as const).flatMap((ec) => [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => formatBits(ec, mask)));
/** Version words 7-40: a reader matches the copy against all of them. */
const ALL_VERSION_WORDS = Array.from({ length: 34 }, (_, i) => versionBits(i + 7));

/**
 * Copies of the frame's info words that a reader would decode (within NEAR_COPY_MISMATCHES bits) to a word other
 * than the frame's own. Only free copies can do so; exact and near copies are within 3 bits of their own word and
 * BCH distance keeps them at least 4 away from every other word.
 */
export function wrongInfoCopies(view: Matrix, ec: EcLevel, mask: number): string[] {
  const layout = layoutFor((view.size - 17) / 4);
  const read = (cells: number[]): number => cells.reduce((w, cell, i) => w | ((view.modules[cell] ?? 0) << i), 0);
  const out: string[] = [];
  const words: Array<{ name: string; cells: [number[], number[]]; own: number; all: number[] }> = [{ name: "format", cells: layout.formatCells, own: formatBits(ec, mask), all: ALL_FORMAT_WORDS }];
  if (layout.version >= 7) words.push({ name: "version", cells: layout.versionCells, own: versionBits(layout.version), all: ALL_VERSION_WORDS });
  for (const { name, cells, own, all } of words) {
    cells.forEach((c, copy) => {
      const w = read(c);
      if (all.some((other) => other !== own && popcount(w ^ other) <= NEAR_COPY_MISMATCHES)) out.push(`${name} copy ${copy}`);
    });
  }
  return out;
}

/**
 * What a reader sees in frame k: M rotated, with the covered corner (coverSize modules) painted by paint (frame row
 * and column -> module; white by default).
 */
export function frameView(m: Matrix, k: number, coverSize: number, paint: (r: number, c: number) => number = () => 0): Matrix {
  const geo = quadGeometry((m.size - 17) / 4, coverSize);
  const map = geo.frameCell[k];
  if (map === undefined) throw new RangeError(`frame ${k} out of range`);
  const modules = new Uint8Array(m.size * m.size);
  for (let f = 0; f < modules.length; f++) {
    const r = Math.floor(f / m.size);
    const c = f % m.size;
    modules[f] = inCover(m.size, coverSize, r, c) ? paint(r, c) & 1 : (m.modules[map[f] ?? 0] ?? 0);
  }
  return { size: m.size, modules };
}

/** M with the covered corner of frame k (coverSize modules) painted white, in M's own orientation. */
export function coverCorner(m: Matrix, k: number, coverSize: number): Matrix {
  const geo = quadGeometry((m.size - 17) / 4, coverSize);
  const map = geo.frameCell[k];
  if (map === undefined) throw new RangeError(`frame ${k} out of range`);
  const modules = m.modules.slice();
  for (let r = m.size - coverSize; r < m.size; r++) for (let c = m.size - coverSize; c < m.size; c++) modules[map[r * m.size + c] ?? 0] = 0;
  return { size: m.size, modules };
}
