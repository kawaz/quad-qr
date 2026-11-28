// Cell roles, data placement order, format/version BCH words, and data mask patterns (ISO/IEC 18004).

import { alignmentPositions, blockLayout, symbolSize } from "./tables.js";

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

export type Layout = {
  version: number;
  size: number;
  role: Uint8Array;
  patternValue: Uint8Array;
  index: Int32Array;
  bitCell: Int32Array;
  formatCells: [number[], number[]];
  versionCells: [number[], number[]];
  alignmentCenters: Array<[row: number, col: number]>;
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
  const totalCodewords = blockLayout(version).totalCodewords;
  const size = symbolSize(version);
  const role = new Uint8Array(size * size);
  const patternValue = new Uint8Array(size * size);
  const index = new Int32Array(size * size).fill(-1);
  const at = (r: number, c: number): number => r * size + c;

  // Finder patterns with separators (three 8x8 corners).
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

  // Alignment patterns (skipping the three that overlap finders).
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

  // Timing patterns (row 6 and column 6 between separators).
  for (let i = 8; i < size - 8; i++) {
    for (const cell of [at(6, i), at(i, 6)]) {
      if (role[cell] === 0) {
        role[cell] = Role.timing;
        patternValue[cell] = i % 2 === 0 ? 1 : 0;
      }
    }
  }

  // Format information (ISO/IEC 18004 Figure 25).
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

  // Version information (versions 7+).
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

  // Data placement: two-column zig-zag from the right, skipping column 6.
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

  return { version, size, role, patternValue, index, bitCell, formatCells, versionCells, alignmentCenters };
}

/** 15-bit BCH(15,5) format word for EC level L (indicator 01) and mask 0-7. */
export function formatBitsL(mask: number): number {
  const data = (1 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** 18-bit BCH(18,6) version word for version 7-40. */
export function versionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | rem;
}

export function bitOf(word: number, i: number): number {
  return (word >>> i) & 1;
}

/** ISO/IEC 18004 data mask patterns 0-7. */
export function maskBit(mask: number, r: number, c: number): number {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0 ? 1 : 0;
    case 1:
      return r % 2 === 0 ? 1 : 0;
    case 2:
      return c % 3 === 0 ? 1 : 0;
    case 3:
      return (r + c) % 3 === 0 ? 1 : 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0 ? 1 : 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0 ? 1 : 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0 ? 1 : 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0 ? 1 : 0;
    default:
      throw new RangeError(`mask must be 0-7, got ${mask}`);
  }
}
