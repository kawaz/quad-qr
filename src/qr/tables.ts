// Version tables from ISO/IEC 18004 (Table 9 error correction blocks, Annex E alignment pattern positions), for the
// versions a quad symbol uses (5-9) at the one EC level it uses (L, docs/decisions/DR-0009-symbol-construction.md).
// Every row is checked against the codeword count of the layout (tests/qr.test.ts).

export const MIN_VERSION = 5;
export const MAX_VERSION = 9;

/** EC codewords per block and data codewords of each block, level L. */
const L_BLOCKS: Record<number, { ecPerBlock: number; dataPerBlock: readonly number[] }> = {
  5: { ecPerBlock: 26, dataPerBlock: [108] },
  6: { ecPerBlock: 18, dataPerBlock: [68, 68] },
  7: { ecPerBlock: 20, dataPerBlock: [78, 78] },
  8: { ecPerBlock: 24, dataPerBlock: [97, 97] },
  9: { ecPerBlock: 30, dataPerBlock: [116, 116] },
};

const ALIGNMENT_POSITIONS: Record<number, readonly number[]> = {
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
};

export type BlockLayout = {
  /** Data codeword count of each block, in block order. */
  dataPerBlock: readonly number[];
  ecPerBlock: number;
  totalData: number;
  totalCodewords: number;
};

export function blockLayout(version: number): BlockLayout {
  const r = L_BLOCKS[version];
  if (r === undefined) throw new RangeError(`unsupported version ${version}`);
  const totalData = r.dataPerBlock.reduce((a, b) => a + b, 0);
  return { dataPerBlock: r.dataPerBlock, ecPerBlock: r.ecPerBlock, totalData, totalCodewords: totalData + r.dataPerBlock.length * r.ecPerBlock };
}

export function alignmentPositions(version: number): readonly number[] {
  const p = ALIGNMENT_POSITIONS[version];
  if (p === undefined) throw new RangeError(`unsupported version ${version}`);
  return p;
}

export function symbolSize(version: number): number {
  return 17 + 4 * version;
}
