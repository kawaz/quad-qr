// Version tables from ISO/IEC 18004 (Table 9 error correction blocks, Annex E alignment pattern positions).
// Versions 1-10 are carried: the quad symbol stops at version 10 (src/quad/geometry.ts, QUAD_MAX_VERSION), and
// rows nothing uses would be unverified data. Every row is checked by the codeword count of the layout
// (tests/qr.test.ts).

import * as v from "valibot";

export const EC_LEVELS = ["L", "M", "Q", "H"] as const;
export const EcLevelSchema = v.picklist(EC_LEVELS);
export type EcLevel = v.InferOutput<typeof EcLevelSchema>;

export const MIN_VERSION = 1;
export const MAX_VERSION = 10;
export const VersionSchema = v.pipe(v.number(), v.integer(), v.minValue(MIN_VERSION), v.maxValue(MAX_VERSION));

export const MaskSchema = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(7));

/** Two-bit EC level indicator used in the format information. */
export const EC_FORMAT_BITS: Record<EcLevel, number> = { L: 1, M: 0, Q: 3, H: 2 };

/** [blockCount, dataCodewordsPerBlock] groups; every block of a version has the same EC codeword count. */
type BlockGroup = readonly [count: number, dataCodewords: number];
type EcRow = { ecPerBlock: number; groups: readonly BlockGroup[] };

const EC_TABLE: Record<number, Record<EcLevel, EcRow>> = {
  1: { L: { ecPerBlock: 7, groups: [[1, 19]] }, M: { ecPerBlock: 10, groups: [[1, 16]] }, Q: { ecPerBlock: 13, groups: [[1, 13]] }, H: { ecPerBlock: 17, groups: [[1, 9]] } },
  2: { L: { ecPerBlock: 10, groups: [[1, 34]] }, M: { ecPerBlock: 16, groups: [[1, 28]] }, Q: { ecPerBlock: 22, groups: [[1, 22]] }, H: { ecPerBlock: 28, groups: [[1, 16]] } },
  3: { L: { ecPerBlock: 15, groups: [[1, 55]] }, M: { ecPerBlock: 26, groups: [[1, 44]] }, Q: { ecPerBlock: 18, groups: [[2, 17]] }, H: { ecPerBlock: 22, groups: [[2, 13]] } },
  4: { L: { ecPerBlock: 20, groups: [[1, 80]] }, M: { ecPerBlock: 18, groups: [[2, 32]] }, Q: { ecPerBlock: 26, groups: [[2, 24]] }, H: { ecPerBlock: 16, groups: [[4, 9]] } },
  5: { L: { ecPerBlock: 26, groups: [[1, 108]] }, M: { ecPerBlock: 24, groups: [[2, 43]] }, Q: { ecPerBlock: 18, groups: [[2, 15], [2, 16]] }, H: { ecPerBlock: 22, groups: [[2, 11], [2, 12]] } },
  6: { L: { ecPerBlock: 18, groups: [[2, 68]] }, M: { ecPerBlock: 16, groups: [[4, 27]] }, Q: { ecPerBlock: 24, groups: [[4, 19]] }, H: { ecPerBlock: 28, groups: [[4, 15]] } },
  7: { L: { ecPerBlock: 20, groups: [[2, 78]] }, M: { ecPerBlock: 18, groups: [[4, 31]] }, Q: { ecPerBlock: 18, groups: [[2, 14], [4, 15]] }, H: { ecPerBlock: 26, groups: [[4, 13], [1, 14]] } },
  8: { L: { ecPerBlock: 24, groups: [[2, 97]] }, M: { ecPerBlock: 22, groups: [[2, 38], [2, 39]] }, Q: { ecPerBlock: 22, groups: [[4, 18], [2, 19]] }, H: { ecPerBlock: 26, groups: [[4, 14], [2, 15]] } },
  9: { L: { ecPerBlock: 30, groups: [[2, 116]] }, M: { ecPerBlock: 22, groups: [[3, 36], [2, 37]] }, Q: { ecPerBlock: 20, groups: [[4, 16], [4, 17]] }, H: { ecPerBlock: 24, groups: [[4, 12], [4, 13]] } },
  10: { L: { ecPerBlock: 18, groups: [[2, 68], [2, 69]] }, M: { ecPerBlock: 26, groups: [[4, 43], [1, 44]] }, Q: { ecPerBlock: 24, groups: [[6, 19], [2, 20]] }, H: { ecPerBlock: 28, groups: [[6, 15], [2, 16]] } },
};

const ALIGNMENT_POSITIONS: Record<number, readonly number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

export type BlockLayout = {
  /** Data codeword count of each block, in block order. */
  dataPerBlock: number[];
  ecPerBlock: number;
  totalData: number;
  totalCodewords: number;
};

function row(version: number, ec: EcLevel): EcRow {
  const r = EC_TABLE[version]?.[ec];
  if (r === undefined) throw new RangeError(`unsupported version ${version}`);
  return r;
}

export function blockLayout(version: number, ec: EcLevel): BlockLayout {
  const r = row(version, ec);
  const dataPerBlock: number[] = [];
  for (const [count, data] of r.groups) for (let i = 0; i < count; i++) dataPerBlock.push(data);
  const totalData = dataPerBlock.reduce((a, b) => a + b, 0);
  return { dataPerBlock, ecPerBlock: r.ecPerBlock, totalData, totalCodewords: totalData + dataPerBlock.length * r.ecPerBlock };
}

export function alignmentPositions(version: number): readonly number[] {
  const p = ALIGNMENT_POSITIONS[version];
  if (p === undefined) throw new RangeError(`unsupported version ${version}`);
  return p;
}

export function symbolSize(version: number): number {
  return 17 + 4 * version;
}

/** Bit length of the character count indicator. */
export function charCountBits(version: number, mode: "numeric" | "alphanumeric" | "byte"): number {
  // Versions 10-26 (the tables stop at 10); 27-40 would use 14 / 13 / 16.
  const small = version <= 9;
  switch (mode) {
    case "numeric":
      return small ? 10 : 12;
    case "alphanumeric":
      return small ? 9 : 11;
    case "byte":
      return small ? 8 : 16;
  }
}
