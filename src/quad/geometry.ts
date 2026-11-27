// Geometry of the quad symbol M: four finders, and the four frames a reader sees when one corner is covered.
//
// Frame k is M rotated clockwise k times. With the corner of M that lands at the frame's bottom-right covered,
// a reader finds the three remaining finders at the frame's top-left / top-right / bottom-left and reads the frame
// as a standard symbol. The covered corner of frame k is, in M coordinates:
//   k = 0: bottom-right, k = 1: top-right, k = 2: top-left, k = 3: bottom-left.

import { type Layout, layoutFor, Role } from "../qr/layout.ts";

export const FRAME_COUNT = 4;
export const COVERED_CORNER_NAMES = ["bottom-right", "top-right", "top-left", "bottom-left"] as const;
export type CoveredCorner = (typeof COVERED_CORNER_NAMES)[number];

/** Side of the covered square: finder (7) plus separator (1). */
export const COVER_SIZE = 8;

/** M cell seen at frame cell (r, c) of frame k. */
export function frameToM(size: number, k: number, r: number, c: number): number {
  let rr = r;
  let cc = c;
  for (let i = 0; i < k; i++) {
    const nr = size - 1 - cc;
    cc = rr;
    rr = nr;
  }
  return rr * size + cc;
}

/** True when frame cell (r, c) lies in the covered corner of the frame (its bottom-right 8x8). */
export function inCover(size: number, r: number, c: number): boolean {
  return r >= size - COVER_SIZE && c >= size - COVER_SIZE;
}

/** M cells of the covered corner of frame k. */
export function coverCells(size: number, k: number): number[] {
  const cells: number[] = [];
  for (let r = size - COVER_SIZE; r < size; r++) for (let c = size - COVER_SIZE; c < size; c++) cells.push(frameToM(size, k, r, c));
  return cells;
}

export type QuadGeometry = {
  version: number;
  size: number;
  layout: Layout;
  /** Fixed module value of M per cell (finders, timing, alignment shared by all frames), or -1 when free. */
  fixed: Int8Array;
  /** frameCell[k][f]: M cell under frame k's cell f. */
  frameCell: Int32Array[];
};

const cache = new Map<number, QuadGeometry>();

/**
 * Fixed cells of M. A pattern cell of a frame becomes fixed in M when the frame needs it intact:
 * finders and timing always (the four timing segments of the four frames line up on rows / columns 6 and size-7),
 * alignment patterns only when the 5x5 does not touch the covered corner.
 *
 * Design rationale: the alignment pattern next to the covered corner (version 2+) is left free instead of drawn.
 * It cannot be drawn whole anyway (part of it sits under the cover and part on M's finder separator), so readers
 * must fall back to the finder-only estimate in that frame; leaving the visible part free gives the other frames,
 * where those cells are data, more room. Whether readers accept this is measured, not assumed.
 */
export function quadGeometry(version: number): QuadGeometry {
  const cached = cache.get(version);
  if (cached !== undefined) return cached;
  const layout = layoutFor(version);
  const size = layout.size;
  const frameCell: Int32Array[] = [];
  for (let k = 0; k < FRAME_COUNT; k++) {
    const map = new Int32Array(size * size);
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) map[r * size + c] = frameToM(size, k, r, c);
    frameCell.push(map);
  }
  const coveredAlignment = new Set<number>();
  layout.alignmentCenters.forEach(([r, c], i) => {
    if (r + 2 >= size - COVER_SIZE && c + 2 >= size - COVER_SIZE) coveredAlignment.add(i);
  });
  const fixed = new Int8Array(size * size).fill(-1);
  for (let k = 0; k < FRAME_COUNT; k++) {
    const map = frameCell[k];
    if (map === undefined) continue;
    for (let f = 0; f < size * size; f++) {
      const role = layout.role[f];
      const r = Math.floor(f / size);
      const c = f % size;
      if (inCover(size, r, c)) continue;
      const pattern = role === Role.finder || role === Role.timing || (role === Role.alignment && !coveredAlignment.has(layout.index[f] ?? -1));
      if (!pattern) continue;
      const m = map[f] ?? 0;
      const want = layout.patternValue[f] ?? 0;
      const have = fixed[m] ?? -1;
      if (have !== -1 && have !== want) throw new Error(`frames ${k} disagree on fixed cell ${m} (version ${version})`);
      fixed[m] = want;
    }
  }
  const geo: QuadGeometry = { version, size, layout, fixed, frameCell };
  cache.set(version, geo);
  return geo;
}
