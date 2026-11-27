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

/** Diagonal of the finder pattern (7 x 7 modules). */
export const FINDER_DIAGONAL = 7 * Math.SQRT2;
/**
 * A fingertip pressed on a corner's finder: a disc centred on the finder, 1.3 times its diagonal across (12.9 modules,
 * radius 6.4), the same number of modules at every version (docs/decisions/DR-0009-symbol-construction.md).
 */
export const COVER_SCALE = 1.3;
export const COVER_RADIUS = (COVER_SCALE * FINDER_DIAGONAL) / 2;

/**
 * The modules the fingertip hides, as [rows up, columns left] from the frame's bottom-right module: every module the
 * closed disc touches (a module the rim crosses is hidden in part, and a reader may read it either way). 95 modules.
 * Nothing is assumed about what a reader sees on them.
 */
export const COVER_OFFSETS: ReadonlyArray<readonly [number, number]> = (() => {
  // Distance from the finder's centre (3.5 modules from the corner) to the nearest point of the module, per axis.
  const axis = (d: number): number => Math.max(0, Math.abs(d + 0.5 - 3.5) - 0.5);
  const reach = Math.ceil(3.5 + COVER_RADIUS);
  const out: Array<readonly [number, number]> = [];
  for (let dr = 0; dr <= reach; dr++) for (let dc = 0; dc <= reach; dc++) if (axis(dr) ** 2 + axis(dc) ** 2 <= COVER_RADIUS ** 2) out.push([dr, dc]);
  return out;
})();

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

export type QuadGeometry = {
  version: number;
  size: number;
  /** covered[f] = 1 when frame cell f (the same in every frame) lies under the fingertip. */
  covered: Uint8Array;
  layout: Layout;
  /** Fixed module value of M per cell (finders, timing, alignment shared by all frames), or -1 when free. */
  fixed: Int8Array;
  /** frameCell[k][f]: M cell under frame k's cell f. */
  frameCell: Int32Array[];
};

const cache = new Map<number, QuadGeometry>();

/**
 * Fixed cells of M. A pattern cell of a frame becomes fixed in M when the frame needs it intact: finders and timing
 * always (the four frames' timing segments line up on rows / columns 6 and size-7), alignment patterns only when no
 * cell of the 5x5 is under the cover.
 *
 * Design rationale: the alignment pattern next to the covered corner (centred 6 modules from the corner at every
 * version) is left free instead of drawn where the fingertip leaves it visible. It cannot be drawn whole anyway (its
 * inner 3 x 3 overlaps M's finder at that corner, whose rings disagree with it), so readers fall back to the
 * finder-only estimate in that frame; leaving it free gives the other frames, where those cells are data or their
 * information copies, more room. The disc hides its 5x5 whole and reaches no other alignment pattern.
 */
export function quadGeometry(version: number): QuadGeometry {
  const cached = cache.get(version);
  if (cached !== undefined) return cached;
  const layout = layoutFor(version);
  const size = layout.size;
  const covered = new Uint8Array(size * size);
  for (const [dr, dc] of COVER_OFFSETS) covered[(size - 1 - dr) * size + (size - 1 - dc)] = 1;
  const frameCell: Int32Array[] = [];
  for (let k = 0; k < FRAME_COUNT; k++) {
    const map = new Int32Array(size * size);
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) map[r * size + c] = frameToM(size, k, r, c);
    frameCell.push(map);
  }
  const coveredAlignment = new Set<number>();
  layout.role.forEach((role, f) => {
    if (role === Role.alignment && covered[f] === 1) coveredAlignment.add(layout.index[f] ?? -1);
  });
  const fixed = new Int8Array(size * size).fill(-1);
  for (const map of frameCell) {
    for (let f = 0; f < size * size; f++) {
      const role = layout.role[f];
      if (covered[f] === 1) continue;
      const pattern = role === Role.finder || role === Role.timing || (role === Role.alignment && !coveredAlignment.has(layout.index[f] ?? -1));
      if (!pattern) continue;
      const m = map[f] ?? 0;
      const want = layout.patternValue[f] ?? 0;
      const have = fixed[m] ?? -1;
      if (have !== -1 && have !== want) throw new Error(`frames disagree on fixed cell ${m} (version ${version})`);
      fixed[m] = want;
    }
  }
  const geo: QuadGeometry = { version, size, covered, layout, fixed, frameCell };
  cache.set(version, geo);
  return geo;
}
