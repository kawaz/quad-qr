// Cell roles of a standard QR symbol: function patterns, format / version information and the data placement order.
// The quad model reuses this per frame (each 90-degree view of the quad symbol is read as a standard symbol).

import { alignmentPositions, blockLayout, symbolSize } from "./tables.ts";

export const Role = {
  finder: 1, // finder pattern and its separator
  timing: 2,
  alignment: 3,
  format: 4,
  version: 5,
  dark: 6,
  data: 7,
  remainder: 8,
} as const;
export type RoleKind = (typeof Role)[keyof typeof Role];

/** Row-major modules, 1 = dark, without the quiet zone. */
export type Matrix = { size: number; modules: Uint8Array };

export type Layout = {
  version: number;
  size: number;
  /** Role per cell (row-major). */
  role: Uint8Array;
  /** Pattern value for finder / timing / alignment / dark cells (1 = dark). */
  patternValue: Uint8Array;
  /**
   * finder: corner (0 = top-left, 1 = top-right, 2 = bottom-left)
   * format: copy * 15 + bit (copy 0 around the top-left finder, copy 1 split between top-right and bottom-left)
   * version: copy * 18 + bit (copy 0 top-right, copy 1 bottom-left)
   * data: bit index in the interleaved codeword stream
   * alignment: center index in the alignment center list
   */
  index: Int32Array;
  /** Cell for each bit of the interleaved codeword stream (data cells only, remainder excluded). */
  bitCell: Int32Array;
  /** Cells of format copy c bit i: formatCells[c][i]. */
  formatCells: [number[], number[]];
  /** Cells of version copy c bit i (empty below version 7). */
  versionCells: [number[], number[]];
};

const layoutCache = new Map<number, Layout>();

export function layoutFor(version: number): Layout {
  const cached = layoutCache.get(version);
  if (cached !== undefined) return cached;
  const built = buildLayout(version);
  layoutCache.set(version, built);
  return built;
}

function buildLayout(version: number): Layout {
  // The codeword count of a version does not depend on the EC level.
  const totalCodewords = blockLayout(version).totalCodewords;
  const size = symbolSize(version);
  const role = new Uint8Array(size * size);
  const patternValue = new Uint8Array(size * size);
  const index = new Int32Array(size * size).fill(-1);
  const at = (r: number, c: number): number => r * size + c;

  // Finder patterns with separators: the 8x8 corner squares.
  const corners: Array<[number, number]> = [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ];
  corners.forEach(([r0, c0], corner) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const ring = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        role[at(r, c)] = Role.finder;
        patternValue[at(r, c)] = ring === 2 || ring === 4 ? 0 : 1;
        index[at(r, c)] = corner;
      }
    }
  });

  // Alignment patterns (skipping the three that would overlap finders).
  const pos = alignmentPositions(version);
  const alignmentCenters: Array<[number, number]> = [];
  for (const r of pos) {
    for (const c of pos) {
      const last = pos.length - 1;
      if ((r === pos[0] && c === pos[0]) || (r === pos[0] && c === pos[last]) || (r === pos[last] && c === pos[0])) continue;
      alignmentCenters.push([r, c]);
    }
  }
  alignmentCenters.forEach(([cr, cc], i) => {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const ring = Math.max(Math.abs(dr), Math.abs(dc));
        role[at(cr + dr, cc + dc)] = Role.alignment;
        patternValue[at(cr + dr, cc + dc)] = ring === 1 ? 0 : 1;
        index[at(cr + dr, cc + dc)] = i;
      }
    }
  });

  // Timing patterns (row 6 and column 6 between the separators). Alignment cells on them already agree in value.
  for (let i = 8; i < size - 8; i++) {
    for (const cell of [at(6, i), at(i, 6)]) {
      if (role[cell] === 0) {
        role[cell] = Role.timing;
        patternValue[cell] = i % 2 === 0 ? 1 : 0;
      }
    }
  }

  // Format information, following the bit order of ISO/IEC 18004 Figure 25.
  const formatCells: [number[], number[]] = [[], []];
  for (let i = 0; i <= 5; i++) formatCells[0].push(at(i, 8));
  formatCells[0].push(at(7, 8), at(8, 8), at(8, 7));
  for (let i = 9; i < 15; i++) formatCells[0].push(at(8, 14 - i));
  for (let i = 0; i < 8; i++) formatCells[1].push(at(8, size - 1 - i));
  for (let i = 8; i < 15; i++) formatCells[1].push(at(size - 15 + i, 8));
  formatCells.forEach((cells, copy) => {
    cells.forEach((cell, bit) => {
      role[cell] = Role.format;
      index[cell] = copy * 15 + bit;
    });
  });
  const darkCell = at(size - 8, 8);
  role[darkCell] = Role.dark;
  patternValue[darkCell] = 1;

  // Version information (version 7 and up): bit i at (row i/3, col size-11+i%3) and its transpose.
  const versionCells: [number[], number[]] = [[], []];
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      versionCells[0].push(at(b, a));
      versionCells[1].push(at(a, b));
    }
    versionCells.forEach((cells, copy) => {
      cells.forEach((cell, bit) => {
        role[cell] = Role.version;
        index[cell] = copy * 18 + bit;
      });
    });
  }

  // Data placement: two-column strips from the right, alternating upward / downward, skipping column 6.
  const totalBits = totalCodewords * 8;
  const bitCell = new Int32Array(totalBits).fill(-1);
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const cell = at(r, c);
        if (role[cell] !== 0) continue;
        if (bit < totalBits) {
          role[cell] = Role.data;
          index[cell] = bit;
          bitCell[bit] = cell;
          bit++;
        } else {
          role[cell] = Role.remainder;
        }
      }
    }
  }
  if (bit !== totalBits) throw new Error(`layout mismatch: placed ${bit} of ${totalBits} bits for version ${version}`);

  return { version, size, role, patternValue, index, bitCell, formatCells, versionCells };
}
