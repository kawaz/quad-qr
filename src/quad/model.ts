// The quad symbol as a GF(2) affine system.
//
// Unknowns
//   - one variable per free cell of M (cells not fixed by finders / timing / shared alignment patterns)
//   - for each frame, 8 variables per data codeword the frame is allowed to read wrong (its true value is then
//     whatever the solution says, and Reed-Solomon restores it)
//
// What frame k reads at frame cell f: the fixed value when M's cell is fixed, otherwise the cell's variable. Under the
// fingertip the value is unknown (skin, shadow, whatever the camera sees): every codeword with a bit there is left to
// Reed-Solomon, so no equation of frame k reads a covered cell. A data bit is the read value XOR the mask bit at f.
//
// Equations of frame k (FrameConfig gives the mask, the error codewords E and the content bits; the EC level is L)
//   - format (and version, version 7+) information, see infoEquations
//   - content: message bit i equals content bit i (header, payload, terminator; padding after them is free)
//   - EC: for every EC codeword not in E, each bit equals the GF(2)-linear Reed-Solomon parity of the message bits
// A message bit is the data bit read at its position, or a free variable when its codeword is in E.
// Systematic RS means the message bits need no unknowns of their own, which keeps the system to roughly
// (free cells) x (4 x EC bits + content) instead of carrying all 4 messages as unknowns.

import { blockDataOffsets, streamSlots } from "../qr/codewords.ts";
import { bitOf, EC_INDICATORS, formatBits, versionBits } from "../qr/info.ts";
import { layoutFor, type Matrix } from "../qr/layout.ts";
import { maskBit } from "../qr/mask.ts";
import { rsEncode } from "../qr/rs.ts";
import { blockLayout } from "../qr/tables.ts";
import { FRAME_COUNT, type QuadGeometry, quadGeometry } from "./geometry.ts";
import { flipBit, Gf2System } from "./gf2.ts";

export type FrameConfig = {
  mask: number;
  /** Interleaved-stream codeword indices this frame may read wrong; at most floor(EC / 2) per block. */
  errorCodewords: readonly number[];
  /** Bits fixed from the start of the message (segment + terminator). */
  content: readonly number[];
};

/**
 * Bits a "near" information copy may differ from the frame's word. BCH(15,5) / BCH(18,6) have minimum distance 7 / 8,
 * so such a copy still decodes to the frame's own word and to no other.
 */
export const NEAR_COPY_MISMATCHES = 3;

