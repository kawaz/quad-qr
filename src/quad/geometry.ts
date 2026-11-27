// Geometry of the quad symbol M: four finders, and the four frames a reader sees when one corner is covered.
//
// Frame k is M rotated clockwise k times. With the corner of M that lands at the frame's bottom-right covered,
// a reader finds the three remaining finders at the frame's top-left / top-right / bottom-left and reads the frame
// as a standard symbol. The covered corner of frame k is, in M coordinates:
//   k = 0: bottom-right, k = 1: top-right, k = 2: top-left, k = 3: bottom-left.

import { type Layout, layoutFor, Role } from "../qr/layout.ts";

export const FRAME_COUNT = 4;

/**
 * Versions a quad symbol can have. Version 1 has too few free cells for any content. The short contents this tool is
 * for (5-25 byte URL-like strings) keep margin 2 at version 5-8 (docs/findings/2026-11-27-cover-disc.md), so the
 * search stops at 10. Up to 10 the alignment positions p and side - 1 - p pair up, so the four frames' alignment
 * patterns land on the same cells of M (tests/quad.test.ts checks it).
 */
export const QUAD_MAX_VERSION = 10;
export const QUAD_VERSIONS: readonly number[] = Array.from({ length: QUAD_MAX_VERSION - 1 }, (_, i) => i + 2);
export const COVERED_CORNER_NAMES = ["bottom-right", "top-right", "top-left", "bottom-left"] as const;
export type CoveredCorner = (typeof COVERED_CORNER_NAMES)[number];

/**
 * The cells a finger hides at the covered corner of a frame, as [rows up, columns left] offsets from the frame's
 * bottom-right module (the same for every version and every frame). Any set is accepted as long as it hides the
 * corner's finder and stays off the frame's other function patterns and information copies (quadGeometry checks).
 * Nothing is assumed about what a reader sees on these cells.
 */
export type CoverArea = { readonly offsets: ReadonlyArray<readonly [number, number]> };

/** Diagonal of the finder pattern (7 x 7 modules). */
export const FINDER_DIAGONAL = 7 * Math.SQRT2;
/** The disc must be at least as wide as the finder's diagonal, so that it hides the whole finder. */
export const MIN_COVER_SCALE = 1;
/**
 * A fingertip pressed on a corner's finder: a disc 1.3 times the finder's diagonal (12.9 modules across, radius
 * 6.4), whatever the version. Measured capacities and readers are in docs/findings/2026-11-27-cover-disc.md.
 */
export const DEFAULT_COVER_SCALE = 1.3;

/** Radius in modules of the disc of a scale. */
export function discRadius(scale: number): number {
  return (scale * FINDER_DIAGONAL) / 2;
}

/** discRadius(scale) squared, written as 3.5^2 x 2 x scale^2 so that scale 1 gives exactly 24.5 (the separator's inner corner). */
function radiusSquared(scale: number): number {
  return 24.5 * scale * scale;
}

/** Squared distance from the finder's centre (3.5, 3.5 modules from the corner) to the nearest point of module (dr, dc). */
function nearestSquared(dr: number, dc: number): number {
  const axis = (d: number): number => Math.max(0, Math.abs(d + 0.5 - 3.5) - 0.5);
  return axis(dr) ** 2 + axis(dc) ** 2;
}

const discCache = new Map<number, CoverArea>();

/**
 * The modules a finger hides: every module the closed disc touches, the disc centred on the corner's finder with
 * diameter scale x FINDER_DIAGONAL. Touching counts (a module the rim crosses is hidden in part, and a reader may
 * read it either way). Scale 1 already hides the finder and its separator (8 x 8: the separator's inner corner
 * touches the rim). Memoized, so equal scales give the same object.
 */
export function discCover(scale: number): CoverArea {
  const cached = discCache.get(scale);
  if (cached !== undefined) return cached;
  const r2 = radiusSquared(scale);
  const reach = Math.ceil(3.5 + Math.sqrt(r2));
  const offsets: Array<readonly [number, number]> = [];
  for (let dr = 0; dr <= reach; dr++) for (let dc = 0; dc <= reach; dc++) if (nearestSquared(dr, dc) <= r2) offsets.push([dr, dc]);
  const area: CoverArea = { offsets };
  discCache.set(scale, area);
  return area;
}

const squareCache = new Map<number, CoverArea>();

/** The side x side square at the corner (side 8: the finder and its separator; measurements of the search). */
export function squareCover(side: number): CoverArea {
  const cached = squareCache.get(side);
  if (cached !== undefined) return cached;
  const offsets: Array<readonly [number, number]> = [];
  for (let dr = 0; dr < side; dr++) for (let dc = 0; dc < side; dc++) offsets.push([dr, dc]);
  const area: CoverArea = { offsets };
  squareCache.set(side, area);
  return area;
}

/** Frame cells a cover may hide: the data region, the remainder bits and the alignment pattern next to the corner. */
const COVERABLE: ReadonlySet<number> = new Set([Role.data, Role.remainder, Role.alignment]);

