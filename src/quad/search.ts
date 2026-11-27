// Search over per-frame (EC level, mask) for a quad symbol whose four frames read as the requested contents.
//
// The frames only interact through M, so the search is a depth-first walk frame 0 -> 3 on one incremental GF(2)
// system: a branch is cut as soon as the frame just added makes the system inconsistent.

import { blockDataOffsets, streamSlots } from "../qr/codewords.ts";
import type { Matrix } from "../qr/encode.ts";
import { autoSegment, contentBits, type Segment } from "../qr/segments.ts";
import { blockLayout, EC_LEVELS, type EcLevel } from "../qr/tables.ts";
import { FRAME_COUNT, inCover, quadGeometry } from "./geometry.ts";
import type { Gf2System } from "./gf2.ts";
import { type FrameConfig, type FrameEquations, NEAR_COPY_MISMATCHES, QuadModel, type SecondCopy } from "./model.ts";

/**
 * Which codewords a frame lets Reed-Solomon correct instead of satisfying them exactly.
 * - none: every codeword must read exactly (the error-free formulation)
 * - forced-content: the forced codewords (see forcedCodewords) that carry content bits
 * - forced: every forced codeword, as far as the block capacity allows
 * - max: forced codewords first, then EC codewords from the end of each block, up to capacity - margin
 */
export type ErrorPolicy = "none" | "forced-content" | "forced" | "max";

export type SearchOptions = {
  version: number;
  contents: readonly string[];
  ecLevels?: readonly EcLevel[];
  masks?: readonly number[];
  errorPolicy: ErrorPolicy;
  /** Codewords per block kept unused by the policy (reader margin for real-world noise). */
  margin?: number;
  secondCopy: SecondCopy;
  /** Seed for the free variables of the solution. */
  seed?: number;
};

export type FrameChoice = FrameConfig & { segments: Segment[] };

export type SearchResult =
  | { ok: true; matrix: Matrix; frames: FrameChoice[]; rank: number; nVars: number; visited: number; /** dropped soft rows per frame */ secondCopyMismatches: number[] }
  | { ok: false; reason: string; visited: number; deepest: number; conflicts: Map<string, number> };

/**
 * Stream indices of codewords with at least one bit the frame reads as a constant: under the cover, or on a cell
 * M fixes for another frame (its timing segments). The fixed set of M is rotation invariant, so this is the same
 * for every frame.
 */
export function forcedCodewords(version: number): number[] {
  const { size, layout, fixed, frameCell } = quadGeometry(version);
  const map = frameCell[0];
  const set = new Set<number>();
  layout.bitCell.forEach((cell, b) => {
    if (inCover(size, Math.floor(cell / size), cell % size) || (fixed[map?.[cell] ?? 0] ?? -1) !== -1) set.add(b >>> 3);
  });
  return [...set].sort((a, b) => a - b);
}

