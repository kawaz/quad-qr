// ISO/IEC 18004 tables for versions 5-9 at error-correction level L, codeword interleaving, and UTF-8 byte-mode encoding.
// Versions 1-4 cannot carry useful payloads under the 1.3x fingertip disc with EC level L; version 10 splits L into
// 4 blocks and carries less than version 9 while switching byte counts to 16 bits.

export type Matrix = { size: number; modules: Uint8Array };

export const SUPPORTED_QR_VERSIONS = [5, 6, 7, 8, 9] as const;
export const MIN_QR_VERSION = SUPPORTED_QR_VERSIONS[0];
export const MAX_QR_VERSION = SUPPORTED_QR_VERSIONS[SUPPORTED_QR_VERSIONS.length - 1];

export type BlockLayout = {
  blocks: number;
  dataPerBlock: number;
  ecPerBlock: number;
  totalData: number;
  totalCodewords: number;
};

const EC_L_TABLE: Record<number, { blocks: number; dataPerBlock: number; ecPerBlock: number }> = {
  5: { blocks: 1, dataPerBlock: 108, ecPerBlock: 26 },
  6: { blocks: 2, dataPerBlock: 68, ecPerBlock: 18 },
  7: { blocks: 2, dataPerBlock: 78, ecPerBlock: 20 },
  8: { blocks: 2, dataPerBlock: 97, ecPerBlock: 24 },
  9: { blocks: 2, dataPerBlock: 116, ecPerBlock: 30 },
};

const ALIGNMENT_POSITIONS: Record<number, readonly number[]> = {
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
};

export function blockLayout(version: number): BlockLayout {
  const row = EC_L_TABLE[version];
  if (row === undefined) throw new RangeError(`unsupported version ${version}`);
  const totalData = row.blocks * row.dataPerBlock;
  return { ...row, totalData, totalCodewords: totalData + row.blocks * row.ecPerBlock };
}

export function alignmentPositions(version: number): readonly number[] {
  const pos = ALIGNMENT_POSITIONS[version];
  if (pos === undefined) throw new RangeError(`unsupported version ${version}`);
  return pos;
}

export function symbolSize(version: number): number {
  return 17 + 4 * version;
}

export type StreamSlot = { block: number; kind: "data" | "ec"; indexInBlock: number };

/** Slot of each interleaved codeword position (data codewords across blocks, then EC across blocks). */
export function streamSlots(bl: BlockLayout): StreamSlot[] {
  const slots: StreamSlot[] = [];
  for (let i = 0; i < bl.dataPerBlock; i++) {
    for (let block = 0; block < bl.blocks; block++) slots.push({ block, kind: "data", indexInBlock: i });
  }
  for (let i = 0; i < bl.ecPerBlock; i++) {
    for (let block = 0; block < bl.blocks; block++) slots.push({ block, kind: "ec", indexInBlock: i });
  }
  return slots;
}

/**
 * Byte-mode bit stream (4-bit mode 0100, 8-bit UTF-8 byte count, payload bytes, up to 4-bit terminator).
 * Versions 5-9 all use an 8-bit byte count. Returns undefined when the content exceeds capBits.
 */
export function byteContentBits(text: string, capBits: number): number[] | undefined {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 255 || 12 + bytes.length * 8 > capBits) return undefined;
  const bits: number[] = [];
  const push = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capBits - bits.length));
  return bits;
}
