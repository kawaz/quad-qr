// Version tables from ISO/IEC 18004 (Table 9 error correction blocks, Annex E alignment pattern positions).
// Versions 1-20 are carried; every row is checked by the codeword count of the layout (tests/qr.test.ts) and by
// reading a standard symbol of each version and EC level with the external readers
// (docs/findings/2026-11-27-cover-size.md).

import * as v from "valibot";

export const EC_LEVELS = ["L", "M", "Q", "H"] as const;
export const EcLevelSchema = v.picklist(EC_LEVELS);
export type EcLevel = v.InferOutput<typeof EcLevelSchema>;

export const MIN_VERSION = 1;
export const MAX_VERSION = 20;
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
  11: { L: { ecPerBlock: 20, groups: [[4, 81]] }, M: { ecPerBlock: 30, groups: [[1, 50], [4, 51]] }, Q: { ecPerBlock: 28, groups: [[4, 22], [4, 23]] }, H: { ecPerBlock: 24, groups: [[3, 12], [8, 13]] } },
  12: { L: { ecPerBlock: 24, groups: [[2, 92], [2, 93]] }, M: { ecPerBlock: 22, groups: [[6, 36], [2, 37]] }, Q: { ecPerBlock: 26, groups: [[4, 20], [6, 21]] }, H: { ecPerBlock: 28, groups: [[7, 14], [4, 15]] } },
  13: { L: { ecPerBlock: 26, groups: [[4, 107]] }, M: { ecPerBlock: 22, groups: [[8, 37], [1, 38]] }, Q: { ecPerBlock: 24, groups: [[8, 20], [4, 21]] }, H: { ecPerBlock: 22, groups: [[12, 11], [4, 12]] } },
  14: { L: { ecPerBlock: 30, groups: [[3, 115], [1, 116]] }, M: { ecPerBlock: 24, groups: [[4, 40], [5, 41]] }, Q: { ecPerBlock: 20, groups: [[11, 16], [5, 17]] }, H: { ecPerBlock: 24, groups: [[11, 12], [5, 13]] } },
  15: { L: { ecPerBlock: 22, groups: [[5, 87], [1, 88]] }, M: { ecPerBlock: 24, groups: [[5, 41], [5, 42]] }, Q: { ecPerBlock: 30, groups: [[5, 24], [7, 25]] }, H: { ecPerBlock: 24, groups: [[11, 12], [7, 13]] } },
  16: { L: { ecPerBlock: 24, groups: [[5, 98], [1, 99]] }, M: { ecPerBlock: 28, groups: [[7, 45], [3, 46]] }, Q: { ecPerBlock: 24, groups: [[15, 19], [2, 20]] }, H: { ecPerBlock: 30, groups: [[3, 15], [13, 16]] } },
  17: { L: { ecPerBlock: 28, groups: [[1, 107], [5, 108]] }, M: { ecPerBlock: 28, groups: [[10, 46], [1, 47]] }, Q: { ecPerBlock: 28, groups: [[1, 22], [15, 23]] }, H: { ecPerBlock: 28, groups: [[2, 14], [17, 15]] } },
  18: { L: { ecPerBlock: 30, groups: [[5, 120], [1, 121]] }, M: { ecPerBlock: 26, groups: [[9, 43], [4, 44]] }, Q: { ecPerBlock: 28, groups: [[17, 22], [1, 23]] }, H: { ecPerBlock: 28, groups: [[2, 14], [19, 15]] } },
  19: { L: { ecPerBlock: 28, groups: [[3, 113], [4, 114]] }, M: { ecPerBlock: 26, groups: [[3, 44], [11, 45]] }, Q: { ecPerBlock: 26, groups: [[17, 21], [4, 22]] }, H: { ecPerBlock: 26, groups: [[9, 13], [16, 14]] } },
  20: { L: { ecPerBlock: 28, groups: [[3, 107], [5, 108]] }, M: { ecPerBlock: 26, groups: [[3, 41], [13, 42]] }, Q: { ecPerBlock: 30, groups: [[15, 24], [5, 25]] }, H: { ecPerBlock: 28, groups: [[15, 15], [10, 16]] } },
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
  11: [6, 30, 54],
  12: [6, 32, 58],
  13: [6, 34, 62],
  14: [6, 26, 46, 66],
  15: [6, 26, 48, 70],
  16: [6, 26, 50, 74],
  17: [6, 30, 54, 78],
  18: [6, 30, 56, 82],
  19: [6, 30, 58, 86],
  20: [6, 34, 62, 90],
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
  // Versions 10-26 (the tables stop at 20); 27-40 would use 14 / 13 / 16.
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
