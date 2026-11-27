// Search for a quad symbol whose four frames read as the requested contents (docs/decisions/DR-0009-symbol-construction.md).
//
// All four frames use EC level L and one mask. For each mask:
// 1. the information rows of the four frames (exact copies must hold, each near copy may miss 3 bits)
// 2. the error codewords E of each frame start as the codewords under the fingertip and the content codewords that
//    fall on another frame's fixed modules with the wrong value
// 3. the content rows, then the EC rows of all frames are added, interleaved across the frames; every row that
//    contradicts the rows before it puts its codeword into E of its frame, and the system is built again. E only
//    grows, so this ends when no row contradicts (a symbol) or a block needs more than its capacity minus MIN_MARGIN
// The mask leaving the largest margin (correction capacity left over per block) is taken.

import { streamSlots } from "../qr/codewords.ts";
import { contentBits } from "../qr/content.ts";
import type { Matrix } from "../qr/layout.ts";
import { blockLayout } from "../qr/tables.ts";
import { FRAME_COUNT } from "./geometry.ts";
import type { Gf2System } from "./gf2.ts";
import { type DataEquations, frameView, NEAR_COPY_MISMATCHES, QuadModel, wrongInfoCopies } from "./model.ts";

/**
 * Correction capacity per block (in codewords) a symbol keeps beyond its planned errors, at least: room for a finger
 * off the finder's centre and for camera noise (docs/decisions/DR-0009-symbol-construction.md).
 */
export const MIN_MARGIN = 2;

export type QuadSolution = {
  matrix: Matrix;
  mask: number;
  /** Correction capacity per block left over after the planned errors (the smallest over the frames' blocks). */
  margin: number;
  /** The planned error codewords of each frame (interleaved-stream indices). */
  errorCodewords: number[][];
};
export type SearchResult = { ok: true; value: QuadSolution } | { ok: false; reason: "too-long" | "no-solution" };

/** Stream codewords that have at least one bit under the fingertip (the same for every frame). */
export function coveredCodewords(model: QuadModel): number[] {
  const { covered, layout } = model.geo;
  const set = new Set<number>();
  layout.bitCell.forEach((cell, b) => {
    if (covered[cell] === 1) set.add(b >>> 3);
  });
  return [...set].sort((a, b) => a - b);
}

/** contents: one per frame (frame k is read while the corner COVERED_CORNER_NAMES[k] is covered). */
export function searchQuad(version: number, contents: readonly string[]): SearchResult {
  if (contents.length !== FRAME_COUNT) throw new RangeError(`need ${FRAME_COUNT} contents, got ${contents.length}`);
  const bl = blockLayout(version);
  const bits = contents.map((c) => contentBits(c, bl.totalData * 8));
  const content: number[][] = [];
  for (const b of bits) {
    if (b === undefined) return { ok: false, reason: "too-long" };
    content.push(b);
  }
  const model = new QuadModel(version);
  let best: QuadSolution | undefined;
  for (let mask = 0; mask < 8; mask++) {
    const s = solveMask(model, mask, content);
    if (s !== undefined && (best === undefined || s.margin > best.margin)) best = s;
  }
  return best === undefined ? { ok: false, reason: "no-solution" } : { ok: true, value: best };
}

/** The information rows of all frames, or undefined when they contradict (beyond the tolerance of the near copies). */
function infoSystem(model: QuadModel, mask: number): Gf2System | undefined {
  const sys = model.newSystem();
  const infos = Array.from({ length: FRAME_COUNT }, (_, k) => model.infoEquations(k, mask));
  for (const info of infos) for (const eq of info.exact) if (sys.add(eq.row) === "inconsistent") return undefined;
  for (const info of infos) {
    for (const copy of info.near) {
      let miss = 0;
      for (const eq of copy) if (sys.add(eq.row) === "inconsistent") miss++;
      if (miss > NEAR_COPY_MISMATCHES) return undefined;
    }
  }
  return sys;
}

function solveMask(model: QuadModel, mask: number, content: readonly number[][]): QuadSolution | undefined {
  const info = infoSystem(model, mask);
  if (info === undefined) return undefined;
  const bl = blockLayout(model.version);
  const slots = streamSlots(bl);
  const limit = Math.floor(bl.ecPerBlock / 2) - MIN_MARGIN;
  const covered = coveredCodewords(model);
  const errors = content.map((c, k) => new Set([...covered, ...model.constantMismatches(k, mask, c).flatMap((n, i) => (n > 0 ? [i] : []))]));
  const largestBlock = (set: ReadonlySet<number>): number => {
    const per = new Array<number>(bl.dataPerBlock.length).fill(0);
    for (const i of set) {
      const b = slots[i]?.block ?? 0;
      per[b] = (per[b] ?? 0) + 1;
    }
    return Math.max(...per);
  };
  for (;;) {
    const fullest = Math.max(...errors.map(largestBlock));
    if (fullest > limit) return undefined;
    const sys = info.clone();
    const rows: DataEquations[] = errors.map((e, k) => model.dataEquations(k, { mask, errorCodewords: [...e], content: content[k] ?? [] }));
    // Interleaved across frames, so that the codewords taken into E spread over the frames instead of piling up on
    // the frame added last.
    const contradicting = errors.map(() => new Set<number>());
    for (const part of ["content", "ec"] as const) {
      const n = Math.max(...rows.map((r) => r[part].length));
      for (let i = 0; i < n; i++) {
        rows.forEach((r, k) => {
          const eq = r[part][i];
          if (eq !== undefined && sys.add(eq.row) === "inconsistent") contradicting[k]?.add(eq.owner);
        });
      }
    }
    if (contradicting.every((c) => c.size === 0)) return draw(model, sys, mask, Math.floor(bl.ecPerBlock / 2) - fullest, errors);
    contradicting.forEach((c, k) => {
      for (const i of c) errors[k]?.add(i);
    });
  }
}

/**
 * Picks the modules no row constrains. The free version copy is whatever the other frames leave there; seeds are
 * tried until no copy reads as a wrong word.
 */
function draw(model: QuadModel, sys: Gf2System, mask: number, margin: number, errors: ReadonlyArray<ReadonlySet<number>>): QuadSolution | undefined {
  for (let seed = 1; seed <= 16; seed++) {
    let state = seed;
    const matrix = model.materialize(
      sys.solve(() => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return state >>> 31;
      }),
    );
    if (Array.from({ length: FRAME_COUNT }, (_, k) => wrongInfoCopies(frameView(matrix, k), mask).length).some((n) => n > 0)) continue;
    return { matrix, mask, margin, errorCodewords: errors.map((e) => [...e].sort((a, b) => a - b)) };
  }
  return undefined;
}