export function errorCodewordsFor(version: number, ec: EcLevel, contentLength: number, policy: ErrorPolicy, margin: number): number[] | undefined {
  if (policy === "none") return [];
  const bl = blockLayout(version, ec);
  const slots = streamSlots(bl);
  const offsets = blockDataOffsets(bl);
  const cap = Math.floor(bl.ecPerBlock / 2) - (policy === "max" ? margin : 0);
  const used = new Array<number>(bl.dataPerBlock.length).fill(0);
  const chosen: number[] = [];
  const take = (i: number): boolean => {
    const s = slots[i];
    if (s === undefined || (used[s.block] ?? 0) >= cap) return false;
    used[s.block] = (used[s.block] ?? 0) + 1;
    chosen.push(i);
    return true;
  };
  const carriesContent = (i: number): boolean => {
    const s = slots[i];
    if (s === undefined || s.kind !== "data") return false;
    return ((offsets[s.block] ?? 0) + s.indexInBlock) * 8 < contentLength;
  };
  const forced = forcedCodewords(version);
  for (const i of forced.filter(carriesContent)) if (!take(i)) return undefined;
  if (policy === "forced-content") return chosen;
  for (const i of forced.filter((i) => !carriesContent(i))) take(i);
  if (policy === "forced") return chosen;
  // max: fill the remaining capacity with EC codewords, last ones first.
  for (let i = slots.length - 1; i >= 0; i--) {
    const s = slots[i];
    if (s !== undefined && s.kind === "ec" && !chosen.includes(i)) take(i);
  }
  return chosen;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function searchQuad(opts: SearchOptions): SearchResult {
  if (opts.contents.length !== FRAME_COUNT) throw new RangeError(`need ${FRAME_COUNT} contents, got ${opts.contents.length}`);
  const ecLevels = opts.ecLevels ?? EC_LEVELS;
  const masks = opts.masks ?? [0, 1, 2, 3, 4, 5, 6, 7];
  const margin = opts.margin ?? 0;
  const budget = Math.max(
    0,
    ...ecLevels.map((ec) => {
      const bl = blockLayout(opts.version, ec);
      return bl.dataPerBlock.length * Math.floor(bl.ecPerBlock / 2);
    }),
  );
  const model = new QuadModel(opts.version, { secondCopy: opts.secondCopy, errorCodewordBudget: budget });

  type Candidate = { cfg: FrameChoice; rows: FrameEquations };
  const candidates: Candidate[][] = [];
  for (let k = 0; k < FRAME_COUNT; k++) {
    const segments = [autoSegment(opts.contents[k] ?? "")];
    const list: Candidate[] = [];
    for (const ec of ecLevels) {
      const capacity = blockLayout(opts.version, ec).totalData * 8;
      const content = contentBits(segments, opts.version, capacity);
      if (content === undefined) continue;
      const errorCodewords = errorCodewordsFor(opts.version, ec, content.length, opts.errorPolicy, margin);
      if (errorCodewords === undefined) continue;
      for (const mask of masks) {
        const cfg: FrameChoice = { ec, mask, errorCodewords, content, segments };
        list.push({ cfg, rows: model.frameEquations(k, cfg) });
      }
    }
    candidates.push(list);
  }

  let visited = 0;
  let deepest = 0;
  const conflicts = new Map<string, number>();
  const chosen: FrameChoice[] = [];
  const chosenRows: FrameEquations[] = [];
  let mismatches: number[] = [];
  // Soft rows go in after all hard rows of all frames, so dropping one never invalidates a hard row.
  // A soft row that is inconsistent now stays inconsistent once more rows are added, so the check also prunes
  // partial assignments (frames 0..k) before the walk goes deeper.
  const addSoft = (sys: Gf2System, upTo: number): Gf2System | undefined => {
    const branch = sys.clone();
    const dropped: number[] = [];
    for (const rows of chosenRows.slice(0, upTo)) {
      let total = 0;
      for (const word of rows.soft) {
        let miss = 0;
        for (const eq of word) if (branch.add(eq.row.slice()) === "inconsistent") miss++;
        if (miss > NEAR_COPY_MISMATCHES) {
          conflicts.set("second copy beyond tolerance", (conflicts.get("second copy beyond tolerance") ?? 0) + 1);
          return undefined;
        }
        total += miss;
      }
      dropped.push(total);
    }
    mismatches = dropped;
    return branch;
  };
  const walk = (sys: Gf2System, k: number): Gf2System | undefined => {
    if (k === FRAME_COUNT) return addSoft(sys, FRAME_COUNT);
    // Neighbouring frames overlay each other's format copies, so the (ec, mask) of frame 0 is tried first: with
    // equal words the second copies mismatch only where they cross the timing lines.
    const first = chosen[0];
    const list = candidates[k] ?? [];
    const ordered = k === 0 || first === undefined ? list : [...list.filter((c) => c.cfg.ec === first.ec && c.cfg.mask === first.mask), ...list.filter((c) => c.cfg.ec !== first.ec || c.cfg.mask !== first.mask)];
    for (const cand of ordered) {
      visited++;
      const branch = sys.clone();
      let conflict: string | undefined;
      for (const eq of cand.rows.hard) {
        if (branch.add(eq.row.slice()) === "inconsistent") {
          conflict = eq.label;
          break;
        }
      }
      if (conflict !== undefined) {
        const key = conflict.replace(/bit \d+$/, "bit *").replace(/codeword \d+/, "codeword *");
        conflicts.set(key, (conflicts.get(key) ?? 0) + 1);
        continue;
      }
      chosen[k] = cand.cfg;
      chosenRows[k] = cand.rows;
      if (k + 1 < FRAME_COUNT && addSoft(branch, k + 1) === undefined) continue;
      deepest = Math.max(deepest, k + 1);
      const done = walk(branch, k + 1);
      if (done !== undefined) return done;
    }
    return undefined;
  };
  const solved = walk(model.newSystem(), 0);
  if (solved === undefined) {
    const reason = candidates.some((c) => c.length === 0) ? "some frame has no candidate (content too long or error policy over capacity)" : "no combination of EC level and mask is consistent";
    return { ok: false, reason, visited, deepest, conflicts };
  }
  const rand = mulberry32(opts.seed ?? 1);
  const x = solved.solve(() => (rand() < 0.5 ? 0 : 1));
  return { ok: true, matrix: model.materialize(x), frames: chosen.slice(0, FRAME_COUNT), rank: solved.rank, nVars: model.nVars, visited, secondCopyMismatches: mismatches };
}
