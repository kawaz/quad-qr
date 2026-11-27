// Geometry of the quad symbol M: four finders, and the four frames a reader sees when one corner is covered.
//
// Frame k is M rotated clockwise k times. With the corner of M that lands at the frame's bottom-right covered,
// a reader finds the three remaining finders at the frame's top-left / top-right / bottom-left and reads the frame
// as a standard symbol. The covered corner of frame k is, in M coordinates:
//   k = 0: bottom-right, k = 1: top-right, k = 2: top-left, k = 3: bottom-left.

import { type Layout, layoutFor, Role } from "../qr/layout.ts";
import { alignmentPositions, MAX_VERSION, symbolSize } from "../qr/tables.ts";

export const FRAME_COUNT = 4;

/**
 * Versions whose alignment pattern positions are symmetric under the quarter turn (position p implies side - 1 - p),
 * so the four frames' alignment patterns land on the same cells of M. At 15, 16, 18 and 19 they land 2 or 4 modules
 * apart: they clash (15, 18) or draw extra alignment-like squares next to each frame's own (16, 19), where readers
 * look for them. Version 1 has too few free cells for any content.
 */
export const QUAD_VERSIONS: readonly number[] = Array.from({ length: MAX_VERSION - 1 }, (_, i) => i + 2).filter((v) => {
  const side = symbolSize(v);
  const p = alignmentPositions(v);
  return p.every((x) => p.includes(side - 1 - x));
});
export const COVERED_CORNER_NAMES = ["bottom-right", "top-right", "top-left", "bottom-left"] as const;
export type CoveredCorner = (typeof COVERED_CORNER_NAMES)[number];

/**
 * The covered corner is a square of coverSize modules from the corner of the symbol. The smallest hides the finder
 * and its separator (7 + 1); the largest keeps the frame's other finders, timing and info copies visible
 * (they start 9 modules from the covered corner's far edge).
 */
export const MIN_COVER_SIZE = 8;
export function maxCoverSize(version: number): number {
  return symbolSize(version) - 9;
}

/**
 * A finger covering a corner hides about 30% of the side (version 9: 16 of 53 modules): round(0.3 x side), at least
 * the finder square. Measured capacities per cover size are in docs/findings/2026-11-27-cover-size.md.
 */
export const DEFAULT_COVER_RATIO = 0.3;
export function defaultCoverSize(version: number): number {
  return Math.min(maxCoverSize(version), Math.max(MIN_COVER_SIZE, Math.round(DEFAULT_COVER_RATIO * symbolSize(version))));
}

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

/** True when frame cell (r, c) lies in the covered corner of the frame (its bottom-right coverSize x coverSize). */
export function inCover(size: number, coverSize: number, r: number, c: number): boolean {
  return r >= size - coverSize && c >= size - coverSize;
}

/** M cells of the covered corner of frame k. */
export function coverCells(size: number, coverSize: number, k: number): number[] {
  const cells: number[] = [];
  for (let r = size - coverSize; r < size; r++) for (let c = size - coverSize; c < size; c++) cells.push(frameToM(size, k, r, c));
  return cells;
}

export type QuadGeometry = {
  version: number;
  size: number;
  coverSize: number;
  layout: Layout;
  /** Fixed module value of M per cell (finders, timing, alignment shared by all frames), or -1 when free. */
  fixed: Int8Array;
  /** frameCell[k][f]: M cell under frame k's cell f. */
  frameCell: Int32Array[];
};

const cache = new Map<string, QuadGeometry>();

/**
 * Fixed cells of M. A pattern cell of a frame becomes fixed in M when the frame needs it intact:
 * finders and timing always (the four timing segments of the four frames line up on rows / columns 6 and size-7),
 * alignment patterns only when the 5x5 does not touch the covered corner.
 *
 * Design rationale: the alignment pattern next to the covered corner (version 2+) is left free instead of drawn.
 * It cannot be drawn whole anyway (it overlaps M's finder square at that corner, and with a cover of 11 modules or
 * more it lies entirely under the cover), so readers must fall back to the finder-only estimate in that frame;
 * leaving it free gives the other frames, where those cells are data, more room. Whether readers accept this is
 * measured, not assumed.
 */
export function quadGeometry(version: number, coverSize: number): QuadGeometry {
  const key = `${version}/${coverSize}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  if (!Number.isInteger(coverSize) || coverSize < MIN_COVER_SIZE || coverSize > maxCoverSize(version)) {
    throw new RangeError(`cover size ${coverSize} is outside ${MIN_COVER_SIZE}-${maxCoverSize(version)} at version ${version}`);
  }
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
    if (r + 2 >= size - coverSize && c + 2 >= size - coverSize) coveredAlignment.add(i);
  });
  const fixed = new Int8Array(size * size).fill(-1);
  for (let k = 0; k < FRAME_COUNT; k++) {
    const map = frameCell[k];
    if (map === undefined) continue;
    for (let f = 0; f < size * size; f++) {
      const role = layout.role[f];
      const r = Math.floor(f / size);
      const c = f % size;
      if (inCover(size, coverSize, r, c)) continue;
      const pattern = role === Role.finder || role === Role.timing || (role === Role.alignment && !coveredAlignment.has(layout.index[f] ?? -1));
      if (!pattern) continue;
      const m = map[f] ?? 0;
      const want = layout.patternValue[f] ?? 0;
      const have = fixed[m] ?? -1;
      if (have !== -1 && have !== want) throw new Error(`frames ${k} disagree on fixed cell ${m} (version ${version})`);
      fixed[m] = want;
    }
  }
  const geo: QuadGeometry = { version, size, coverSize, layout, fixed, frameCell };
  cache.set(key, geo);
  return geo;
}
