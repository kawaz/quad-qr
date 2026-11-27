// Where each codeword of the interleaved stream comes from (block, data or EC, index in the block).

import type { BlockLayout } from "./tables.ts";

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