/** owner: interleaved-stream index of the codeword the row belongs to (content bit or EC bit), -1 for info rows. */
export type Labeled = { row: Uint32Array; owner: number };
/** exact: must all hold. near: rows of each near copy, of which up to NEAR_COPY_MISMATCHES per copy may fail. */
export type InfoEquations = { exact: Labeled[]; near: Labeled[][] };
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
  /** Variable of each M cell, or -1 when fixed. */
  readonly cellVar: Int32Array;
  readonly varCell: number[];
  /** Error-codeword variables reserved per frame (8 per codeword, the whole correction capacity). */
  readonly errorBudget: number;
  readonly nVars: number;

  constructor(version: number) {
    this.geo = quadGeometry(version);
    const n2 = this.geo.size * this.geo.size;
    this.cellVar = new Int32Array(n2).fill(-1);
    this.varCell = [];
    for (let m = 0; m < n2; m++) {
      if ((this.geo.fixed[m] ?? -1) === -1) {
        this.cellVar[m] = this.varCell.length;
        this.varCell.push(m);
      }
    }
    const bl = blockLayout(version);
    this.errorBudget = bl.dataPerBlock.length * Math.floor(bl.ecPerBlock / 2);
    this.nVars = this.varCell.length + FRAME_COUNT * this.errorBudget * 8;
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

  /** Variable read at frame cell f of frame k, or -1 when the frame reads a fixed module there. */
  private readVar(k: number, f: number): number {
    return this.cellVar[this.frameMap(k)[f] ?? 0] ?? -1;
  }

  /** Constant part of the value read at frame cell f of frame k (the fixed value, or 0). */
  private readConst(k: number, f: number): number {
    const fx = this.geo.fixed[this.frameMap(k)[f] ?? 0] ?? -1;
    return fx === -1 ? 0 : fx;
  }

  private newRow(): Uint32Array {
    return new Uint32Array((this.nVars >>> 5) + 1);
  }

  /**
   * Format (and version, 7+) rows of frame k. Format copy 0 (around the frame's top-left finder) is exact; copy 1
   * crosses the other frames' timing and copy 0 of the neighbours, so it is near. Version copy 0 of frame k+1 lies on
   * frame k's format copy 0 where no format word agrees with the version word, so it is left to the other frames;
   * copy 1 is near. Readers take the version from whichever copy decodes. A free copy is checked after solving so
   * that it never decodes to a wrong word (wrongInfoCopies).
   */
  infoEquations(k: number, mask: number): InfoEquations {
    const { layout } = this.geo;
    const rows = (cells: readonly number[], word: number): Labeled[] =>
      cells.map((f, i) => {
        const row = this.newRow();
        const v = this.readVar(k, f);
        if (v >= 0) flipBit(row, v);
        if ((this.readConst(k, f) ^ bitOf(word, i)) === 1) flipBit(row, this.nVars);
        return { row, owner: -1 };
      });
    const format = formatBits(mask);
    const near = [rows(layout.formatCells[1], format)];
    if (this.version >= 7) near.push(rows(layout.versionCells[1], versionBits(this.version)));
    return { exact: rows(layout.formatCells[0], format), near };
  }

  /**
   * Per stream codeword of frame k: content bits that the frame reads as a fixed module (another frame's timing,
   * finder or alignment) and that disagree with the content after unmasking. Such codewords must be read wrong.
   */
  constantMismatches(k: number, mask: number, content: readonly number[]): number[] {
    const { size, layout } = this.geo;
    const bl = blockLayout(this.version);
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

  /** Content and EC rows of frame k (the information rows come from infoEquations). */
  dataEquations(k: number, cfg: FrameConfig): DataEquations {
    const { size, layout, covered } = this.geo;
    const bl = blockLayout(this.version);
    const errSet = new Set(cfg.errorCodewords);
    const slots = streamSlots(bl);
    const perBlock = new Array<number>(bl.dataPerBlock.length).fill(0);
    for (const i of errSet) {
      const s = slots[i];
      if (s === undefined) throw new RangeError(`frame ${k}: codeword ${i} out of range`);
      perBlock[s.block] = (perBlock[s.block] ?? 0) + 1;
    }
    if (perBlock.some((n) => n > Math.floor(bl.ecPerBlock / 2))) throw new RangeError(`frame ${k}: error codewords beyond the correction capacity`);
    // An equation on a covered cell would assume a value the reader may not see.
    const exposed = layout.bitCell.findIndex((f, b) => b < bl.totalCodewords * 8 && covered[f] === 1 && !errSet.has(b >>> 3));
    if (exposed !== -1) throw new RangeError(`frame ${k}: codeword ${exposed >>> 3} lies under the cover but is not a planned error`);

    const nVars = this.nVars;
    const eBase = this.varCell.length + k * this.errorBudget * 8;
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
      return { row, owner: msgOwner[i >>> 3] ?? -1 };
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
          ec.push({ row, owner: streamIndex });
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

const ALL_FORMAT_WORDS = EC_INDICATORS.flatMap((ec) => [0, 1, 2, 3, 4, 5, 6, 7].map((mask) => formatBits(mask, ec)));
/** Version words 7-40: a reader matches the copy against all of them. */
const ALL_VERSION_WORDS = Array.from({ length: 34 }, (_, i) => versionBits(i + 7));

/**
 * Copies of the frame's information words that a reader would decode (within NEAR_COPY_MISMATCHES bits) to a word
 * other than the frame's own. Only the free version copy can; exact and near copies are within 3 bits of their own
 * word, and BCH distance keeps them at least 4 away from every other word.
 */
export function wrongInfoCopies(view: Matrix, mask: number): string[] {
  const layout = layoutFor((view.size - 17) / 4);
  const read = (cells: number[]): number => cells.reduce((w, cell, i) => w | ((view.modules[cell] ?? 0) << i), 0);
  const out: string[] = [];
  const words: Array<{ name: string; cells: [number[], number[]]; own: number; all: number[] }> = [{ name: "format", cells: layout.formatCells, own: formatBits(mask), all: ALL_FORMAT_WORDS }];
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
 * What a reader sees in frame k: M rotated, with the covered cells painted by paint (frame row and column -> module;
 * white by default).
 */
export function frameView(m: Matrix, k: number, paint: (r: number, c: number) => number = () => 0): Matrix {
  const geo = quadGeometry((m.size - 17) / 4);
  const map = geo.frameCell[k];
  if (map === undefined) throw new RangeError(`frame ${k} out of range`);
  const modules = new Uint8Array(m.size * m.size);
  for (let f = 0; f < modules.length; f++) {
    modules[f] = geo.covered[f] === 1 ? paint(Math.floor(f / m.size), f % m.size) & 1 : (m.modules[map[f] ?? 0] ?? 0);
  }
  return { size: m.size, modules };
}
