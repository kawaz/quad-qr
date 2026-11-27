// Block split, Reed-Solomon EC and interleaving of the codeword stream, plus the stream-to-block index map.

import { rsEncode } from "./rs.ts";
import { type BlockLayout, blockLayout, type EcLevel } from "./tables.ts";

/** Where one codeword of the interleaved stream comes from. */
export type StreamSlot = { block: number; kind: "data" | "ec"; indexInBlock: number };

/** Slot of each interleaved codeword position (data codewords column by column across blocks, then EC the same way). */
export function streamSlots(layout: BlockLayout): StreamSlot[] {
  const slots: StreamSlot[] = [];
  const maxData = Math.max(...layout.dataPerBlock);
  for (let i = 0; i < maxData; i++) {
    layout.dataPerBlock.forEach((len, block) => {
      if (i < len) slots.push({ block, kind: "data", indexInBlock: i });
    });
  }
  for (let i = 0; i < layout.ecPerBlock; i++) {
    layout.dataPerBlock.forEach((_, block) => slots.push({ block, kind: "ec", indexInBlock: i }));
  }
  return slots;
}

/** Offset of each block's data inside the message (the data codewords concatenated in block order). */
export function blockDataOffsets(layout: BlockLayout): number[] {
  const offsets: number[] = [];
  let acc = 0;
  for (const len of layout.dataPerBlock) {
    offsets.push(acc);
    acc += len;
  }
  return offsets;
}

export function splitBlocks(message: Uint8Array, layout: BlockLayout): Uint8Array[] {
  const offsets = blockDataOffsets(layout);
  return layout.dataPerBlock.map((len, b) => message.slice(offsets[b] ?? 0, (offsets[b] ?? 0) + len));
}

/** Full interleaved codeword stream for a message of layout.totalData codewords. */
export function buildCodewords(message: Uint8Array, version: number, ec: EcLevel): Uint8Array {
  const layout = blockLayout(version, ec);
  if (message.length !== layout.totalData) throw new RangeError(`message must be ${layout.totalData} codewords, got ${message.length}`);
  const blocks = splitBlocks(message, layout);
  const ecBlocks = blocks.map((d) => rsEncode(d, layout.ecPerBlock));
  return interleave(blocks, ecBlocks, layout);
}

export function interleave(dataBlocks: Uint8Array[], ecBlocks: Uint8Array[], layout: BlockLayout): Uint8Array {
  const out = new Uint8Array(layout.totalCodewords);
  streamSlots(layout).forEach((slot, i) => {
    const src = slot.kind === "data" ? dataBlocks[slot.block] : ecBlocks[slot.block];
    out[i] = src?.[slot.indexInBlock] ?? 0;
  });
  return out;
}

/** Inverse of interleave: per-block data || ec codewords. */
export function deinterleave(stream: Uint8Array, layout: BlockLayout): Uint8Array[] {
  const blocks = layout.dataPerBlock.map((len) => new Uint8Array(len + layout.ecPerBlock));
  streamSlots(layout).forEach((slot, i) => {
    const block = blocks[slot.block];
    if (block === undefined) return;
    const len = layout.dataPerBlock[slot.block] ?? 0;
    block[slot.kind === "data" ? slot.indexInBlock : len + slot.indexInBlock] = stream[i] ?? 0;
  });
  return blocks;
}
