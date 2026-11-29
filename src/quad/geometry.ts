// Geometry of the quad symbol M: four finders and the four 90-degree frames seen when one corner is covered.
//
// Frame k is M rotated clockwise k times. With the corner of M at frame k's bottom-right covered by a fingertip
// disc, a reader sees three finders and decodes frame k as a standard QR symbol.
// Frame numbers follow the rotation (FRAME_OF_CORNER); they are not the order contents are assigned in (CORNERS).

import { type Layout, layoutFor, Role } from "../qr/layout.js";
import type { Matrix } from "../qr/tables.js";

/**
 * The four corners of the symbol in the order 1-4 contents are assigned to them (reading order):
 * `tl` = top-left, `tr` = top-right, `bl` = bottom-left, `br` = bottom-right.
 */
export const CORNERS = ["tl", "tr", "bl", "br"] as const;
/** A corner of the symbol: `tl` = top-left, `tr` = top-right, `bl` = bottom-left, `br` = bottom-right. */
export type Corner = (typeof CORNERS)[number];
/** The frame in which each corner of M sits at the bottom-right (frame k = M rotated clockwise k times). */
export const FRAME_OF_CORNER: Readonly<Record<Corner, number>> = { br: 0, tr: 1, tl: 2, bl: 3 };
export const FRAME_COUNT = 4;

/** Fingertip cover disc centred on a corner's 7x7 finder: diameter = 1.3 x finder diagonal (~12.9 modules, 95 cells). */
export const COVER_SCALE = 1.3;
export const COVER_RADIUS = (COVER_SCALE * 7 * Math.SQRT2) / 2;

/** [rows up, columns left] from a frame's bottom-right corner for every module touched by the closed fingertip disc. */
export const COVER_OFFSETS: ReadonlyArray<readonly [number, number]> = (() => {
  const r2 = 24.5 * COVER_SCALE * COVER_SCALE;
  const reach = Math.ceil(3.5 + Math.sqrt(r2));
  const axis = (d: number): number => Math.max(0, Math.abs(d + 0.5 - 3.5) - 0.5);
  const offsets: Array<readonly [number, number]> = [];
  for (let dr = 0; dr <= reach; dr++) {
    for (let dc = 0; dc <= reach; dc++) {
      if (axis(dr) ** 2 + axis(dc) ** 2 <= r2) offsets.push([dr, dc]);
    }
  }
  return offsets;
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
  /** covered[f] = 1 when frame cell f lies under the fingertip disc. */
  covered: Uint8Array;
  coverFrameCells: number[];
  layout: Layout;
  /** Fixed module value of M per cell (finders, timing, shared alignment patterns), or -1 when free. */
  fixed: Int8Array;
  /** frameCell[k][f]: M cell under frame k's cell f. */
  frameCell: Int32Array[];
};

const cache = new Map<number, QuadGeometry>();

export function quadGeometry(version: number): QuadGeometry {
  const cached = cache.get(version);
  if (cached !== undefined) return cached;
  const layout = layoutFor(version);
  const size = layout.size;
  const covered = new Uint8Array(size * size);
  for (const [dr, dc] of COVER_OFFSETS) covered[(size - 1 - dr) * size + (size - 1 - dc)] = 1;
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
  // The alignment pattern next to the covered corner overlaps M's finder and sits inside the disc; leave it free.
  const coveredAlignment = new Set<number>();
  layout.role.forEach((role, f) => {
    if (role === Role.alignment && covered[f] === 1) coveredAlignment.add(layout.index[f] ?? -1);
  });
  const fixed = new Int8Array(size * size).fill(-1);
  for (let k = 0; k < FRAME_COUNT; k++) {
    const map = frameCell[k];
    if (map === undefined) continue;
    for (let f = 0; f < size * size; f++) {
      if (covered[f] === 1) continue;
      const role = layout.role[f];
      const pattern = role === Role.finder || role === Role.timing || (role === Role.alignment && !coveredAlignment.has(layout.index[f] ?? -1));
      if (!pattern) continue;
      const m = map[f] ?? 0;
      const want = layout.patternValue[f] ?? 0;
      const have = fixed[m] ?? -1;
      if (have !== -1 && have !== want) throw new Error(`frames ${k} disagree on fixed cell ${m} (version ${version})`);
      fixed[m] = want;
    }
  }
  const geo: QuadGeometry = { version, size, covered, coverFrameCells, layout, fixed, frameCell };
  cache.set(version, geo);
  return geo;
}

/** M cells hidden when frame k's corner is covered. */
export function coverCells(geo: QuadGeometry, k: number): number[] {
  const map = geo.frameCell[k];
  if (map === undefined) throw new RangeError(`frame ${k} out of range`);
  return geo.coverFrameCells.map((f) => map[f] ?? 0);
}

/** Frame k rotated upright, with covered cells painted by paint (white by default). */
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

/** M with the corner's finder (the 7x7 marker, not the separator or the rest of the fingertip disc) painted white, in M's own orientation. */
export function coverCorner(m: Matrix, corner: Corner): Matrix {
  const geo = quadGeometry((m.size - 17) / 4);
  const map = geo.frameCell[FRAME_OF_CORNER[corner]];
  if (map === undefined) throw new RangeError(`no frame for corner ${corner}`);
  const modules = m.modules.slice();
  for (let dr = 0; dr < 7; dr++) {
    for (let dc = 0; dc < 7; dc++) modules[map[(m.size - 1 - dr) * m.size + (m.size - 1 - dc)] ?? 0] = 0;
  }
  return { size: m.size, modules };
}