/**
 * Largest disc scale is just below this: at this scale the disc touches the frame's other finders, timing, or
 * format / version information (version 2: 2.53, where format copy 1 starts 16 modules from the corner).
 */
export function coverScaleLimit(version: number): number {
  const layout = layoutFor(version);
  const size = layout.size;
  let limit = Number.POSITIVE_INFINITY;
  for (let f = 0; f < size * size; f++) {
    if (COVERABLE.has(layout.role[f] ?? 0)) continue;
    const d2 = nearestSquared(size - 1 - Math.floor(f / size), size - 1 - (f % size));
    limit = Math.min(limit, Math.sqrt(d2 / radiusSquared(1)));
  }
  return limit;
}

/** Why the area cannot be the cover at this version, or undefined when it can. */
export function coverProblem(version: number, area: CoverArea): string | undefined {
  const layout = layoutFor(version);
  const size = layout.size;
  const hidden = new Set(area.offsets.map(([dr, dc]) => dr * size + dc));
  for (let dr = 0; dr < 7; dr++) for (let dc = 0; dc < 7; dc++) if (!hidden.has(dr * size + dc)) return "the cover must hide the whole finder of its corner";
  for (const [dr, dc] of area.offsets) {
    if (!Number.isInteger(dr) || !Number.isInteger(dc) || dr < 0 || dc < 0 || dr >= size || dc >= size) return `cover offset (${dr}, ${dc}) lies outside the ${size}-module symbol`;
    const role = layout.role[(size - 1 - dr) * size + (size - 1 - dc)] ?? 0;
    if (!COVERABLE.has(role)) return `the cover reaches the frame's other finders, timing or format / version information at version ${version}`;
  }
  return undefined;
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

/** M cells of the covered corner of frame k. */
export function coverCells(geo: QuadGeometry, k: number): number[] {
  const map = geo.frameCell[k];
  if (map === undefined) throw new RangeError(`frame ${k} out of range`);
  return geo.coverFrameCells.map((f) => map[f] ?? 0);
}

export type QuadGeometry = {
  version: number;
  size: number;
  cover: CoverArea;
  /** covered[f] = 1 when frame cell f (the same in every frame) lies under the cover. */
  covered: Uint8Array;
  /** The frame cells under the cover, ascending. */
  coverFrameCells: number[];
  layout: Layout;
  /** Fixed module value of M per cell (finders, timing, alignment shared by all frames), or -1 when free. */
  fixed: Int8Array;
  /** frameCell[k][f]: M cell under frame k's cell f. */
  frameCell: Int32Array[];
};

const cache = new WeakMap<CoverArea, Map<number, QuadGeometry>>();

/**
 * Fixed cells of M. A pattern cell of a frame becomes fixed in M when the frame needs it intact:
 * finders and timing always (the four timing segments of the four frames line up on rows / columns 6 and size-7),
 * alignment patterns only when the 5x5 has no cell under the cover.
 *
 * Design rationale: the alignment pattern next to the covered corner (version 2+, centred 6 modules from the corner
 * at every version) is left free instead of drawn where the cover leaves it visible. It cannot be drawn whole anyway
 * (its inner 3 x 3 overlaps M's finder at that corner, whose rings disagree with it), so readers must fall back to
 * the finder-only estimate in that frame; leaving it free gives the other frames, where those cells are data or
 * their info copies, more room. Every disc of scale 1 or more touches it; no other alignment pattern is within reach
 * of a disc below coverScaleLimit. Whether readers accept this is measured, not assumed.
 */
export function quadGeometry(version: number, cover: CoverArea): QuadGeometry {
  const perVersion = cache.get(cover) ?? new Map<number, QuadGeometry>();
  cache.set(cover, perVersion);
  const cached = perVersion.get(version);
  if (cached !== undefined) return cached;
  const problem = coverProblem(version, cover);
  if (problem !== undefined) throw new RangeError(problem);
  const layout = layoutFor(version);
  const size = layout.size;
  const covered = new Uint8Array(size * size);
  for (const [dr, dc] of cover.offsets) covered[(size - 1 - dr) * size + (size - 1 - dc)] = 1;
  const coverFrameCells: number[] = [];
  covered.forEach((x, f) => {
    if (x === 1) coverFrameCells.push(f);
  });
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
  for (let k = 0; k < FRAME_COUNT; k++) {
    const map = frameCell[k];
    if (map === undefined) continue;
    for (let f = 0; f < size * size; f++) {
      const role = layout.role[f];
      if (covered[f] === 1) continue;
      const pattern = role === Role.finder || role === Role.timing || (role === Role.alignment && !coveredAlignment.has(layout.index[f] ?? -1));
      if (!pattern) continue;
      const m = map[f] ?? 0;
      const want = layout.patternValue[f] ?? 0;
      const have = fixed[m] ?? -1;
      if (have !== -1 && have !== want) throw new Error(`frames ${k} disagree on fixed cell ${m} (version ${version})`);
      fixed[m] = want;
    }
  }
  const geo: QuadGeometry = { version, size, cover, covered, coverFrameCells, layout, fixed, frameCell };
  perVersion.set(version, geo);
  return geo;
}
